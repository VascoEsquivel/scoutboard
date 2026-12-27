// Per-player box-score lines for every game in history.json, one game per line.
// Public box-score numbers and DNP status codes only. Never ESPN's free text.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {lineKeys, extendedLength, summarySource, validName, verifyLines} from './final-box.mjs';
import {atomicWrite} from './refresh-schedule.mjs';

export const playerLogFile=fileURLToPath(new URL('player-log.json',import.meta.url));
// Sleeper's default points league scoring.
export const fpWeights=Object.freeze({pts:.5,reb:1,ast:1,pm:.5,stl:2,blk:2,tov:-1});
const season=2027;
const groups=['G','F','C'];
const totals=['min','pts','reb','ast','pm','stl','blk','tov'];
const column=Object.fromEntries(lineKeys.map((k,i)=>[k,i]));
const natural=n=>Number.isSafeInteger(n) && n>=0;
const isMap=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const exactly=(x,keys)=>Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k));
// Player keys must read back as the integer ids stored in the rows.
const playerKey=k=>/^(?:0|[1-9]\d*)$/.test(k) && Number.isSafeInteger(+k);
const gameKey=k=>/^\d+$/.test(k);
// Numeric order for digit strings, the order JSON.parse gives integer-like keys.
const byNumber=(x,y)=>x.length-y.length || (x<y?-1:x>y?1:0);
function check(ok,message){
  if(!ok)throw new Error(message);
}

export function emptyLog(through){
  return {season,through,source:summarySource,players:{},games:{}};
}

// Shape and players map. Shared by validation and serialization.
function checkLog(log){
  check(isMap(log) && exactly(log,['season','through','source','players','games']),
    'Player log must have exactly season, through, source, players and games');
  check(log.season===season,'Player log season must be '+season);
  check(log.source===summarySource,'Unrecognized player log source');
  check(isMap(log.players) && isMap(log.games),'Player log players and games must be objects');
  for(const [id,entry] of Object.entries(log.players)){
    check(playerKey(id),'Invalid player id in player log');
    check(Array.isArray(entry) && entry.length===2 && validName(entry[0]) && (entry[1]==='' || groups.includes(entry[1])),
      'Invalid name or position for player '+id);
  }
  for(const id of Object.keys(log.games))check(gameKey(id),'Invalid game id in player log');
}

// The playerLines checks again, against the stored history team lines.
function checkGame(game,g,players,used){
  check(isMap(game) && exactly(game,['a','h','dnp']) && Array.isArray(game.dnp),'expected exactly a, h and dnp lists');
  const ids=new Set();
  function add(id,played){
    const key=String(id);
    check(!ids.has(key),'duplicate player '+key);
    check(Object.hasOwn(players,key),'player '+key+' is missing from players');
    check(!played || groups.includes(players[key][1]),'player '+key+' played without a G, F or C position');
    ids.add(key);
    used.add(key);
  }
  for(const row of verifyLines(game.a,g.a,g.away))add(row[0],true);
  for(const row of verifyLines(game.h,g.h,g.home))add(row[0],true);
  for(const row of game.dnp){
    check(Array.isArray(row) && row.length===3 && natural(row[0]) && (row[1]===0 || row[1]===1) &&
      [0,1,2].includes(row[2]),'invalid DNP row');
    add(row[0],false);
  }
}

// The report card needs at least 98% of history's games, rounded up.
export const coverageNeeded=total=>Math.ceil(0.98*total);
// [logged, total]: history's games that the log holds, and history's games.
export function logCoverage(log,history){
  const games=isMap(log?.games)?log.games:{};
  return [history.games.filter(g=>Object.hasOwn(games,g.id)).length,history.games.length];
}

// Strict: the same cutoff and games as history, and every player used.
// Coverage: as strict, but any subset of history's games holding at least
// coverageNeeded of them. Partial: any subset of history's games, whatever the cutoff.
// Every logged game must pass every exact check in all three modes.
export function validatePlayerLog(log,history,{partial=false,coverage=false}={}){
  check(!(partial && coverage),'Player log validation is either partial or coverage, not both');
  checkLog(log);
  check(Array.isArray(history?.games),'Player log needs the verified game history');
  if(!partial)check(log.through===history.through,'Player log ends '+log.through+' but history ends '+history.through);
  const known=new Set(history.games.map(g=>g.id)), used=new Set();
  for(const id of Object.keys(log.games))check(known.has(id),'Player log game '+id+' is not in the history');
  for(const g of history.games){
    if(!Object.hasOwn(log.games,g.id)){
      check(partial || coverage,'Player log is missing game '+g.id);
      continue;
    }
    try{
      checkGame(log.games[g.id],g,log.players,used);
    }catch(e){throw new Error('Player log game '+g.id+': '+e.message,{cause:e})}
  }
  if(!partial)for(const id of Object.keys(log.players))check(used.has(id),'Player '+id+' appears in no game');
  if(coverage){
    const [logged,total]=logCoverage(log,history), needed=coverageNeeded(total);
    check(logged>=needed,'Player log covers '+logged+' of '+total+' games, fewer than the '+needed+
      ' (98%) the report card needs');
  }
  return log;
}

// A new log. The latest name wins, and the latest non-empty position.
export function mergeLines(log,gameId,lines){
  check(typeof gameId==='string' && gameKey(gameId),'Invalid game id');
  check(isMap(lines?.players) && ['a','h','dnp'].every(k=>Array.isArray(lines[k])),'Missing player lines for game '+gameId);
  const players={...log.players};
  for(const [id,[name,pos]] of Object.entries(lines.players))players[id]=[name,pos || players[id]?.[1] || ''];
  const copy=rows=>rows.map(row=>[...row]);
  return {season:log.season,through:log.through,source:log.source,players,
    games:{...log.games,[gameId]:{a:copy(lines.a),h:copy(lines.h),dnp:copy(lines.dnp)}}};
}

// Keeps only history's games and the players they use. Tolerates damaged entries.
export function pruneLog(log,history){
  const keep=new Set(history.games.map(g=>g.id)), used=new Set(), games={}, players={};
  for(const [id,game] of Object.entries(isMap(log?.games)?log.games:{})){
    if(!keep.has(id))continue;
    games[id]=game;
    for(const rows of [game?.a,game?.h,game?.dnp]){
      if(Array.isArray(rows))for(const row of rows)if(Array.isArray(row))used.add(String(row[0]));
    }
  }
  for(const [id,entry] of Object.entries(isMap(log?.players)?log.players:{}))if(used.has(id))players[id]=entry;
  return {season:log?.season,through:history.through,source:log?.source,players,games};
}

// One player and one game per line keeps each daily diff small. Keys sort numerically.
export function serializeLog(log){
  checkLog(log);
  check(typeof log.through==='string' && /^\d{4}-\d\d-\d\d$/.test(log.through),'Player log needs a YYYY-MM-DD cutoff');
  function block(map,text){
    const keys=Object.keys(map).sort(byNumber);
    return keys.length?'{\n'+keys.map(k=>JSON.stringify(k)+':'+text(map[k],k)).join(',\n')+'\n}':'{}';
  }
  const games=block(log.games,(game,id)=>{
    check(isMap(game) && exactly(game,['a','h','dnp']) && ['a','h','dnp'].every(k=>Array.isArray(game[k]) &&
      game[k].every(row=>Array.isArray(row) && (k==='dnp'?row.length===3:[lineKeys.length,extendedLength].includes(row.length)) && row.every(natural))),
      'Malformed player log game '+id);
    return JSON.stringify({a:game.a,h:game.h,dnp:game.dnp});
  });
  return '{"season":'+season+',"through":'+JSON.stringify(log.through)+',"source":'+JSON.stringify(summarySource)+
    ',"players":'+block(log.players,entry=>JSON.stringify(entry))+',"games":'+games+'}\n';
}

export async function readPlayerLog(file=playerLogFile){
  let text;
  try{
    text=await readFile(file,'utf8');
  }catch(e){
    if(e.code==='ENOENT')return null;
    throw e;
  }
  try{
    return JSON.parse(text);
  }catch(e){throw new Error('Player log is not valid JSON. '+e.message,{cause:e})}
}

export async function writePlayerLog(file,log){
  await atomicWrite(file instanceof URL?fileURLToPath(file):file,serializeLog(log));
}

// One row per team-game and group, in history order: away then home, G F C TEAM.
// Positions come from the players map. G+F+C equals TEAM for every stat.
export function groupRows(history,log){
  const rows=[];
  for(const g of history.games){
    if(!Object.hasOwn(log.games,g.id))continue;
    for(const [field,home,off,def] of [['a',0,g.away,g.home],['h',1,g.home,g.away]]){
      const sums=Object.fromEntries([...groups,'TEAM'].map(k=>[k,Object.fromEntries(totals.map(s=>[s,0]))]));
      for(const row of log.games[g.id][field]){
        const pos=log.players[row[0]]?.[1];
        check(groups.includes(pos),'Player '+row[0]+' in game '+g.id+' has no G, F or C position');
        for(const s of totals){
          sums[pos][s]+=row[column[s]];
          sums.TEAM[s]+=row[column[s]];
        }
      }
      for(const [group,line] of Object.entries(sums)){
        const fp=Object.entries(fpWeights).reduce((total,[s,w])=>total+w*line[s],0);
        rows.push({id:g.id,date:g.date,off,def,home,g:group,...line,fp});
      }
    }
  }
  return rows;
}

// What each defense has allowed to opposing guards, forwards and centers: exact totals
// and the number of games behind them (n). Only games that pass every check count. The
// cutoff is the last day that has one and by which they make up at least 98% of history's
// games, so a late or thin log gives an older table. Up to 2% of games can still be missing,
// also from the newest day. Every team needs ten games, as in teamRates. A log that cannot
// supply this throws.
export function positionTable(log,history){
  checkLog(log);
  const exact=new Set(), days=new Map();
  for(const g of history.games){
    const day=days.get(g.date)??days.set(g.date,[0,0]).get(g.date);
    day[0]++;
    if(!Object.hasOwn(log.games,g.id))continue;
    try{
      checkGame(log.games[g.id],g,log.players,new Set());
    }catch{continue}
    exact.add(g.id);
    day[1]++;
  }
  let through=null, played=0, logged=0;
  for(const [date,[games,verified]] of [...days].sort(([a],[b])=>a<b?-1:1)){
    played+=games;
    logged+=verified;
    if(verified && logged>=coverageNeeded(played))through=date;
  }
  const keys=Object.keys(fpWeights), teams=[...new Set(history.games.flatMap(g=>[g.away,g.home]))].sort();
  const data=Object.fromEntries(teams.map(t=>[t,{n:0,...Object.fromEntries(groups.map(g=>[g,Object.fromEntries(keys.map(k=>[k,0]))]))}]));
  for(const r of groupRows({games:history.games.filter(g=>exact.has(g.id) && g.date<=through)},log)){
    if(r.g==='TEAM')data[r.def].n++;
    else for(const k of keys)data[r.def][r.g][k]+=r[k];
  }
  check(teams.length===30 && teams.every(t=>data[t].n>=10),'Player log has fewer than ten verified games for a team');
  return {through,data};
}

// One row per starter and game, in history order. Same positions as groupRows.
export function starterRows(history,log){
  const rows=[];
  for(const g of history.games){
    if(!Object.hasOwn(log.games,g.id))continue;
    for(const [field,off,def] of [['a',g.away,g.home],['h',g.home,g.away]])for(const row of log.games[g.id][field]){
      if(!row[column.starter])continue;
      rows.push({id:g.id,date:g.date,player:row[0],g:log.players[row[0]][1],off,def,
        ...Object.fromEntries(Object.keys(fpWeights).map(k=>[k,row[column[k]]]))});
    }
  }
  return rows;
}

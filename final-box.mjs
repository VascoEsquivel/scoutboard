// Add game-level splits only after the final box agrees with the scoreboard.
// Verify appearance totals in memory. History keeps only the two team box
// scores. An optional sink receives each downloaded game's player lines, and
// reconcile() follows ESPN's later corrections to a saved game.
import assert from 'node:assert/strict';
import {easternTime} from './refresh-schedule.mjs';

export const summarySource='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary';
const canonical = code => ({GS:'GSW', NO:'NOP', NY:'NYK', SA:'SAS', UTAH:'UTA', WSH:'WAS'})[code] || code;
const natural = n => Number.isSafeInteger(n) && n >= 0;
function count(text){
  assert.ok(typeof text==='string' && /^\d{1,3}$/.test(text),'Missing count');
  return Number(text);
}
function attempts(s){
  const parts=s?.split('-');
  assert.equal(parts?.length,2,'Expected makes and attempts');
  const [made,total]=parts.map(count);
  assert.ok(made<=total,'More makes than attempts');
  return [made,total];
}
function teamEntry(list,code,side){
  const rows=list.filter(x=>canonical(x.team.abbreviation)===code);
  assert.equal(rows.length,1,'Missing or duplicated '+side+' team');
  return rows[0];
}
function finalEvent(g,header){
  const event=header?.competitions?.[0];
  assert.ok(header?.id===g.id && header.season?.type===2 && header.season.year===2027 &&
    event?.status?.type?.completed===true && event.status.type.name==='STATUS_FINAL' &&
    easternTime(new Date(event.date)).date===g.date,'Game ID, season, date or final status mismatch');
  return event;
}
// Use canonical names. Each must appear exactly once in the team box.
function teamStats(stats){
  return name=>{
    const matches=stats.filter(x=>x.name===name);
    assert.equal(matches.length,1,'Missing or duplicated '+name);
    return matches[0].displayValue;
  };
}
// ESPN sometimes lists a player as having played with no minutes ("--" or empty)
// and nothing else. Such a row adds nothing and is stored as a DNP.
const blank=new Set(['0','0-0','--']);
function noMinutes(labels,stats){
  const at=labels.indexOf('MIN');
  return at>=0 && Array.isArray(stats) && stats.length===labels.length && (stats[at]==='--' || stats[at]==='') &&
    stats.every((value,i)=>i===at || blank.has(value));
}
function verifyAppearances({labels,athletes},team,seen){
  const lines=athletes.filter(row=>row.didNotPlay===false);
  assert.ok(lines.length>=5 && lines.length<=20,'Incomplete team appearances');
  assert.equal(new Set(labels).size,labels.length,'Duplicate stat column');
  const totals={pts:0,reb:0,ast:0,stl:0,blk:0,pm:0};
  for(const {athlete,stats} of lines){
    const id=athlete.id;
    assert.ok(typeof id==='string' && /^\d+$/.test(id) && !seen.has(id),'Invalid or duplicate player');
    seen.add(id);
    if(noMinutes(labels,stats))continue;
    const stat=label=>stats[labels.indexOf(label)];
    for(const k of ['pts','reb','ast','stl','blk'])totals[k]+=count(stat(k.toUpperCase()));
    totals.pm+=attempts(stat('3PT'))[0];
  }
  for(const [k,value] of Object.entries(totals))assert.equal(value,team[k],'Player totals disagree on '+k);
}
export const extraStats=['or','dr','stl','blk','tov','fga','fta'];
export function validateFinal(game){
  for(const team of [game.a,game.h]){
    assert.ok(extraStats.every(k=>natural(team[k])) &&
      team.or+team.dr===team.reb && team.fga>=team.pa && team.fga>=team.ast,
      'Invalid or incomplete team box for '+game.id);
  }
  return game;
}
export function fromSummary(g,raw){
  const {header,boxscore}=raw;
  const event=finalEvent(g,header);
  const result={...g}, seen=new Set();
  for(const [field,side] of [['a','away'],['h','home']]){
    const find=list=>teamEntry(list,g[side],side);
    const competitor=find(event.competitors);
    assert.ok(competitor.homeAway===side && count(competitor.score)===g[field].pts,'Score mismatch');
    const get=teamStats(find(boxscore.teams).statistics);
    const [fg,fga]=attempts(get('fieldGoalsMade-fieldGoalsAttempted'));
    const [ft,fta]=attempts(get('freeThrowsMade-freeThrowsAttempted'));
    const [pm,pa]=attempts(get('threePointFieldGoalsMade-threePointFieldGoalsAttempted'));
    const line=g[field];
    assert.ok(pm===line.pm && pa===line.pa && pm<=fg && line.ast<=fg && fg*2+pm+ft===line.pts &&
      count(get('assists'))===line.ast && count(get('totalRebounds'))===line.reb, 'Scoreboard mismatch '+g[side]);
    result[field]={...line,or:count(get('offensiveRebounds')),dr:count(get('defensiveRebounds')),
      stl:count(get('steals')),blk:count(get('blocks')),tov:count(get('turnovers')),fga,fta};
    verifyAppearances(find(boxscore.players).statistics[0],result[field],seen);
  }
  return validateFinal(result);
}
// The original 13 columns never move. New lines may also carry the verified
// offensive rebounds, field goals made and personal fouls, in that order.
export const lineKeys=['id','min','pts','reb','ast','pm','pa','stl','blk','tov','fga','fta','starter'];
export const extendedLength=lineKeys.length+3;
const lineTotals=['pts','reb','ast','pm','pa','stl','blk','fga','fta'];
const columns=['MIN','PTS','FG','3PT','FT','REB','AST','TO','STL','BLK'];
const groups=new Set(['G','F','C']);
export const validName=name=>typeof name==='string' && name===name.trim() && name.length>=1 && name.length<=60 &&
  !/[\p{Cc}\u2028\u2029<]/u.test(name);
// 0 coach's decision, 1 injury, illness or rest (ESPN names the body part), 2 administrative or unstated.
export function dnpCode(reason){
  const text=typeof reason==='string'?reason.trim():'';
  if(/COACH(?:['’]?S)? DECISION/i.test(text))return 0;
  return !text || /NOT WITH TEAM|PERSONAL|SUSPEN|G[- ]?LEAGUE|ASSIGN|TWO[- ]?WAY|TRADE|INACTIVE|NOT ACTIVE/i.test(text)?2:1;
}
// Shared with validatePlayerLog. One side's lines must rebuild its verified team box.
export function verifyLines(rows,team,label){
  assert.ok(Array.isArray(rows) && rows.length>=5 && rows.length<=20,label+' needs 5 to 20 player lines');
  assert.ok(team!==null && typeof team==='object',label+' has no team box');
  const sum=Object.fromEntries(lineKeys.map(k=>[k,0]));
  for(const row of rows){
    assert.ok(Array.isArray(row) && [lineKeys.length,extendedLength].includes(row.length) && row.every(natural) && row[12]<=1,
      label+' has a malformed player line');
    const [id,,pts,,,pm,pa,,,,fga,fta]=row;
    assert.ok(pm<=pa && pa<=fga && 3*pm<=pts && pts<=2*fga+pm+fta,'Impossible shooting line for player '+id);
    if(row.length===extendedLength){
      const ftm=pts-2*row[14]-pm;
      assert.ok(row[13]<=row[3]&&row[14]>=pm&&row[14]<=fga&&ftm>=0&&ftm<=fta,
        'Invalid rebound or shooting split for player '+id);
    }
    for(let i=1;i<12;i++)sum[lineKeys[i]]+=row[i];
  }
  for(const k of lineTotals)assert.ok(sum[k]===team[k],label+' player totals disagree on '+k);
  if(rows.some(r=>r.length===extendedLength)){
    assert.ok(rows.every(r=>r.length===extendedLength)&&rows.reduce((s,r)=>s+r[13],0)===team.or,
      label+' player offensive rebounds disagree with the team total');
  }
  assert.ok(sum.tov<=team.tov,label+' player turnovers exceed the team total');
  assert.ok([0,1,2,3,4].some(k=>Math.abs(sum.min-240-25*k)<=5),label+' minutes add up to '+sum.min+', not a full game');
  return rows;
}
// A missing or inconsistent optional column must not invalidate the base box.
// Use the same identity and totals checks when upgrading an older archived box.
export function addSplits(rows,{labels,athletes},team){
  try{
    const players=new Map(athletes.filter(a=>a.didNotPlay===false).map(a=>[+a.athlete.id,a.stats]));
    const next=rows.map(row=>{
      const stats=players.get(row[0]);
      const get=k=>stats[labels.indexOf(k)];
      const [fgm,fga]=attempts(get('FG')), [ftm,fta]=attempts(get('FT')), [pm,pa]=attempts(get('3PT'));
      const o=count(get('OREB'));
      assert.ok(o+count(get('DREB'))===row[3]&&count(get('REB'))===row[3]&&count(get('PTS'))===row[2]&&
        pm===row[5]&&pa===row[6]&&fga===row[10]&&fta===row[11]&&2*fgm+pm+ftm===row[2]);
      return [...row.slice(0,lineKeys.length),o,fgm,count(get('PF'))];
    });
    return verifyLines(next,team,'Extended box');
  }catch{return rows}
}
// final must be fromSummary(g,raw), or in reconcile() the saved verified game.
// Returns {players:{id:[name,pos]},a,h,dnp:[[id,side,code]]} or throws.
export function playerLines(g,raw,final){
  assert.ok(raw?.header?.id===g.id && final?.id===g.id && Array.isArray(raw.boxscore?.players),
    'Summary or verified box does not match game '+g.id);
  const lines={players:{},a:[],h:[],dnp:[]}, seen=new Set();
  for(const [field,side,code] of [['a','away',0],['h','home',1]]){
    const team=g[side];
    const {labels,athletes}=teamEntry(raw.boxscore.players,team,side).statistics?.[0] ?? {};
    assert.ok(Array.isArray(labels) && Array.isArray(athletes),'Missing '+team+' player table');
    const at=Object.fromEntries(columns.map(label=>{
      const i=labels.indexOf(label);
      assert.ok(i>=0 && labels.lastIndexOf(label)===i,'Missing or duplicated '+label+' column');
      return [label,i];
    }));
    athletes.forEach((row,index)=>{
      try{
        const {athlete,didNotPlay,starter,stats,reason}=row ?? {};
        assert.ok(typeof didNotPlay==='boolean','didNotPlay is not a boolean');
        assert.ok(typeof athlete?.id==='string' && /^\d+$/.test(athlete.id) && Number.isSafeInteger(+athlete.id),
          'Invalid player id');
        const id=+athlete.id, pos=athlete.position?.abbreviation;
        assert.ok(!seen.has(id),'Duplicate player '+id);
        seen.add(id);
        const name=typeof athlete.displayName==='string'?athlete.displayName.trim():'';
        assert.ok(validName(name),'Invalid name for player '+id);
        // Listed as playing with no minutes and nothing else: a DNP with no reason (code 2).
        const idle=!didNotPlay && noMinutes(labels,stats);
        if(didNotPlay || idle){
          lines.dnp.push([id,code,idle?2:dnpCode(reason)]);
          lines.players[id]=[name,groups.has(pos)?pos:''];
          return;
        }
        assert.ok(groups.has(pos),'Unknown position for player '+id);
        assert.ok(typeof starter==='boolean','Invalid starter flag for player '+id);
        assert.ok(Array.isArray(stats),'Missing stats for player '+id);
        const stat=label=>stats[at[label]];
        assert.ok(stat('MIN')!=='--' && stat('MIN')!=='','Stats without minutes for player '+id);
        const [fgm,fga]=attempts(stat('FG')), [pm,pa]=attempts(stat('3PT')), [ftm,fta]=attempts(stat('FT'));
        const pts=count(stat('PTS'));
        assert.ok(pm<=fgm && pa<=fga,'More threes than field goals for player '+id);
        assert.ok(pts===2*fgm+pm+ftm,'Points do not match the makes for player '+id);
        lines[field].push([id,count(stat('MIN')),pts,count(stat('REB')),count(stat('AST')),pm,pa,
          count(stat('STL')),count(stat('BLK')),count(stat('TO')),fga,fta,starter?1:0]);
        lines.players[id]=[name,pos];
      }catch(e){throw new Error(team+' player row '+(index+1)+': '+e.message,{cause:e})}
    });
    verifyLines(lines[field],final[field],team);
    lines[field]=addSplits(lines[field],{labels,athletes},final[field]);
  }
  return lines;
}
// ESPN's own scoreboard fields for one side, read from the summary's team box.
function espnLine(raw,g,side){
  const get=teamStats(teamEntry(raw.boxscore.teams,g[side],side).statistics);
  const [fg]=attempts(get('fieldGoalsMade-fieldGoalsAttempted'));
  const [ft]=attempts(get('freeThrowsMade-freeThrowsAttempted'));
  const [pm,pa]=attempts(get('threePointFieldGoalsMade-threePointFieldGoalsAttempted'));
  return {pm,pa,pts:2*fg+pm+ft,ast:count(get('assists')),reb:count(get('totalRebounds'))};
}
// Every team line field history keeps, in its saved order.
export const teamKeys=['pm','pa','pts','ast','reb',...extraStats];
const corrections=(g,game)=>[['a','away'],['h','home']].flatMap(([field,side])=>
  teamKeys.filter(k=>game[field][k]!==g[field][k]).map(k=>g[side]+' '+k+' '+g[field][k]+' to '+game[field][k]));
// A saved history game against ESPN's current summary. Returns {game,lines,changed,kind}:
// the game history should keep, its player lines and the corrected fields.
//   saved:     the summary rebuilds the saved game exactly.
//   corrected: ESPN corrected the box after history saved it. Its summary is final, for
//              the same game, its score equals the points from its own team box and its
//              players add up exactly to that box, so history follows ESPN.
//   players:   ESPN's team box disagrees with its own players, whose lines still pass
//              every check against the saved game. History stays as saved.
// Anything else throws why the summary no longer matches the saved game.
export function reconcile(g,raw){
  validateFinal(g);
  let reason;
  try{
    const final=fromSummary(g,raw);
    const changed=extraStats.filter(k=>final.a[k]!==g.a[k] || final.h[k]!==g.h[k]);
    assert.ok(!changed.length,"ESPN's box score no longer matches the saved team totals ("+changed.join(', ')+')');
    return {game:g,lines:playerLines(g,raw,final),changed:[],kind:'saved'};
  }catch(e){reason=e}
  try{
    const espn={...g,a:espnLine(raw,g,'away'),h:espnLine(raw,g,'home')};
    const final=fromSummary(espn,raw), lines=playerLines(espn,raw,final), changed=corrections(g,final);
    return changed.length?{game:final,lines,changed,kind:'corrected'}:{game:g,lines,changed,kind:'saved'};
  }catch{}
  try{
    const event=finalEvent(g,raw.header);
    for(const [field,side] of [['a','away'],['h','home']]){
      const competitor=teamEntry(event.competitors,g[side],side);
      assert.ok(competitor.homeAway===side && count(competitor.score)===g[field].pts,'Score mismatch');
    }
    return {game:g,lines:playerLines(g,raw,g),changed:[],kind:'players'};
  }catch{}
  throw reason;
}
// Nothing here may fail the refresh or alter its result. The sink is called
// once per downloaded game with (id, lines) or (id, null, error).
function deliver(sink,game,raw,final){
  let lines=null, error=null, ok=false;
  try{lines=playerLines(game,raw,final);ok=true}catch(e){error=e}
  const warn=e=>{try{console.warn('::warning::Player lines for game '+game.id+' were not recorded. '+(e?.message??e))}catch{}};
  try{
    const pending=ok?sink(game.id,lines):sink(game.id,null,error);
    if(typeof pending?.then==='function')pending.then(undefined,warn);
  }catch(e){warn(e)}
}
export async function loadBox(game){
  const url=summarySource+'?event='+game.id;
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Object.assign(new Error('ESPN box response '+res.status),{status:res.status});
  return res.json();
}
// An HTTP 4xx reply means ESPN has no usable box score for that game (404 once it
// stops serving one): a data failure for that game alone, not a network failure.
// 408 and 429 only ask us to wait, so they still count as network failures.
export function dataFailure(error){
  const status=error?.status;
  return Number.isInteger(status) && status>=400 && status<500 && status!==408 && status!==429;
}
export async function addFinals(games,load=loadBox,sink){
  const enriched=[];
  for(const game of games){
    try{
      const saved=extraStats.some(k=>Object.hasOwn(game.a,k)||Object.hasOwn(game.h,k));
      if(saved)enriched.push(validateFinal(game));
      else{
        const raw=await load(game), final=fromSummary(game,raw);
        enriched.push(final);
        if(typeof sink==='function')deliver(sink,game,raw,final);
      }
    }catch(e){throw new Error('Unverified final box '+game.id+' on '+game.date+' / '+e.message,{cause:e})}
  }
  return enriched;
}
export function teamRates(games,teams){
  const rows=Object.fromEntries(teams.map(t=>[t,{made:[],allowed:[]}]));
  for(const game of games){
    validateFinal(game);
    for(const [t,own,other] of [[game.away,game.a,game.h],[game.home,game.h,game.a]]){
      rows[t].made.push(own);
      rows[t].allowed.push(other);
    }
  }
  function windows(entries){
    assert.ok(entries.length>=10,'Need ten completed games per team');
    return [entries,entries.slice(-10),entries.slice(-5)].map(ls=>{
      const sum=k=>ls.reduce((n,row)=>n+row[k],0);
      // Match Form's full-precision ranking. Round only for display.
      const line=Object.fromEntries(['pm','pa','or','dr','reb','pts','ast','stl','blk'].map(k=>[k,sum(k)/ls.length]));
      assert.ok(sum('pa')>0,'No attempts in window');
      line.pct=100*sum('pm')/sum('pa');
      return line;
    });
  }
  return Object.fromEntries(teams.map(t=>[t,{gp:rows[t].made.length,attack:windows(rows[t].made),defense:windows(rows[t].allowed)}]));
}

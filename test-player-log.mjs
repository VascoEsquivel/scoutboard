import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {summarySource} from './final-box.mjs';
import {
  coverageNeeded, emptyLog, fpWeights, groupRows, logCoverage, mergeLines, playerLogFile, positionTable, pruneLog,
  readPlayerLog, serializeLog, starterRows, validatePlayerLog, writePlayerLog
} from './player-log.mjs';

// Offline only: synthetic games, never the real player-log.json.
// Nine players per side: [pos, min, pts, reb, ast, pm, pa, stl, blk, tov, fga, fta, starter]
const roster=[
  ['G',36,23,4,7,3,8,2,0,3,17,5,1],['G',34,16,3,4,2,6,1,0,2,14,2,1],['F',33,18,8,3,1,4,1,1,2,15,4,1],
  ['F',32,13,6,2,2,5,0,1,1,11,2,1],['C',30,14,11,2,0,0,1,2,2,9,4,1],['G',25,9,2,3,1,4,1,0,1,8,2,0],
  ['F',20,5,4,1,1,3,0,0,1,6,0,0],['C',18,5,5,0,0,0,0,1,0,4,2,0],['G',12,3,1,1,1,2,1,0,0,3,0,0]
];
const columns=['min','pts','reb','ast','pm','pa','stl','blk','tov','fga','fta'];
function side(base,bonus=0){
  const rows=roster.map(([,...line],i)=>[base+i+1,...line]);
  rows[0][2]+=bonus;
  const total=k=>rows.reduce((n,row)=>n+row[columns.indexOf(k)+1],0);
  const team=Object.fromEntries(['pm','pa','pts','ast','reb','stl','blk','fga','fta'].map(k=>[k,total(k)]));
  // The team total also counts one turnover no player owns.
  Object.assign(team,{or:10,dr:team.reb-10,tov:total('tov')+1});
  const players=Object.fromEntries(roster.map(([pos],i)=>[base+i+1,['Player '+(base+i+1),pos]]));
  return {rows,team,players};
}
function fixture(){
  const history={through:'2026-10-21',games:[]}, log=emptyLog('2026-10-21');
  for(const [id,date,away,home,a,h] of [
    ['401900001','2026-10-20','BOS','DET',1000,2000],
    ['401900002','2026-10-20','PHI','NYK',3000,4000],
    ['401900003','2026-10-21','DET','BOS',2000,1000]
  ]){
    const A=side(a), H=side(h,1);
    history.games.push({id,date,away,home,a:A.team,h:H.team});
    Object.assign(log.players,A.players,H.players);
    log.games[id]={a:A.rows,h:H.rows,dnp:[]};
  }
  Object.assign(log.players,{1010:['Bench Forward','F'],2010:['Injured Guard','']});
  log.games['401900001'].dnp=[[1010,0,0],[2010,1,1]];
  return {history,log};
}
const linesOf=(log,id)=>{
  const game=log.games[id], ids=[...game.a,...game.h,...game.dnp].map(row=>String(row[0]));
  return {players:Object.fromEntries(ids.map(k=>[k,log.players[k]])),...structuredClone(game)};
};

test('exports the log location next to the module, Sleeper weights and an empty log',()=>{
  assert.equal(playerLogFile,join(dirname(fileURLToPath(import.meta.url)),'player-log.json'));
  assert.deepEqual({...fpWeights},{pts:.5,reb:1,ast:1,pm:.5,stl:2,blk:2,tov:-1});
  assert.ok(Object.isFrozen(fpWeights));
  assert.deepEqual(emptyLog('2026-10-21'),{season:2027,through:'2026-10-21',source:summarySource,players:{},games:{}});
  const {history}=fixture();
  assert.ok(validatePlayerLog(emptyLog(),history,{partial:true}));
  assert.throws(()=>validatePlayerLog(emptyLog('2026-10-21'),history),{message:'Player log is missing game 401900001'});
});
test('a complete log validates strictly, and a subset or older cutoff only partially',()=>{
  const {history,log}=fixture();
  assert.equal(validatePlayerLog(log,history),log);
  assert.equal(validatePlayerLog(log,history,{partial:true}),log);
  const older=pruneLog(log,{through:'2026-10-20',games:history.games.slice(0,2)});
  assert.throws(()=>validatePlayerLog(older,history),{message:'Player log ends 2026-10-20 but history ends 2026-10-21'});
  assert.equal(validatePlayerLog(older,history,{partial:true}),older);
  const subset={...older,through:history.through};
  assert.throws(()=>validatePlayerLog(subset,history),{message:'Player log is missing game 401900003'});
  assert.equal(validatePlayerLog(subset,history,{partial:true}),subset);
  // A DNP-only player may have any position or none.
  log.players[2010][1]='C';
  assert.ok(validatePlayerLog(log,history));
});
test('validation names the failing game and enforces every playerLines rule',()=>{
  const g1='Player log game 401900001: ', g2='Player log game 401900002: ';
  for(const [change,message,strictOnly=false] of [
    [l=>{l.games['401900001'].h[0][0]=1001},g1+'duplicate player 1001'],
    [l=>{l.games['401900001'].dnp[0][0]=1002},g1+'duplicate player 1002'],
    [l=>{l.games['401900001'].dnp.push([2010,1,0])},g1+'duplicate player 2010'],
    [l=>{delete l.players[2003]},g1+'player 2003 is missing from players'],
    [l=>{l.games['401900002'].a[1][2]+=1},g2+'PHI player totals disagree on pts'],
    [l=>{l.games['401900002'].h[3][10]-=1},g2+'NYK player totals disagree on fga'],
    [(l,h)=>{h.games[1].a.tov=11},g2+'PHI player turnovers exceed the team total'],
    [(l,h)=>{h.games[1].h.stl+=1},g2+'NYK player totals disagree on stl'],
    [(l,h)=>{delete h.games[1].h.fta},g2+'NYK player totals disagree on fta'],
    [l=>{l.games['401900002'].h[0][1]+=10},g2+'NYK minutes add up to 250, not a full game'],
    [l=>{l.games['401900002'].a.splice(4)},g2+'PHI needs 5 to 20 player lines'],
    [l=>{l.games['401900002'].a[0][3]=4.5},g2+'PHI has a malformed player line'],
    [l=>{l.games['401900002'].a[0][7]=-1},g2+'PHI has a malformed player line'],
    [l=>{l.games['401900002'].a[0][12]=2},g2+'PHI has a malformed player line'],
    [l=>{l.games['401900002'].a[0][0]='3001'},g2+'PHI has a malformed player line'],
    [l=>{l.games['401900002'].a[0].pop()},g2+'PHI has a malformed player line'],
    [l=>{l.games['401900002'].a[0][5]=9},g2+'Impossible shooting line for player 3001'],
    [l=>{l.players[1005][1]=''},g1+'player 1005 played without a G, F or C position'],
    [l=>{l.games['401900001'].dnp[0]=[1010,2,0]},g1+'invalid DNP row'],
    [l=>{l.games['401900001'].dnp[0]=[1010,0,3]},g1+'invalid DNP row'],
    [l=>{l.games['401900001'].note='x'},g1+'expected exactly a, h and dnp lists'],
    [l=>{delete l.games['401900001'].dnp},g1+'expected exactly a, h and dnp lists'],
    [l=>{l.games['401999999']=l.games['401900001']},'Player log game 401999999 is not in the history'],
    [l=>{l.games.abc={}},'Invalid game id in player log'],
    [l=>{l.players['01001']=['Padded Id','G']},'Invalid player id in player log'],
    [l=>{l.players[1001][0]='<script>'},'Invalid name or position for player 1001'],
    [l=>{l.players[1001][0]=' Spaced'},'Invalid name or position for player 1001'],
    [l=>{l.players[1001][0]='x'.repeat(61)},'Invalid name or position for player 1001'],
    [l=>{l.players[1001][1]='PG'},'Invalid name or position for player 1001'],
    [l=>{l.players[1001].push(1)},'Invalid name or position for player 1001'],
    [l=>{l.season=2026},'Player log season must be 2027'],
    [l=>{l.source='https://example.org'},'Unrecognized player log source'],
    [l=>{l.extra=true},'Player log must have exactly season, through, source, players and games'],
    [l=>{l.players=[]},'Player log players and games must be objects'],
    [l=>{delete l.games['401900003']},'Player log is missing game 401900003',true],
    [l=>{l.through='2026-10-20'},'Player log ends 2026-10-20 but history ends 2026-10-21',true],
    [l=>{l.players[9999]=['Nobody Used','G']},'Player 9999 appears in no game',true]
  ]){
    const {history,log}=fixture();
    change(log,history);
    assert.throws(()=>validatePlayerLog(log,history),{message},message);
    if(strictOnly)assert.equal(validatePlayerLog(log,history,{partial:true}),log);
    else assert.throws(()=>validatePlayerLog(log,history,{partial:true}),{message},message);
    // Coverage mode applies every exact check too. With three games, all three are needed.
    assert.throws(()=>validatePlayerLog(log,history,{coverage:true}),strictOnly?Error:{message},message);
  }
  assert.throws(()=>validatePlayerLog(null,fixture().history),/exactly season/);
  assert.throws(()=>validatePlayerLog(fixture().log,{}),/needs the verified game history/);
});
// Fifty games, the fewest for which the report card's 98% floor allows a missing game.
function season(count=50){
  const history={through:'2026-12-08',games:[]}, log=emptyLog(history.through);
  for(let i=0;i<count;i++){
    const id=String(401901000+i), A=side(1000), H=side(2000,1);
    history.games.push({id,date:'2026-12-08',away:'BOS',home:'DET',a:A.team,h:H.team});
    Object.assign(log.players,A.players,H.players);
    log.games[id]={a:A.rows,h:H.rows,dnp:[]};
  }
  return {history,log};
}
const without=(log,...ids)=>{
  const copy=structuredClone(log);
  for(const id of ids)delete copy.games[id];
  return copy;
};

test('the report card floor is 98% of history’s games, rounded up',()=>{
  assert.deepEqual([0,1,2,3,49,50,51,99,100,101,452,1230].map(coverageNeeded),[0,1,2,3,49,49,50,98,98,99,443,1206]);
  for(let total=1;total<=2000;total++){
    const needed=coverageNeeded(total);
    assert.ok(100*needed>=98*total && 100*(needed-1)<98*total,String(total));
  }
});
test('coverage mode needs history’s cutoff, only its games, each exact, and at least 98% of them',()=>{
  const {history,log}=season();
  assert.equal(validatePlayerLog(log,history,{coverage:true}),log);
  assert.deepEqual(logCoverage(log,history),[50,50]);
  // 49 of 50 meets the floor of 49. Strict validation still wants every game.
  const one=without(log,'401901007');
  assert.equal(validatePlayerLog(one,history,{coverage:true}),one);
  assert.deepEqual(logCoverage(one,history),[49,50]);
  assert.throws(()=>validatePlayerLog(one,history),{message:'Player log is missing game 401901007'});
  const two=without(log,'401901007','401901049');
  assert.throws(()=>validatePlayerLog(two,history,{coverage:true}),
    {message:'Player log covers 48 of 50 games, fewer than the 49 (98%) the report card needs'});
  assert.equal(validatePlayerLog(two,history,{partial:true}),two);
  // Coverage excuses missing games, nothing else.
  for(const [change,message] of [
    [l=>{l.through='2026-12-07'},'Player log ends 2026-12-07 but history ends 2026-12-08'],
    [l=>{l.games['401999999']=l.games['401901000']},'Player log game 401999999 is not in the history'],
    [l=>{l.games['401901003'].a[0][2]+=1},'Player log game 401901003: BOS player totals disagree on pts'],
    [l=>{l.games['401901049'].h[0][10]-=1},'Player log game 401901049: DET player totals disagree on fga'],
    [l=>{l.games['401901020'].dnp.push([1001,0,2])},'Player log game 401901020: duplicate player 1001'],
    [l=>{l.players[9999]=['Nobody Used','G']},'Player 9999 appears in no game'],
    [l=>{l.season=2026},'Player log season must be 2027']
  ]){
    const copy=structuredClone(one);
    change(copy);
    assert.throws(()=>validatePlayerLog(copy,history,{coverage:true}),{message},message);
  }
  assert.throws(()=>validatePlayerLog(log,history,{partial:true,coverage:true}),
    {message:'Player log validation is either partial or coverage, not both'});
  // Counting tolerates damaged logs, which validation then rejects.
  for(const [damaged,count] of [[null,0],[{games:null},0],[{games:[]},0],[{games:{'401999999':{},'401901001':null}},1]]){
    assert.deepEqual(logCoverage(damaged,history),[count,50]);
  }
});
test('the minutes rule allows rounding and up to four overtimes',()=>{
  for(const [extra,ok] of [[-5,true],[5,true],[-6,false],[6,false],[12,false],[25,true],[30,true],[31,false],[100,true],
    [105,true],[106,false],[125,false]]){
    const {history,log}=fixture();
    log.games['401900002'].a[0][1]+=extra;
    if(ok)assert.ok(validatePlayerLog(log,history),String(extra));
    else assert.throws(()=>validatePlayerLog(log,history),{message:'Player log game 401900002: PHI minutes add up to '+
      (240+extra)+', not a full game'});
  }
});
test('mergeLines adds a game without touching its inputs; the latest name and non-empty position win',()=>{
  const {history,log}=fixture();
  const start=emptyLog(history.through), first=linesOf(log,'401900001');
  const one=mergeLines(start,'401900001',first);
  assert.deepEqual(start,emptyLog(history.through));
  assert.deepEqual(Object.keys(one),['season','through','source','players','games']);
  assert.deepEqual(one.games['401900001'],log.games['401900001']);
  one.games['401900001'].a[0][2]=99;
  assert.equal(first.a[0][2],23);
  const two=mergeLines(one,'401900002',linesOf(log,'401900002'));
  assert.deepEqual(Object.keys(two.games),['401900001','401900002']);
  assert.equal(Object.keys(one.games).length,1);
  // Game 3: a renamed player, a missing position and a new position.
  const third=linesOf(log,'401900003');
  third.players[1001]=['Renamed Player',''];
  third.players[1002]=['Player 1002','C'];
  third.dnp=[[2010,0,2]];
  third.players[2010]=['Injured Guard',''];
  const three=mergeLines(two,'401900003',third);
  assert.deepEqual(three.players[1001],['Renamed Player','G']);
  assert.deepEqual(three.players[1002],['Player 1002','C']);
  assert.deepEqual(three.players[2010],['Injured Guard','']);
  assert.deepEqual(two.players[1001],['Player 1001','G']);
  const final={...three,games:{...three.games,'401900001':log.games['401900001']}};
  assert.ok(validatePlayerLog(final,history));
  // A repeated merge replaces the game rather than duplicating it.
  assert.deepEqual(mergeLines(final,'401900003',third),final);
  assert.throws(()=>mergeLines(start,'40190000x',first),/Invalid game id/);
  assert.throws(()=>mergeLines(start,'401900001',{players:{},a:[]}),/Missing player lines for game 401900001/);
});
test('pruneLog keeps only history games and the players they use, and sets the cutoff',()=>{
  const {history,log}=fixture();
  log.games['401999999']=structuredClone(log.games['401900002']);
  log.players[9999]=['Nobody Used','G'];
  const older={through:'2026-10-20',games:history.games.slice(0,2)};
  const pruned=pruneLog(log,older);
  assert.deepEqual(Object.keys(pruned),['season','through','source','players','games']);
  assert.deepEqual(Object.keys(pruned.games),['401900001','401900002']);
  assert.equal(pruned.through,'2026-10-20');
  assert.ok(!('9999' in pruned.players) && '1010' in pruned.players && '2010' in pruned.players);
  assert.equal(validatePlayerLog(pruned,older),pruned);
  assert.ok('401999999' in log.games && '9999' in log.players && log.through==='2026-10-21');
  const only3=pruneLog(log,{through:'2026-10-21',games:history.games.slice(2)});
  assert.equal(Object.keys(only3.players).length,18);
  assert.ok(!('1010' in only3.players));
  // Damaged entries never crash pruning. Validation then names them.
  const damaged=pruneLog({...log,games:{...log.games,'401900002':null,'401900003':{a:'x',h:[null,[]]}}},history);
  assert.deepEqual(Object.keys(damaged.games),['401900001','401900002','401900003']);
  assert.throws(()=>validatePlayerLog(damaged,history,{partial:true}),/game 401900002/);
  assert.deepEqual(pruneLog(null,history),{season:undefined,through:'2026-10-21',source:undefined,players:{},games:{}});
});
test('groupRows splits each team-game into G, F, C and TEAM with exact sums and Sleeper FP',()=>{
  const {history,log}=fixture();
  const rows=groupRows(history,log);
  assert.equal(rows.length,history.games.length*2*4);
  assert.deepEqual(Object.keys(rows[0]),['id','date','off','def','home','g','min','pts','reb','ast','pm','stl','blk','tov','fp']);
  assert.deepEqual(rows.slice(0,4).map(r=>[r.id,r.date,r.off,r.def,r.home,r.g,r.min,r.pts,r.reb,r.ast,r.pm,r.stl,r.blk,r.tov,r.fp]),[
    ['401900001','2026-10-20','BOS','DET',0,'G',107,51,10,15,7,5,0,6,58],
    ['401900001','2026-10-20','BOS','DET',0,'F',85,36,18,6,4,1,2,4,46],
    ['401900001','2026-10-20','BOS','DET',0,'C',48,19,16,2,0,1,3,2,33.5],
    ['401900001','2026-10-20','BOS','DET',0,'TEAM',240,106,44,23,11,7,5,12,137.5]
  ]);
  assert.deepEqual(rows.filter(r=>r.g==='TEAM').map(r=>[r.id,r.off,r.def,r.home,r.pts]),[
    ['401900001','BOS','DET',0,106],['401900001','DET','BOS',1,107],['401900002','PHI','NYK',0,106],
    ['401900002','NYK','PHI',1,107],['401900003','DET','BOS',0,106],['401900003','BOS','DET',1,107]
  ]);
  for(let i=0;i<rows.length;i+=4){
    const [G,F,C,TEAM]=rows.slice(i,i+4);
    assert.deepEqual([G,F,C,TEAM].map(r=>r.g),['G','F','C','TEAM']);
    const game=history.games[i>>3], line=(i>>2)%2?game.h:game.a;
    for(const k of ['min','pts','reb','ast','pm','stl','blk','tov','fp'])assert.equal(G[k]+F[k]+C[k],TEAM[k],k);
    for(const k of ['pts','reb','ast','pm','stl','blk'])assert.equal(TEAM[k],line[k],k);
    for(const r of [G,F,C,TEAM])assert.equal(r.fp,Object.entries(fpWeights).reduce((n,[k,w])=>n+w*r[k],0));
  }
  // Groups follow the players map, and missing games are skipped.
  log.players[1009][1]='C';
  delete log.games['401900002'];
  const moved=groupRows(history,log);
  assert.equal(moved.length,16);
  assert.deepEqual(moved.slice(0,4).map(r=>[r.g,r.pts,r.min]),[['G',48,95],['F',36,85],['C',22,60],['TEAM',106,240]]);
  log.players[1009][1]='';
  assert.throws(()=>groupRows(history,log),/Player 1009 in game 401900001 has no G, F or C position/);
});
test('starterRows lists each starter once per game, with his line, his group and both teams',()=>{
  const {history,log}=fixture(), rows=starterRows(history,log);
  assert.deepEqual(rows[0],{id:'401900001',date:'2026-10-20',player:1001,g:'G',off:'BOS',def:'DET',pts:23,reb:4,ast:7,pm:3,stl:2,blk:0,tov:3});
  // Away, then home, in history order. The four bench players of each side never count.
  assert.deepEqual(rows.map(r=>[r.id,r.player,r.g,r.off,r.def].join(' ')),[
    ['401900001',1000,'BOS','DET'],['401900001',2000,'DET','BOS'],['401900002',3000,'PHI','NYK'],
    ['401900002',4000,'NYK','PHI'],['401900003',2000,'DET','BOS'],['401900003',1000,'BOS','DET']
  ].flatMap(([id,base,off,def])=>['G','G','F','F','C'].map((g,i)=>[id,base+i+1,g,off,def].join(' '))));
  // Groups follow the players map, and missing games are skipped.
  log.players[1001][1]='F';
  delete log.games['401900002'];
  const moved=starterRows(history,log);
  assert.equal(moved.length,20);
  assert.deepEqual(moved.filter(r=>r.player===1001).map(r=>[r.g,r.off,r.def]),[['F','BOS','DET'],['F','BOS','DET']]);
});

test('serializeLog writes one player and one game per line, in numeric order, and round-trips',()=>{
  const {log}=fixture();
  const text=serializeLog(log);
  assert.ok(text.endsWith('}}\n') && !text.includes('\r'));
  assert.deepEqual(JSON.parse(text),log);
  assert.equal(serializeLog(JSON.parse(text)),text);
  assert.equal(serializeLog(structuredClone(log)),text);
  const lines=text.split('\n');
  const players=Object.keys(log.players).length, games=Object.keys(log.games).length;
  assert.equal(lines.length,players+games+4);
  assert.equal(lines[0],'{"season":2027,"through":"2026-10-21","source":"'+summarySource+'","players":{');
  assert.equal(lines[players+1],'},"games":{');
  assert.deepEqual(lines.slice(-2),['}}','']);
  assert.equal(lines[1],'"1001":["Player 1001","G"],');
  const gameLines=lines.slice(players+2,-2);
  assert.deepEqual(gameLines.map(l=>l.slice(0,12)),['"401900001":','"401900002":','"401900003":']);
  for(const line of gameLines)assert.deepEqual(Object.keys(Object.values(JSON.parse('{'+line.replace(/,$/,'')+'}'))[0]),['a','h','dnp']);
  // Key order never depends on insertion order, even beyond array-index ids.
  const entry=['Late Signing','F'], a=emptyLog('2026-10-21'), b=emptyLog('2026-10-21');
  for(const id of ['4294967296','5','4294967295'])a.players[id]=entry;
  for(const id of ['4294967295','4294967296','5'])b.players[id]=entry;
  assert.equal(serializeLog(a),serializeLog(b));
  assert.deepEqual(serializeLog(a).split('\n').slice(1,4).map(l=>l.split(':')[0]),['"5"','"4294967295"','"4294967296"']);
  const empty=serializeLog(emptyLog('2026-10-21'));
  assert.equal(empty,'{"season":2027,"through":"2026-10-21","source":"'+summarySource+'","players":{},"games":{}}\n');
  assert.deepEqual(JSON.parse(empty),emptyLog('2026-10-21'));
  for(const change of [
    l=>{l.through=undefined},l=>{l.through='2026-1-21'},l=>{l.season=2026},l=>{l.extra=1},
    l=>{l.games['401900001'].a[0][1]=1.5},l=>{l.games['401900001'].dnp[0].push(0)},l=>{l.games['401900002'].x=[]},
    l=>{l.games['401900003']=null},l=>{l.players[1001]=['Player 1001']}
  ]){
    const copy=structuredClone(log);
    change(copy);
    assert.throws(()=>serializeLog(copy));
  }
});
test('reads a missing log as null and writes atomically, never replacing a good file with a bad log',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'scoutboard-player-log-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'player-log.json');
  const {history,log}=fixture();
  assert.equal(await readPlayerLog(file),null);
  await writePlayerLog(file,log);
  assert.equal(await readFile(file,'utf8'),serializeLog(log));
  assert.deepEqual(validatePlayerLog(await readPlayerLog(file),history),log);
  assert.deepEqual(await readdir(dir),['player-log.json']);
  const before=await readFile(file,'utf8');
  await assert.rejects(writePlayerLog(file,{...log,season:2026}),/season/);
  await assert.rejects(writePlayerLog(file,emptyLog()),/cutoff/);
  assert.equal(await readFile(file,'utf8'),before);
  assert.deepEqual(await readdir(dir),['player-log.json']);
  const url=pathToFileURL(join(dir,'from-url.json'));
  await writePlayerLog(url,emptyLog('2026-10-21'));
  assert.deepEqual(await readPlayerLog(url),emptyLog('2026-10-21'));
  await writeFile(file,'{"season":2027,');
  await assert.rejects(readPlayerLog(file),/Player log is not valid JSON/);
  await mkdir(join(dir,'folder.json'));
  await assert.rejects(readPlayerLog(join(dir,'folder.json')),{code:'EISDIR'});
});

// Thirty teams, fifteen games a day from Nov 1. Every guard line differs by team and day.
const codes=Array.from({length:30},(_,i)=>'T'+String(i).padStart(2,'0'));
function everyTeam(days=12){
  const history={through:'2026-11-'+String(days).padStart(2,'0'),games:[]}, log=emptyLog(history.through);
  for(let d=0;d<days;d++)for(let i=0;i<15;i++){
    const [x,y]=[i,15+(i+d)%15], id=String(401910000+100*d+i), A=side(100*(x+1),d), H=side(100*(y+1),x);
    history.games.push({id,date:'2026-11-'+String(d+1).padStart(2,'0'),away:codes[x],home:codes[y],a:A.team,h:H.team});
    Object.assign(log.players,A.players,H.players);
    log.games[id]={a:A.rows,h:H.rows,dnp:[]};
  }
  return {history,log};
}
// The table again, straight from the rows of the games given.
function added(log,games){
  const empty=()=>Object.fromEntries(Object.keys(fpWeights).map(k=>[k,0]));
  const data=Object.fromEntries(codes.map(t=>[t,{n:0,G:empty(),F:empty(),C:empty()}]));
  for(const {id,away,home} of games)for(const [rows,def] of [[log.games[id].a,home],[log.games[id].h,away]]){
    data[def].n++;
    for(const row of rows)for(const k of Object.keys(fpWeights))data[def][log.players[row[0]][1]][k]+=row[columns.indexOf(k)+1];
  }
  return data;
}
test('the position table adds up every verified game by the group of each opposing player',()=>{
  const {history,log}=everyTeam(), table=positionTable(log,history);
  assert.deepEqual(table,{through:'2026-11-12',data:added(log,history.games)});
  assert.deepEqual(Object.keys(table.data),codes);
  assert.ok(codes.every(t=>table.data[t].n===12));
  // By hand: nine players a game, four guards with 23+16+9+3 points. The visitors' first guard adds the day's bonus.
  assert.equal(table.data.T15.G.pts,12*51+66);
  assert.deepEqual([table.data.T15.F.pts,table.data.T15.C.reb],[12*36,12*16]);
  // The same totals as the rows behind the ratings.
  for(const g of ['G','F','C'])for(const k of Object.keys(fpWeights))
    assert.equal(table.data.T03[g][k],groupRows(history,log).filter(r=>r.def==='T03'&&r.g===g).reduce((n,r)=>n+r[k],0));
});
test('a game that fails a check is left out, and nothing else is',()=>{
  for(const change of [
    (l,id)=>{delete l.games[id]},(l,id)=>{l.games[id].a[0][2]+=1},(l,id)=>{l.games[id].h[2][1]+=40},
    (l,id)=>{l.games[id].dnp.push([l.games[id].a[0][0],0,0])},(l,id)=>{l.games[id]=null}
  ]){
    const {history,log}=everyTeam(), id=history.games[20].id, copy=structuredClone(log);
    change(copy,id);
    const {through,data}=positionTable(copy,history), {away,home}=history.games[20];
    assert.deepEqual({through,data},{through:'2026-11-12',data:added(log,history.games.filter(g=>g.id!==id))});
    assert.deepEqual(codes.filter(t=>data[t].n!==12).sort(),[away,home].sort());
  }
  // Games and players that history does not know, and the log's own cutoff, change nothing.
  const {history,log}=everyTeam(), table=positionTable(log,history);
  assert.deepEqual(positionTable({...log,through:'2026-11-03',games:{...log.games,'401999999':log.games['401910000']},
    players:{...log.players,9999:['Nobody Used','']}},history),table);
});
test('the cutoff is the last day with a verified game by which 98% are in',()=>{
  const {history,log}=everyTeam(), at=day=>history.games.filter(g=>g.date.endsWith('-'+day)).map(g=>g.id);
  const table=(...ids)=>positionTable(without(log,...ids),history), kept=(day,...ids)=>added(log,history.games.filter(g=>g.date<=day&&!ids.includes(g.id)));
  // 180 games need 177. The first 150 need 147, and the first 165 need 162.
  const late=at('12');
  assert.deepEqual(table(...late.slice(0,3)),{through:'2026-11-12',data:kept('2026-11-12',...late.slice(0,3))});
  assert.deepEqual(table(...late.slice(0,4)),{through:'2026-11-11',data:kept('2026-11-11')});
  assert.deepEqual(table(...late),{through:'2026-11-11',data:kept('2026-11-11')});
  assert.deepEqual(table(...late,...at('11')),{through:'2026-11-10',data:kept('2026-11-10')});
  // Four holes on Nov 2 leave 26 of 30, and by the end 176 of 180: only Nov 1 is ever covered well enough.
  assert.throws(()=>table(...at('02').slice(0,4)),{message:'Player log has fewer than ten verified games for a team'});
  // One hole on Nov 5 still leaves 74 of 75, so the table runs to the end without that game.
  assert.deepEqual(table(at('05')[2]),{through:'2026-11-12',data:kept('2026-11-12',at('05')[2])});
  // A quiet last day: the only game played is missing, though 98% of the season is in.
  const longer={...history,games:[...history.games,{...history.games[0],id:'401920000',date:'2026-11-13'}]};
  assert.deepEqual(positionTable(log,longer),{through:'2026-11-12',data:kept('2026-11-12')});
  // Days without games move history's cutoff and the log's. The table keeps the date of its last game.
  const later='2026-11-14';
  assert.deepEqual(positionTable({...log,through:later},{...history,through:later}),{through:'2026-11-12',data:kept('2026-11-12')});
});
test('the position table needs a sound log, all thirty teams and ten games each',()=>{
  const {history,log}=everyTeam(), short={message:'Player log has fewer than ten verified games for a team'};
  assert.throws(()=>positionTable(null,history),/exactly season/);
  assert.throws(()=>positionTable({...log,source:'https://example.org'},history),{message:'Unrecognized player log source'});
  assert.throws(()=>positionTable({...log,players:{...log.players,101:['Player 101','PG']}},history),/Invalid name or position/);
  assert.throws(()=>positionTable(emptyLog(history.through),history),short);
  assert.throws(()=>positionTable(log,{games:[]}),short);
  const first=days=>({...history,games:history.games.slice(0,15*days)});
  assert.throws(()=>positionTable(log,first(9)),short);
  assert.equal(positionTable(log,first(10)).data.T29.n,10);
  // One team short of ten games hides the table for everyone. So does a league of 28.
  assert.throws(()=>positionTable(without(log,'401910900'),first(10)),short);
  assert.throws(()=>positionTable(log,{...history,games:history.games.filter(g=>g.away!=='T00'&&g.home!=='T00')}),short);
});

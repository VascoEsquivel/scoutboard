import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {addFinals, dataFailure, dnpCode, fromSummary, loadBox, playerLines, reconcile, summarySource, teamKeys, teamRates}
  from './final-box.mjs';
import {emptyLog, groupRows, mergeLines, validatePlayerLog} from './player-log.mjs';
import {refreshHistory,validateHistory} from './refresh-history.mjs';
import {scheduleSource} from './refresh-schedule.mjs';
import {assembleData} from './build.mjs';

function example(){
  const line={pm:10,pa:32,pts:100,reb:40,ast:20};
  const game={id:'710',date:'2026-10-20',away:'GSW',home:'WAS',a:line,h:{...line,pts:105}};
  const comp={status:{type:{name:'STATUS_FINAL',completed:true}},date:'2026-10-21T00:30Z',competitors:[]};
  const header={id:game.id,season:{type:2,year:2027},competitions:[comp]};
  const boxscore={players:[],teams:[]};
  for(const [team,homeAway,points] of [[{abbreviation:'WSH'},'home',105],[{abbreviation:'GS'},'away',100]]){
    comp.competitors.push({team,homeAway,score:String(points)});
    const totals={
      'freeThrowsMade-freeThrowsAttempted':(points-90)+'-20',
      'threePointFieldGoalsMade-threePointFieldGoalsAttempted':'10-32',
      'fieldGoalsMade-fieldGoalsAttempted':'40-89',
      offensiveRebounds:points-90,defensiveRebounds:130-points,totalRebounds:40,
      assists:20,blocks:5,steals:10,turnovers:12
    };
    const statistics=Object.entries(totals).map(([name,v])=>({name,displayValue:String(v)}));
    boxscore.teams.push({team,statistics});
    const athletes=Array.from({length:5},(_,i)=>({
      didNotPlay:false,athlete:{id:String(points+i)},stats:['8','4','2','1','2-6',String(points/5)]
    }));
    athletes.push({didNotPlay:true});
    boxscore.players.push({team,statistics:[{labels:['REB','AST','STL','BLK','3PT','PTS'],athletes}]});
  }
  return {game,body:{header,boxscore}};
}

test('final totals follow the actual team and side, discard player appearances and reuse validated games',async()=>{
  const {game,body}=example();
  const [result]=await addFinals([game],async g=>{assert.equal(g.id,game.id);return body});
  assert.deepEqual(result.a,{...game.a,or:10,dr:30,stl:10,blk:5,tov:12,fga:89,fta:20});
  assert.deepEqual(result.h,{...game.h,or:15,dr:25,stl:10,blk:5,tov:12,fga:89,fta:20});
  assert.ok(!('players' in result) && !('or' in game.a));
  assert.deepEqual(await addFinals([result],()=>assert.fail('Requested a saved box twice')),[result]);
});
test('rejects mismatched game, side, date, status, missing data and inconsistent team or player totals',()=>{
  for(const change of [
    b=>{b.header.id='999'},
    b=>{b.header.competitions[0].competitors[0].homeAway='away'},
    b=>{b.header.competitions[0].date='2026-10-22T00:30Z'},
    b=>{b.header.competitions[0].status.type.completed=false},
    b=>{b.boxscore.teams[0].statistics[1].displayValue='10-33'},
    b=>{b.boxscore.teams[0].statistics[3].displayValue='0'},
    b=>{b.boxscore.teams[0].statistics.pop()},
    b=>{b.boxscore.players[1].statistics[0].athletes[1].stats[1]='9'},
    b=>{b.boxscore.players[1].statistics[0].athletes[1].athlete.id='105'}
  ]){
    const {game,body}=example();
    change(body);
    assert.throws(()=>fromSummary(game,body));
  }
});
test('older team scores migrate atomically and a partial file fails validation',async t=>{
  const {game,body}=example();
  const dir=await mkdtemp(join(tmpdir(),'scoutboard-finals-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const output=join(dir,'history.json');
  const before=JSON.stringify({through:game.date,source:scheduleSource,games:[game]});
  await writeFile(output,before);
  const run=loadSummary=>refreshHistory({output,now:()=>new Date('2026-10-21T14:00Z'),loadSummary});
  await assert.rejects(run(()=>{throw Error('Disconnected')}),/Unverified final box 710/);
  assert.equal(await readFile(output,'utf8'),before);
  assert.deepEqual(await readdir(dir),['history.json']);
  const ok=await run(async()=>body);
  assert.equal(ok.games[0].h.or,15);
  assert.deepEqual(await run(()=>assert.fail('duplicate summary download')),ok);
  delete ok.games[0].a.blk;
  assert.throws(()=>validateHistory(ok,['GSW','WAS']),/incomplete/);
});
test('dashboard windows use each side’s own completed games and preserve separate tracking and play-type dates',()=>{
  // Never the repository's player-log.json: the report card is not under test here.
  const data=assembleData({playerLog:join(tmpdir(),'no-such-scoutboard-player-log.json')}), fixture=assembleData({fixture:true});
  assert.equal(data.trackingDate,fixture.boxDate);
  assert.equal(data.playDate,fixture.boxDate);
  assert.equal(data.offDate,data.history.through);
  assert.equal(data.boxDate,data.history.through);
  assert.ok(data.history.through<data.date);
  assert.throws(()=>teamRates(data.history.games.slice(0,9),Object.keys(data.teams)),/ten completed games/);
  for(const t of Object.keys(data.teams)){
    const rows=data.history.games.filter(g=>g.home===t||g.away===t);
    assert.equal(rows.length,data.box[t].gp);
    for(const k of ['ng','bvol','bfreq','bpp','rvol','rfreq','rpp'])assert.equal(data.box[t][k],fixture.box[t][k]);
    for(const [w,n] of [0,10,5].entries()){
      const samples=rows.slice(-n);
      const defense=data.box[t].windows[w];
      const attack=[data.off,data.off10,data.off5][w][t];
      for(const k of ['n','oa','om','op','wa','wm','wp'])assert.equal(defense[k],fixture.box[t].windows[w][k]);
      for(const side of [attack,defense]){
        const totals=samples.map(g=>(g.home===t)===(side===attack)?g.h:g.a);
        const sum=k=>totals.reduce((s,item)=>s+item[k],0);
        for(const k of ['pm','pa','reb','or','dr','ast','pts','stl','blk'])assert.equal(side[k],sum(k)/totals.length);
        assert.equal(side.pct,100*sum('pm')/sum('pa'));
      }
    }
  }
});

// A complete ESPN summary with the real column labels. Played rows also carry
// ESPN's default reason text, as in the live feed. Specs per player:
// [pos, starter, min, fgm, fga, pm, pa, ftm, fta, reb, ast, tov, stl, blk]
const labels=['MIN','PTS','FG','3PT','FT','REB','AST','TO','STL','BLK','OREB','DREB','PF','+/-'];
const roster=[
  ['G',true,36,8,17,3,8,4,5,4,7,3,2,0],['G',true,34,6,14,2,6,2,2,3,4,2,1,0],['F',true,33,7,15,1,4,3,4,8,3,2,1,1],
  ['F',true,32,5,11,2,5,1,2,6,2,1,0,1],['C',true,30,6,9,0,0,2,4,11,2,2,1,2],['G',false,25,3,8,1,4,2,2,2,3,1,1,0],
  ['F',false,20,2,6,1,3,0,0,4,1,1,0,0],['C',false,18,2,4,0,0,1,2,5,0,0,0,1],['G',false,12,1,3,1,2,0,0,1,1,0,1,0]
];
const absent={GS:[[3010,'Reserve Forward',"COACH'S DECISION",'F'],[3011,'Hurt Guard','LEFT ANKLE SPRAIN']],
  WSH:[[4010,'Absent Wing','NOT WITH TEAM','G'],[4011,'Quiet Center',undefined,'C']]};
function boxGame(id='401910999'){
  const game={id,date:'2026-12-20',away:'GSW',home:'WAS'};
  const comp={status:{type:{name:'STATUS_FINAL',completed:true}},date:'2026-12-21T00:30Z',competitors:[]};
  const body={header:{id,season:{type:2,year:2027},competitions:[comp]},boxscore:{teams:[],players:[]}};
  for(const [abbreviation,homeAway,field,base,extra] of [['GS','away','a',3000,0],['WSH','home','h',4000,1]]){
    const team={abbreviation};
    // The home leader makes one more free throw, so the score differs.
    const specs=roster.map((s,i)=>i?s:[...s.slice(0,7),s[7]+extra,s[8]+extra,...s.slice(9)]);
    const names=['Ana Šarić',"De'Ron O'Neal",'  Padded Name  '];
    const athletes=specs.map(([pos,starter,min,fgm,fga,pm,pa,ftm,fta,reb,ast,tov,stl,blk],i)=>({
      active:true,starter,didNotPlay:false,reason:"COACH'S DECISION",ejected:false,
      athlete:{id:String(base+i+1),displayName:names[i]??'Player '+(base+i+1),position:{abbreviation:pos}},
      stats:[min,2*fgm+pm+ftm,fgm+'-'+fga,pm+'-'+pa,ftm+'-'+fta,reb,ast,tov,stl,blk,reb>>2,reb-(reb>>2),2,'+3'].map(String)
    }));
    for(const [pid,displayName,reason,pos] of absent[abbreviation])athletes.push({
      active:false,starter:false,didNotPlay:true,ejected:false,stats:[],...(reason?{reason}:{}),
      athlete:{id:String(pid),displayName,...(pos?{position:{abbreviation:pos}}:{})}
    });
    const sum=i=>specs.reduce((n,s)=>n+s[i],0);
    const [fgm,fga,pm,pa,ftm,fta,reb,ast,tov,stl,blk]=[3,4,5,6,7,8,9,10,11,12,13].map(sum);
    const pts=2*fgm+pm+ftm, or=specs.reduce((n,s)=>n+(s[9]>>2),0);
    game[field]={pm,pa,pts,ast,reb};
    comp.competitors.push({team,homeAway,score:String(pts)});
    // ESPN's team turnovers include one team turnover the players do not own.
    const totals={'fieldGoalsMade-fieldGoalsAttempted':fgm+'-'+fga,'freeThrowsMade-freeThrowsAttempted':ftm+'-'+fta,
      'threePointFieldGoalsMade-threePointFieldGoalsAttempted':pm+'-'+pa,offensiveRebounds:or,defensiveRebounds:reb-or,
      totalRebounds:reb,assists:ast,blocks:blk,steals:stl,turnovers:tov+1};
    body.boxscore.teams.push({team,statistics:Object.entries(totals).map(([name,v])=>({name,displayValue:String(v)}))});
    body.boxscore.players.push({team,statistics:[{labels:[...labels],athletes}]});
  }
  return {game,body};
}
const away=b=>b.boxscore.players[0].statistics[0].athletes;
const home=b=>b.boxscore.players[1].statistics[0].athletes;

test('DNP reasons become a status code and the text is dropped',()=>{
  for(const [reason,code] of [
    ["COACH'S DECISION",0],['Coach’s Decision',0],['COACH DECISION',0],
    ['LEFT ANKLE SPRAIN',1],['LOW BACK SORENESS',1],['ILLNESS',1],['REST',1],['RIGHT CALF',1],['BACK SPASMS',1],
    ['LEFT KNEE INJURY MANAGEMENT',1],['NOT WITH TEAM',2],['PERSONAL REASONS',2],['SUSPENDED',2],['G LEAGUE - TWO-WAY',2],
    ['G-League assignment',2],['ASSIGNED',2],['TRADE PENDING',2],['INACTIVE',2],['NOT ACTIVE',2],
    ['',2],['   ',2],[undefined,2],[null,2],[7,2]
  ])assert.equal(dnpCode(reason),code,String(reason));
});
test('player lines keep ESPN order, integer ids, starters and DNP codes but no free text',()=>{
  const {game,body}=boxGame();
  const final=fromSummary(game,body);
  assert.deepEqual([final.a.pts,final.h.pts,final.a.tov,final.a.fga,final.a.fta,final.h.fta],[106,107,13,87,21,22]);
  const lines=playerLines(game,body,final);
  assert.deepEqual(Object.keys(lines),['players','a','h','dnp']);
  assert.deepEqual(lines.a[0],[3001,36,23,4,7,3,8,2,0,3,17,5,1,1,8,2]);
  assert.deepEqual(lines.h[0],[4001,36,24,4,7,3,8,2,0,3,17,6,1,1,8,2]);
  assert.deepEqual(lines.a.at(-1),[3009,12,3,1,1,1,2,1,0,0,3,0,0,0,1,2]);
  assert.deepEqual(lines.h.map(r=>r[0]),[4001,4002,4003,4004,4005,4006,4007,4008,4009]);
  assert.deepEqual(lines.a.map(r=>r[12]),[1,1,1,1,1,0,0,0,0]);
  assert.ok([...lines.a,...lines.h].every(r=>r.length===16 && r.every(Number.isSafeInteger)));
  assert.deepEqual(lines.dnp,[[3010,0,0],[3011,0,1],[4010,1,2],[4011,1,2]]);
  assert.deepEqual(lines.players[3001],['Ana Šarić','G']);
  assert.deepEqual(lines.players[4002],["De'Ron O'Neal",'G']);
  assert.deepEqual(lines.players[3003],['Padded Name','F']);
  assert.deepEqual(lines.players[3010],['Reserve Forward','F']);
  assert.deepEqual(lines.players[3011],['Hurt Guard','']);
  assert.equal(Object.keys(lines.players).length,22);
  for(const f of ['a','h'])for(const [k,i] of [['min',1],['pts',2],['pa',6],['fga',10],['fta',11]]){
    assert.equal(lines[f].reduce((n,r)=>n+r[i],0),k==='min'?240:final[f][k]);
  }
  assert.doesNotMatch(JSON.stringify(lines),/DECISION|ANKLE|NOT WITH/);
});
test('invalid player details throw in playerLines and reach the sink without changing addFinals',async()=>{
  const stat=(b,side,name,value)=>{b.boxscore.teams[side].statistics.find(s=>s.name===name).displayValue=value};
  for(const [change,pattern] of [
    [b=>{away(b)[0].athlete.position.abbreviation='PG'},/^GSW player row 1: Unknown position for player 3001$/],
    [b=>{delete home(b)[1].athlete.position},/^WAS player row 2: Unknown position for player 4002$/],
    [b=>{away(b)[0].stats[3]='3-9'},/^GSW player totals disagree on pa$/],
    [b=>{home(b)[2].stats[2]='7-16'},/^WAS player totals disagree on fga$/],
    [b=>{away(b)[4].stats[4]='2-5'},/^GSW player totals disagree on fta$/],
    [b=>stat(b,0,'turnovers','11'),/^GSW player turnovers exceed the team total$/],
    [b=>{away(b)[0].stats[0]='46'},/^GSW minutes add up to 250, not a full game$/],
    [b=>{away(b)[0].stats[4]='3-5'},/^GSW player row 1: Points do not match the makes for player 3001$/],
    [b=>{away(b)[9].didNotPlay='true'},/^GSW player row 10: didNotPlay is not a boolean$/],
    [b=>{delete home(b)[10].didNotPlay},/^WAS player row 11: didNotPlay is not a boolean$/],
    [b=>{home(b)[0].starter='yes'},/Invalid starter flag for player 4001/],
    [b=>{home(b)[1].athlete.displayName='<b>Bold</b>'},/Invalid name for player 4002/],
    [b=>{away(b)[10].athlete.displayName=' \t '},/Invalid name for player 3011/],
    [b=>{home(b)[10].athlete.id='3001'},/Duplicate player 3001/],
    [b=>{away(b)[10].athlete.id='3-3'},/^GSW player row 11: Invalid player id$/],
    [b=>{b.boxscore.players[0].statistics[0].labels[7]='TOV'},/Missing or duplicated TO column/]
  ]){
    const {game,body}=boxGame();
    change(body);
    const final=fromSummary(game,body);
    assert.throws(()=>playerLines(game,body,final),{message:pattern});
    const calls=[];
    const result=await addFinals([game],async()=>body,(...args)=>calls.push(args));
    assert.deepEqual(result,await addFinals([game],async()=>body));
    assert.deepEqual(result,[final]);
    assert.equal(calls.length,1);
    const [id,lines,error]=calls[0];
    assert.equal(id,game.id);
    assert.equal(lines,null);
    assert.ok(error instanceof Error);
    assert.match(error.message,pattern);
  }
});
test('the sink sees each downloaded game once, and a failing sink never changes addFinals',async t=>{
  const warn=t.mock.method(console,'warn',()=>{});
  const {game,body}=boxGame();
  const [saved]=await addFinals([game],async()=>body);
  const other=boxGame('401910998');
  const calls=[];
  const result=await addFinals([saved,other.game],async g=>{assert.equal(g.id,other.game.id);return other.body},
    (...args)=>calls.push(args));
  assert.deepEqual(result,[saved,fromSummary(other.game,other.body)]);
  assert.deepEqual(calls.map(c=>[c.length,c[0]]),[[2,'401910998']]);
  assert.deepEqual(calls[0][1],playerLines(other.game,other.body,result[1]));
  for(const sink of [()=>{throw new Error('sink broke')},async()=>{throw new Error('async sink broke')},'not a function',null]){
    assert.deepEqual(await addFinals([game],async()=>body,sink),[saved]);
  }
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(warn.mock.calls.map(c=>c.arguments[0]),[
    '::warning::Player lines for game 401910999 were not recorded. sink broke',
    '::warning::Player lines for game 401910999 were not recorded. async sink broke'
  ]);
  const failed=boxGame();
  failed.body.header.id='1';
  await assert.rejects(addFinals([failed.game],async()=>failed.body,(...args)=>calls.push(args)),/Unverified final box 401910999/);
  assert.equal(calls.length,1);
});
test('the original fixture still verifies with a sink, which receives an error instead of lines',async()=>{
  const {game,body}=example();
  const calls=[];
  const result=await addFinals([game],async()=>body,(...args)=>calls.push(args));
  assert.deepEqual(result,await addFinals([game],async()=>body));
  assert.equal(calls.length,1);
  assert.equal(calls[0][1],null);
  assert.match(calls[0][2].message,/Missing or duplicated MIN column/);
});
test('sink lines merge into a player log that validates strictly against the verified history',async()=>{
  const {game,body}=boxGame();
  let lines;
  const [final]=await addFinals([game],async()=>body,(id,value)=>{lines=value});
  const history={through:game.date,source:scheduleSource,games:[final]};
  const log=validatePlayerLog(mergeLines(emptyLog(game.date),game.id,lines),history);
  assert.deepEqual(groupRows(history,log).filter(r=>r.g==='TEAM').map(r=>[r.off,r.def,r.home,r.min,r.pts,r.tov]),
    [['GSW','WAS',0,240,106,12],['WAS','GSW',1,240,107,12]]);
});

// ESPN marks a few players as having played with "--" or empty minutes and nothing else,
// as in three real games. Label order: MIN PTS FG 3PT FT REB AST TO STL BLK OREB DREB PF +/-.
const idle=(id,stats,pos='F')=>({active:false,starter:false,didNotPlay:false,reason:"COACH'S DECISION",ejected:false,
  athlete:{id:String(id),displayName:'Idle Player',position:{abbreviation:pos}},stats});
const quiet=['--','0','0-0','0-0','0-0','0','0','0','0','0','0','0','0','0'];

test('a row listed as played with no minutes and nothing else is a DNP with code 2',async()=>{
  for(const stats of [quiet,['',...quiet.slice(1)],Array(14).fill('--'),
    ['','--','0-0','--','0-0','0','--','0','--','0','0','--','0','0']]){
    const {game,body}=boxGame(), plain=fromSummary(game,boxGame().body);
    away(body).splice(9,0,idle(3012,[...stats]));
    home(body).push(idle(4012,[...stats],'PG'));
    const final=fromSummary(game,body);
    assert.deepEqual(final,plain,JSON.stringify(stats));
    const lines=playerLines(game,body,final);
    assert.deepEqual([lines.a.length,lines.h.length],[9,9]);
    // The reason ESPN gives is ignored: these rows always get code 2.
    assert.deepEqual(lines.dnp,[[3012,0,2],[3010,0,0],[3011,0,1],[4010,1,2],[4011,1,2],[4012,1,2]]);
    assert.deepEqual([lines.players[3012],lines.players[4012]],[['Idle Player','F'],['Idle Player','']]);
    const calls=[];
    assert.deepEqual(await addFinals([game],async()=>body,(...args)=>calls.push(args)),[plain]);
    assert.deepEqual(calls,[[game.id,lines]]);
  }
});
test('a row with no minutes but any other non-zero stat still throws',async()=>{
  const message=/^GSW player row 10: Stats without minutes for player 3012$/;
  // Shots, turnovers, the rebound split, fouls and plus-minus leave the verified team box intact.
  for(const [column,value] of [[2,'1-1'],[2,'0-1'],[4,'0-2'],[7,'1'],[10,'1'],[11,'1'],[12,'2'],[13,'+1'],[13,'-1']]){
    for(const minutes of ['--','']){
      const {game,body}=boxGame(), stats=[minutes,...quiet.slice(1)];
      stats[column]=value;
      away(body).splice(9,0,idle(3012,stats));
      const final=fromSummary(game,body);
      assert.throws(()=>playerLines(game,body,final),{message},String([column,value,minutes]));
      const calls=[];
      assert.deepEqual(await addFinals([game],async()=>body,(...args)=>calls.push(args)),[final]);
      assert.match(calls[0][2].message,message);
    }
  }
  // Points, threes and the counted stats break the verified team totals as well.
  for(const [column,value] of [[1,'2'],[3,'1-1'],[5,'1'],[6,'1'],[8,'1'],[9,'1']]){
    const {game,body}=boxGame(), final=fromSummary(game,body), stats=[...quiet];
    stats[column]=value;
    away(body).splice(9,0,idle(3012,stats));
    assert.throws(()=>fromSummary(game,body),{message:/^Player totals disagree on /});
    assert.throws(()=>playerLines(game,body,final),{message});
  }
  // Minutes that are neither a count nor "--" or empty never pass.
  for(const minutes of [' ','0:00',undefined]){
    const {game,body}=boxGame(), final=fromSummary(game,body), stats=[...quiet];
    stats[0]=minutes;
    away(body).splice(9,0,idle(3012,stats));
    assert.throws(()=>playerLines(game,body,final),{message:'GSW player row 10: Missing count'});
  }
});

// Saved games as history keeps them, and ESPN summaries changed after the save.
const shot=(b,side,name,made,tried)=>{
  const s=b.boxscore.teams[side].statistics.find(x=>x.name===name), [m,a]=s.displayValue.split('-').map(Number);
  s.displayValue=(m+made)+'-'+(a+tried);
};
const bump=(b,side,name,delta)=>{
  const s=b.boxscore.teams[side].statistics.find(x=>x.name===name);
  s.displayValue=String(+s.displayValue+delta);
};
const set=(row,column,value)=>{row.stats[column]=String(value)};
function saved(){
  const {game,body}=boxGame();
  return {g:fromSummary(game,body),body};
}
test('reconcile keeps a saved game that ESPN still matches, and leaves its inputs alone',()=>{
  const {g,body}=saved(), before=structuredClone([g,body]);
  const result=reconcile(g,body);
  assert.deepEqual(Object.keys(result),['game','lines','changed','kind']);
  assert.equal(result.game,g);
  assert.deepEqual([result.changed,result.kind],[[],'saved']);
  assert.deepEqual(result.lines,playerLines(g,body,fromSummary(g,body)));
  assert.deepEqual([g,body],before);
  // The no-minute rows of three real games are ordinary DNPs here too.
  away(body).splice(9,0,idle(3012,[...quiet]));
  assert.deepEqual(reconcile(g,body).lines.dnp[0],[3012,0,2]);
});
test('reconcile follows a self-consistent ESPN correction: new team lines, lines verified against them',()=>{
  const {g,body}=saved(), before=structuredClone(g);
  // A rebound and a missed shot added to two GSW players, a block removed from a Wizard
  // and one more Washington team turnover, each in ESPN's team box too.
  set(away(body)[0],5,5);set(away(body)[0],11,4);bump(body,0,'totalRebounds',1);bump(body,0,'defensiveRebounds',1);
  set(away(body)[1],2,'6-15');shot(body,0,'fieldGoalsMade-fieldGoalsAttempted',0,1);
  set(home(body)[2],9,0);bump(body,1,'blocks',-1);
  bump(body,1,'turnovers',1);
  const {game,lines,changed,kind}=reconcile(g,body);
  assert.equal(kind,'corrected');
  assert.deepEqual(changed,['GSW reb 44 to 45','GSW dr 36 to 37','GSW fga 87 to 88','WAS blk 5 to 4','WAS tov 13 to 14']);
  assert.deepEqual(game,{...g,a:{...g.a,reb:45,dr:37,fga:88},h:{...g.h,blk:4,tov:14}});
  assert.deepEqual([Object.keys(game),Object.keys(game.a),Object.keys(game.h)],[Object.keys(g),teamKeys,teamKeys]);
  assert.deepEqual(g,before);
  assert.deepEqual(lines.a[0].slice(0,4),[3001,36,23,5]);
  assert.equal(lines.a[1][10],15);
  const history={through:g.date,source:scheduleSource,games:[game]};
  assert.ok(validatePlayerLog(mergeLines(emptyLog(g.date),g.id,lines),history));
  // A corrected score: two more points from one more made shot.
  const other=saved();
  set(away(other.body)[1],2,'7-14');set(away(other.body)[1],1,18);
  shot(other.body,0,'fieldGoalsMade-fieldGoalsAttempted',1,0);
  other.body.header.competitions[0].competitors.find(c=>c.homeAway==='away').score='108';
  const scored=reconcile(other.g,other.body);
  assert.deepEqual([scored.kind,scored.changed,scored.game.a.pts,scored.game.h],['corrected',['GSW pts 106 to 108'],108,other.g.h]);
});
test('reconcile keeps history when ESPN’s team box disagrees with its own players, whose lines still match it',()=>{
  // As in two real games: ESPN's team box gained a rebound and a shot its players never had.
  const {g,body}=saved();
  bump(body,0,'totalRebounds',1);bump(body,0,'offensiveRebounds',1);shot(body,0,'fieldGoalsMade-fieldGoalsAttempted',0,1);
  assert.throws(()=>fromSummary(g,body),/Scoreboard mismatch GSW/);
  const result=reconcile(g,body);
  assert.equal(result.game,g);
  assert.deepEqual([result.changed,result.kind],[[],'players']);
  assert.deepEqual(result.lines,playerLines(g,boxGame().body,g));
  // Team turnovers below the players' own, or a team made shot nobody took.
  for(const change of [b=>bump(b,0,'turnovers',-3),b=>shot(b,1,'fieldGoalsMade-fieldGoalsAttempted',1,1)]){
    const other=saved();
    change(other.body);
    assert.deepEqual(reconcile(other.g,other.body).kind,'players');
  }
});
test('reconcile throws when ESPN’s summary matches neither its own team box nor the saved game',()=>{
  for(const [change,message] of [
    [b=>set(away(b)[0],5,5),/^Player totals disagree on reb/],
    [b=>set(home(b)[3],2,'5-12'),/^WAS player totals disagree on fga$/],
    [b=>set(away(b)[0],7,9),/^GSW player turnovers exceed the team total$/],
    [b=>{b.header.competitions[0].competitors[0].score='109'},/^Score mismatch$/],
    [b=>{b.header.id='401910998'},/^Game ID, season, date or final status mismatch$/],
    [b=>{b.header.competitions[0].status.type.completed=false},/^Game ID, season, date or final status mismatch$/],
    [b=>{away(b)[0].athlete.position.abbreviation='PG'},/^GSW player row 1: Unknown position for player 3001$/],
    [b=>{bump(b,0,'turnovers',2);set(away(b)[1],2,'6-15')},
      /^ESPN's box score no longer matches the saved team totals \(tov\)$/]
  ]){
    const {g,body}=saved();
    change(body);
    assert.throws(()=>reconcile(g,body),{message},String(message));
  }
  const {g,body}=saved();
  assert.throws(()=>reconcile({...g,a:{pm:g.a.pm,pa:g.a.pa,pts:g.a.pts,ast:g.a.ast,reb:g.a.reb}},body),/incomplete team box/);
  assert.throws(()=>reconcile(g,null));
});
test('an ESPN error reply keeps its status, and only a 4xx other than 408 or 429 is a data failure',async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push([url,options.redirect]);
    return calls.length===1?{ok:false,status:404}:{ok:true,status:200,json:async()=>({fine:true})};
  });
  await assert.rejects(loadBox({id:'401910999'}),e=>e.message==='ESPN box response 404' && e.status===404 && dataFailure(e));
  assert.deepEqual(await loadBox({id:'401910998'}),{fine:true});
  assert.deepEqual(calls,[[summarySource+'?event=401910999','error'],[summarySource+'?event=401910998','error']]);
  for(const [error,data] of [
    [{status:404},true],[{status:400},true],[{status:403},true],[{status:410},true],[{status:499},true],
    [{status:408},false],[{status:429},false],[{status:500},false],[{status:503},false],[{status:399},false],
    [{status:'404'},false],[new TypeError('fetch failed'),false],[new Error('ESPN box response 404'),false],[null,false]
  ])assert.equal(dataFailure(error),data,JSON.stringify(error));
});

import * as live from './grade-bundle.mjs';
function slateFixture(){
 const {body,game}=boxGame();
 const c=body.header.competitions[0];
 c.id=game.id;
 for(const entry of [c.competitors[0],body.boxscore.players[0],body.boxscore.teams[0]])entry.team.abbreviation='SA';
 const event={id:game.id,date:c.date,season:{type:2,year:2027,slug:'regular-season'},status:c.status,
   competitions:[{...structuredClone(c),timeValid:true,startDate:c.date}]};
 for(const [i,t] of event.competitions[0].competitors.entries()){
   const {pm,pa,pts,ast,reb}=i?game.h:game.a;
   const makes=body.boxscore.teams[i].statistics.find(r=>r.name.startsWith('fieldGoalsMade')).displayValue.split('-').map(Number);
   t.statistics=Object.entries({threePointFieldGoalsMade:pm,threePointFieldGoalsAttempted:pa,points:pts,assists:ast,rebounds:reb,
     fieldGoalsMade:makes[0],fieldGoalsAttempted:makes[1],freeThrowsMade:pts-2*makes[0]-pm}).map(([name,v])=>({name,displayValue:String(v)}));
 }
 const other=structuredClone(event),comp=other.competitions[0];
 other.id=comp.id='888';
 comp.competitors[0].team.abbreviation='BOS';
 comp.competitors[1].team.abbreviation='UTA';
 other.status=comp.status={type:{name:'STATUS_IN_PROGRESS',completed:false}};
 const p={date:game.date,at:'2026-12-20T20:00Z',cut:'2026-12-19',tip:'19:30',a:'SAS',b:'WAS',team:'SAS',
   stat:'REB',line:4,id:3001,name:'Ana Šarić',result:'Ungraded'};
 const rows=[p,{...p,a:'BOS',b:'UTA',team:'BOS'}],calls=[];
 const tracker=live.tracker(async url=>{
   calls.push(url);
   if(url.includes('scoreboard'))return {events:[event,other]};
   assert.ok(url.endsWith(game.id));
   return body;
 });
 return {tracker,rows,calls,body,event,p};
}
const after=Date.parse('2026-12-21T03:00Z');
test('Spurs final grades independently, other game stays pending and pre-tip records stay frozen',async()=>{
 const {tracker,rows,calls}=slateFixture(),original=structuredClone(rows);
 await tracker.tick(rows,after-3*3600000);
 assert.equal(calls.length,0);
 await Promise.all([tracker.tick(rows,after),tracker.tick(rows,after)]);
 assert.equal(calls.length,2);
 assert.equal(tracker.view(rows)[0].result,'Push');
 assert.equal(tracker.view(rows)[1].result,'Ungraded');
 await tracker.tick(rows,after+299999);
 assert.equal(calls.length,2);
 await tracker.tick(rows,after+300000);
 assert.equal(calls.length,3);
 assert.deepEqual(rows,original);
});
test('correction replaces one result, invalid updates never replace verified numbers and archives survive',async()=>{
 const {tracker,rows,body,calls}=slateFixture();
 await tracker.tick(rows,after);
 away(body)[0].stats[5]='5';
 await tracker.tick(rows,after+1800000);
 assert.equal(tracker.view(rows)[0].value,4);
 away(body)[1].stats[5]='2';
 await tracker.tick(rows,after+3600000);
 assert.equal(tracker.view(rows)[0].result,'Win');
 const n=calls.length;
 await tracker.tick(rows,after+5*86400000);
 assert.equal(calls.length,n);
 assert.equal(tracker.view(rows).length,2);
 assert.equal(tracker.view(rows)[0].value,5);
});
test('explicit DNP voids, incomplete and inconsistent live boxes never grade',async()=>{
 for(const change of [
   f=>f.p.id=12345,f=>f.p.name='Someone else',f=>f.p.at='2026-12-21T01:00Z',
   f=>f.body.header.id='1',f=>f.body.header.competitions[0].id='2',
   f=>f.event.status.type.completed=false,f=>f.event.date='2026-12-22T00:30Z',
   f=>f.p.b='DET',f=>f.body.header.competitions[0].status.type.completed=false,
   f=>away(f.body)[1].stats[5]='0',f=>f.body.boxscore.players.pop()
 ]){
   const f=slateFixture();change(f);
   await f.tracker.tick(f.rows,after);
   assert.equal(f.tracker.view(f.rows)[0].result,'Ungraded',String(change));
 }
 const f=slateFixture();
 Object.assign(f.p,{id:3010,name:'Reserve Forward'});
 await f.tracker.tick(f.rows,after);
 assert.equal(f.tracker.view(f.rows)[0].result,'Void');
});

test('restored verified results remain tied to the same immutable pick, including voids',async()=>{
 const {tracker,rows}=slateFixture();
 await tracker.tick(rows,after);
 const saved=tracker.snapshot(),next=live.tracker(async()=>{throw Error('offline')},saved);
 next.restore(rows);
 await next.tick(rows,after+3600000);
 assert.equal(next.view(rows)[0].result,'Push');
 assert.equal(next.view([{...rows[0],line:5}])[0].result,'Ungraded');
 assert.deepEqual(next.snapshot(),saved);
});

test('game phase requires matching scoreboard sides and explicit completion flags',async()=>{
 for(const phase of ['STATUS_IN_PROGRESS','STATUS_HALFTIME','STATUS_END_PERIOD','STATUS_FINAL']){
   const {event,body,tracker,rows}=slateFixture();
   for(const v of [event,event.competitions[0]])v.status.type={name:phase,completed:phase==='STATUS_FINAL'};
   body.header.id='wrong';
   await tracker.tick(rows,after);
   assert.equal(Object.values(tracker.states)[0].state,phase==='STATUS_FINAL'?'checking':'live');
   assert.equal(tracker.view(rows)[0].result,'Ungraded');
 }
 const {event,tracker,rows}=slateFixture();
 event.competitions[0].competitors[0].team.abbreviation='NYK';
 await tracker.tick(rows,after);
 assert.deepEqual(Object.values(tracker.states).map(s=>s.id),['888']);
});

test('a live game ID cannot be replaced by a different final across runs',async()=>{
 const {rows,event,body}=slateFixture();
 const p=rows[0],k=[p.date,p.a,p.b,p.at,p.id,p.stat,p.line].join('/');
 const board=live.tracker(async url=>url.includes('scoreboard')?{events:[event]}:body,{_games:{[k]:{id:'998',state:'live',checked:after-300000}}});
 board.restore(rows);
 await board.tick(rows,after);
 assert.equal(board.view(rows)[0].result,'Ungraded');
 assert.deepEqual(board.snapshot(),{});
});

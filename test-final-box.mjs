import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {addFinals, fromSummary, teamRates} from './final-box.mjs';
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
  const data=assembleData(), fixture=assembleData({fixture:true});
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

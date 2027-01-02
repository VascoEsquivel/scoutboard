import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from './nfl-model.mjs';

const iso = (w,h=0)=>new Date(Date.UTC(2026,8,6+7*(w-1),17+h)).toISOString();
const box = (id,pass)=>({pts:21,yards:pass-12,players:[
  {id,name:id,pos:'QB',att:30,pass,passTD:1,cmp:20,car:2,rush:-2,tgt:null,rec:null,yds:null}
]});
function fixture() {
  const games = Array.from({length:10},(_,i)=>({
    id:String(i+1),phase:'REG',week:i+1,away:'WSH',home:'LAR',kick:iso(i+1),
    ...(i===9 ? {status:'scheduled'} : {status:'final',a:box('1',i<4?201:215),h:box('2',170)})
  }));
  return {season:2026,teams:{WSH:'Washington',LAR:'Los Angeles'},asOf:iso(10,-2),injury:{at:iso(10,-3),listed:{}},games};
}
const view = d=>analyze(d).analysis['10'];
test('volume × gross rate, paired pregame averages, conservative adjustment and model ladder',()=>{
  const d=fixture(), snapshot=structuredClone(d);
  const {pick:p,teams}=view(d);
  assert.equal(p.stat,'pass');
  assert.equal(p.line,200);
  assert.equal(p.n,9);
  assert.equal(p.volume,30);
  assert.equal(p.base,215);
  assert.equal(p.sample,6);
  assert.equal(p.allowed,p.actual);
  assert.ok(p.actual>p.normal && p.allowed>p.league);
  assert.ok(p.adjusted>0 && p.adjusted<=.06);
  assert.equal(teams.WSH.allowedYards,158);
  assert.deepEqual(d,snapshot);
});
test('no retrospective or uncertain picks, projections remain available',()=>{
  for (const change of [
    d=>delete d.injury,d=>d.injury.at=iso(10,-7),d=>d.injury.at=iso(10,-1),
    d=>d.games.at(-1).week=18,d=>d.games.at(-1).timeTBD=true,
    d=>d.games.at(-1).status='live',d=>d.asOf=iso(10),
    ...['Questionable','Probable','Out','Doubtful','Practice',null].map(s=>d=>d.injury.listed['1']=s)
  ]) {
    const d=fixture(); change(d);
    assert.equal(view(d).pick,null);
    assert.ok(view(d).candidates.length);
  }
});
test('chronological replay excludes target box, same round and future outcomes',()=>{
  const d=fixture();
  const before=analyze(d);
  d.games[8].a.players[0].pass=500;
  d.games.reverse();
  const after=analyze(d);
  assert.deepEqual(after.analysis['9'],before.analysis['9']);
  assert.notDeepEqual(after.backtest,before.backtest);
  d.games[1].week=10;
  assert.equal(view(d).teams.WSH.n,8);
  d.games[1].kick=iso(11);
  d.games[1].week=9;
  assert.equal(view(d).teams.WSH.n,8);
});
test('identical replay cohort, last three and season MAE hand check',()=>{
  const d=fixture();
  d.games=d.games.slice(0,5);
  d.games[3].a.players[0].pass=213;
  const row=analyze(d).backtest.find(r=>r.stat==='pass');
  assert.deepEqual(row,{stat:'pass',n:2,mae:5.5,recent:5,season:5.5});
});
test('missing values are not zero, partial games never train, postseason follows REG',()=>{
  const d=fixture();
  d.games[8].status='checking';
  d.games[7].a.players[0].pass=null;
  Object.assign(d.games[9],{week:1,phase:'POST'});
  const a=view(d);
  assert.equal(a.teams.LAR.n,8);
  assert.ok(!a.candidates.some(c=>c.id==='1' && c.stat==='pass'));
  assert.ok(a.candidates.some(c=>c.id==='1' && c.stat==='cmp'));
});
test('position group per game stays separate from player pairs, negative rush yards retained',()=>{
  const d=fixture();
  for (const g of d.games.slice(0,9)) {
    for (const id of ['3','4']) g.a.players.push({id,name:id,pos:'WR',tgt:8,rec:5,yds:60});
    g.a.players.push({id:'5',name:'RB',pos:'RB',car:15,rush:g.week===2?-3:55,tgt:2,rec:1,yds:9});
  }
  const a=view(d).candidates;
  const wr=a.find(c=>c.id==='3' && c.stat==='yds');
  assert.equal(wr.allowed,120);
  assert.equal(wr.normal,60);
  assert.equal(wr.sample,12);
  assert.equal(wr.rate,7.5);
  assert.equal(a.find(c=>c.stat==='rush').values[1],-3);
  assert.ok(!a.some(c=>c.id==='5' && c.stat==='rec'));
});
test('a missing prior final prevents stale roster picks',()=>{
  const d=fixture();
  d.games[8].status='checking';
  assert.equal(view(d).pick,null);
  assert.match(view(d).reason,/box unavailable/);
});
test('unconfirmed kickoff always reports TBD even with a past placeholder',()=>{
  const d=fixture();
  Object.assign(d.games.at(-1),{week:18,timeTBD:true,kick:iso(10,-4)});
  assert.match(view(d).reason,/TBD/);
  assert.equal(view(d).pick,null);
});

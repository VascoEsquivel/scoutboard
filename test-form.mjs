import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const {teamFormIndex,createFormView}=vm.runInNewContext(read('attempt-model.js')+'\n'+read('form.js')+'\n;({teamFormIndex,createFormView})');
const {teams,box}=JSON.parse(read('snapshot.json'));
const codes=Object.keys(teams);
const history=JSON.parse(read('history.json'));
const index=teamFormIndex(history,codes,'2026-12-19');
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8, x+' vs '+y);
test('historical form excludes same-day results and reproduces the December 18 team snapshot',()=>{
  assert.equal(index.games.length,410);
  assert.ok(index.games.every(g=>g.date<'2026-12-19'));
  for(const code of codes){
    const x=index.table('pa',0,'against').index.get(code);
    assert.equal(x.gp,box[code].gp);
    assert.ok(Math.abs(x.value-box[code].windows[0].pa)<=.05001);
    const {volume,conversion,makes}=index.threes(code,10);
    near(volume+conversion,makes-index.table('pm',10,'against').mean);
  }
});
test('each side uses its own last finished games, ratio of sums and same-window ranks',()=>{
  for(const n of [0,5,10])for(const code of codes){
    const r=index.matchup(code,code==='NYK'?'CLE':'NYK','pct',n);
    const own=index.games.filter(g=>[g.home,g.away].includes(code)).slice(-n).map(g=>g.home===code?g.h:g.a);
    const sum=k=>own.reduce((t,row)=>t+row[k],0);
    near(r.off.value,100*sum('pm')/sum('pa'));
    const opp=index.table('pct',n,'against').index;
    assert.equal(r.def.rank,1+[...opp.values()].filter(x=>x.value>r.def.value).length);
    if(n===5)assert.notEqual(r.tier,'Target');
  }
});
test('a partial league table cannot produce a rating, and no same-day data is used',()=>{
  const early=teamFormIndex(history,codes,'2026-10-21');
  assert.equal(early.table('pm',5,'for').mean,null);
  assert.equal(early.matchup('OKC','PHI','pm',0).tier,'Unrated');
  assert.equal(teamFormIndex(history,codes,'2026-10-20').games.length,0);
});
test('form labels both offenses in order, supports all stat controls and resets on empty dates',()=>{
  const host={addEventListener(k,fn){this.click=fn},querySelector(){return null}};
  const data={teams,history,games:{'2026-12-19':[['POR','CHA','18:00']],'2026-12-24':[]}};
  const view=createFormView(host,data,Object.fromEntries(codes.map(k=>[k,'logo'])));
  view.render('2026-12-19');
  const click=dataset=>host.click({target:{closest:()=>({dataset})}});
  for(const fmMetric of ['pm','pct','pa','reb','pts','ast'])for(const fmSpan of ['5','10','0']){
    click({fmMetric});click({fmSpan});
    assert.match(host.innerHTML,/POR offense vs CHA defense[\s\S]+CHA offense vs POR defense/);
    assert.doesNotMatch(host.innerHTML,/NaN|undefined|Infinity/);
  }
  view.render('2026-12-24');
  assert.match(host.innerHTML,/No games scheduled/);
  assert.doesNotMatch(host.innerHTML,/fm-match/);
});

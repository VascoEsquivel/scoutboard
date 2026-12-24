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
  for(const fmMetric of ['pm','pct','pa','reb','pts','ast','or','dr','stl','blk'])for(const fmSpan of ['5','10','0']){
    click({fmMetric});click({fmSpan});
    assert.ok(host.innerHTML.includes(`data-fm-metric="${fmMetric}" aria-pressed="true"`));
    assert.match(host.innerHTML,/POR offense vs CHA defense[\s\S]+CHA offense vs POR defense/);
    assert.doesNotMatch(host.innerHTML,/NaN|undefined|Infinity/);
    if(fmMetric==='pct')assert.match(host.innerHTML,/% vs average \([+−-]?\d+(?:\.\d+)? pp\)/);
    if(fmMetric==='reb')assert.match(host.innerHTML,/CHA allows [\d.]+ offensive and [\d.]+ defensive rebounds/);
  }
  view.render('2026-12-24');
  assert.match(host.innerHTML,/No games scheduled/);
  assert.doesNotMatch(host.innerHTML,/fm-match/);
});

test('rebounding, steals and blocks come from the corresponding box side in the selected period',()=>{
  const reversed=teamFormIndex({...history,games:history.games.slice().reverse()},codes,'2026-12-19');
  for(const team of codes){
    const appearances=index.games.filter(g=>[g.home,g.away].includes(team));
    for(const [side,own] of [['for',true],['against',false]])for(const n of [0,5,10]){
      const lines=appearances.slice(-n).map(g=>(g.home===team)===own?g.h:g.a);
      const value=k=>reversed.table(k,n,side).index.get(team).value;
      for(const k of ['or','dr','stl','blk']){
        near(value(k),lines.reduce((sum,line)=>sum+line[k],0)/lines.length);
      }
      near(value('or')+value('dr'),value('reb'));
    }
  }
});

test('one missing stat hides only its comparison, starting with the first eligible date',()=>{
  const short={...history,games:history.games.filter(g=>g.date<'2026-12-19')};
  const last=short.games.at(-1),bad={...last,a:{...last.a,stl:null}};
  short.games[short.games.length-1]=bad;
  const form=teamFormIndex(short,codes,'2026-12-19');
  assert.equal(form.table('stl',0,'for').index.get(last.away).value,null);
  assert.equal(form.matchup(last.away,last.home,'stl',0).tier,'Unrated');
  const host={addEventListener(k,fn){this.click=fn},querySelector(){return null}};
  const games=Object.fromEntries([last.date,'2026-12-19'].map(d=>[d,[['POR','CHA','18:00']]]));
  const v=createFormView(host,{teams,history:short,games},Object.fromEntries(codes.map(k=>[k,'logo'])));
  v.render(last.date);
  host.click({target:{closest:()=>({dataset:{fmMetric:'stl'}})}});
  assert.match(host.innerHTML,/data-fm-metric="stl" aria-pressed="true"/);
  v.render('2026-12-19');
  assert.match(host.innerHTML,/data-fm-metric="pm" aria-pressed="true"/);
  assert.match(host.innerHTML,/data-fm-metric="blk"/);
  assert.doesNotMatch(host.innerHTML,/data-fm-metric="stl"|data-fm-metric="tov"|NaN|undefined/);
});

test('the replay uses the entire eligible history through the cutoff even on the last-five tab',()=>{
  const host={addEventListener(k,fn){this.click=fn},querySelector(k){return this.expanded && k.startsWith('.fm-')?{open:true}:null}};
  const view=createFormView(host,{teams,history,games:{}},{});
  view.render('2026-11-30');
  assert.doesNotMatch(host.innerHTML,/fm-model/);
  view.render('2026-12-19');
  const count=index.games.filter(g=>g.date>='2026-11-30').length;
  assert.ok(count>0);
  host.expanded=true;
  for(const n of [10,5,0]){
    host.click({target:{closest:()=>({dataset:{fmSpan:String(n)}})}});
    assert.ok(host.innerHTML.includes(count+' games</span></summary>'));
    assert.ok(host.innerHTML.includes(2*count+' team games'));
    assert.match(host.innerHTML,/<details class="fm-model" open>[\s\S]+<details class="fm-method" open>/);
    assert.match(host.innerHTML,/Opponent vs\. home & rest[\s\S]+Full vs\. offense only/);
    assert.match(host.innerHTML,/3 test weeks/);
  }
});

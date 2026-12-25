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
  const host={addEventListener(k,fn){this.click=fn},querySelector(k){return this.expanded && /^(\.fm-|\[data-fm-card=)/.test(k)?{open:true}:null}};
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
    assert.match(host.innerHTML,/<details class="fm-model" data-fm-card="threes" open>[\s\S]+<details class="fm-method" open>/);
    assert.match(host.innerHTML,/Opponent vs\. home & rest[\s\S]+Full vs\. offense only/);
    assert.match(host.innerHTML,/3 test weeks/);
  }
});

// Shaped like model.mjs scorecard() over five complete test weeks (build contract section 6),
// plus the build's coverage: [logged games, history games].
const scorecard={v:1,warmupEnd:'2026-11-16',from:'2026-11-16',to:'2026-12-20',weeks:5,games:227,
  base:['lg','off','def','both'],stats:['pts','reb','ast','pm','stl','blk','tov','fp'],
  mae:{
    G:{n:454,pts:[6.402,6.588,6.437,6.671],reb:[2.884,2.902,2.866,2.913],ast:[3.212,3.104,3.188,3.121],pm:[2.208,2.091,2.214,2.151],
      stl:[1.402,1.431,1.41,1.468],blk:[.781,.769,.784,.777],tov:[2.113,2.054,2.12,2.071],fp:[9.842,9.91,9.801,9.897]},
    F:{n:454,pts:[6.114,6.231,6.09,6.204],reb:[3.644,3.706,3.629,3.688],ast:[2.032,1.987,2.024,1.981],pm:[1.702,1.656,1.711,1.649],
      stl:[1.106,1.112,1.103,1.109],blk:[1.012,1.026,1.008,1.02],tov:[1.587,1.561,1.59,1.568],fp:[9.318,9.402,9.104,9.177]},
    C:{n:454,pts:[4.876,4.802,4.796,4.729],reb:[3.311,3.27,3.198,3.153],ast:[1.204,1.177,1.198,1.171],pm:[.802,.744,.801,.712],
      stl:[.702,.706,.7,.703],blk:[1.12,1.094,1.081,1.062],tov:[.991,.982,.99,.987],fp:[7.214,7.033,6.902,6.761]},
    TEAM:{n:454,pts:[9.227,9.488,9.24,9.604],reb:[5.193,5.25,5.139,5.242],ast:[4.033,3.949,4.012,3.943],pm:[3.013,2.856,3.047,2.844],
      stl:[2.281,2.274,2.286,2.292],blk:[1.772,1.784,1.8,1.801],tov:[2.982,2.852,3.011,2.898],fp:[12.511,12.637,12.159,12.374]}},
  pick:{G:[498,.528,.022],F:[497,.516,.022],C:[495,.541,.022],TEAM:[498,.536,.022]},
  target:{G:{t:[23,.609,.102],o:[431,.494,.024]},F:{t:[17,.588,.119],o:[437,.501,.024]},
    C:{t:[0,null,null],o:[454,.507,.023]},TEAM:{t:[11,.727,.134],o:[443,.497,.024]}},
  cov:[449,452]};
// The card uses games through Sunday Dec 20, so Form shows it only from Dec 21.
const after='2026-12-21';
// Answers only the selectors test.mjs's page harness supports, so a live scorecard cannot break it.
const strictHost=(open=[])=>({addEventListener(k,fn){this.click=fn},querySelector(k){
  if(k==='.fm-method')return null;
  const m=k.match(/^\[([\w-]+)="?([^"\]]+)"?\]$/);
  if(!m)throw new Error('Unexpected querySelector '+k);
  return m[1]==='data-fm-card'?(open.includes(m[2])?{open:true}:null):{focus:()=>{this.focused=k}};
}});
const draw=(card,date=after,extra={})=>{
  const host=strictHost();
  createFormView(host,{teams,history,games:{},scorecard:card,...extra},{}).render(date);
  return host.innerHTML;
};
const block=html=>html.match(/<details class="fm-model" data-fm-card="ratings"[^>]*>[\s\S]*?<\/details>/)?.[0]??'';
const tables=b=>[...b.matchAll(/<table>[\s\S]*?<\/table>/g)].map(m=>m[0]);
const columns=t=>[...t.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(m=>m[1]);
const rowsOf=t=>[...t.matchAll(/<tr><th scope="row">([^<]+)<\/th>([\s\S]*?)<\/tr>/g)].map(([,name,cells])=>({name,
  cells:[...cells.matchAll(/<td( class="fm-best")?>([\s\S]*?)<\/td>/g)].map(([,best,html])=>({best:!!best,html,value:html.match(/[\d.]+|—/)[0]}))}));
const sentence=b=>b.match(/<p>(For [^<]+)<\/p>/)[1];
const lead='adding the defense to the offense’s average';

test('the report card shows average misses, weekly picks and Targets from the build scorecard',()=>{
  assert.ok(JSON.stringify(scorecard).length<=3072);
  const html=draw(scorecard), b=block(html), [miss,picks]=tables(b);
  assert.match(b,/^<details class="fm-model" data-fm-card="ratings">\s*<summary>How good are the matchup ratings\?<span>Nov 16 – Dec 20 · 5 weeks · 227 games<\/span><\/summary>/);
  assert.match(miss,/^<table><caption>Average miss per team game <small>Fantasy points · 454 team games · Lower is better · ✓ smallest<\/small><\/caption>/);
  assert.deepEqual(columns(miss),['Players','League average','Offense only','Defense allowance','Offense + defense']);
  const rows=rowsOf(miss);
  assert.deepEqual(rows.map(r=>r.name),['Guards','Forwards','Centers','Team totals']);
  for(const [i,g] of ['G','F','C','TEAM'].entries()){
    const v=scorecard.mae[g].fp, best=v.indexOf(Math.min(...v));
    assert.deepEqual(rows[i].cells.map(c=>c.value),v.map(x=>x.toFixed(2)));
    assert.deepEqual(rows[i].cells.map(c=>c.best),v.map((x,j)=>j===best));
    // A symbol and screen-reader text mark the best column, not colour alone.
    assert.match(rows[i].cells[best].html,/^<b>[\d.]+<\/b> <span aria-hidden="true">✓<\/span><span class="sr">, smallest<\/span>$/);
  }
  assert.deepEqual(rows.map(r=>r.cells.findIndex(c=>c.best)),[2,2,3,2]);
  assert.equal(sentence(b),`For fantasy points, ${lead} cuts the average miss by 2% for forwards, 4% for centers and 2% for team totals but barely changes it for guards.`);
  // 50% is the yardstick for picks alone. Target games are read against other games.
  assert.match(picks,/^<table><caption>Picks and Targets <small>Fantasy points · Picks: 50% = coin flip · Targets: compare with other games<\/small><\/caption>/);
  assert.equal(b.split('coin flip').length,2);
  assert.match(b,/Targets use the Form rule\. ± is one standard error\.<\/p><\/section><\/div>/);
  // The date is history's cutoff, which CI's data refresh moves; the coverage test below pins it.
  assert.match(b,/Positions follow ESPN box scores\. Verified player lines cover 449 of 452 games played through [A-Z][a-z]{2} \d{1,2}\.<\/p><\/details>$/);
  assert.deepEqual(columns(picks),['Players','Better game picked','Target games','Other games']);
  assert.deepEqual(rowsOf(picks).map(r=>[r.name,...r.cells.map(c=>c.html)]),[
    ['Guards','53% ± 2<small>498 pairs</small>','61% ± 10<small>23 games</small>','49% ± 2<small>431 games</small>'],
    ['Forwards','52% ± 2<small>497 pairs</small>','59% ± 12<small>17 games</small>','50% ± 2<small>437 games</small>'],
    ['Centers','54% ± 2<small>495 pairs</small>','—<small>0 games</small>','51% ± 2<small>454 games</small>'],
    ['Team totals','54% ± 2<small>498 pairs</small>','73% ± 13<small>11 games</small>','50% ± 2<small>443 games</small>']]);
  assert.match(b,/<div class="choices fm-stats" role="group" aria-label="Stat for the average miss">/);
  assert.deepEqual([...b.matchAll(/data-fm-stat="(\w+)" aria-pressed="(\w+)"/g)].map(m=>m[1]+' '+m[2]),
    ['fp true','pts false','reb false','ast false','pm false','stl false','blk false','tov false']);
  assert.doesNotMatch(b,/undefined|NaN|Infinity|null|\uFFFD/);
  // It follows the weekly forecast test and leaves the rest of Form untouched.
  assert.match(html,/<\/details><\/details><details class="fm-model" data-fm-card="ratings">/);
  assert.equal(html.replace(b,''),draw(undefined));
  // In replay, a date on or before Dec 20 would see later results: Form looks as it did before.
  for(const date of ['2026-11-30','2026-12-19','2026-12-20'])assert.equal(draw(scorecard,date),draw(undefined,date),date);
  // Any later date shows the same card.
  for(const date of ['2026-12-22','2027-01-05'])assert.equal(block(draw(scorecard,date)),b,date);
  assert.equal(draw(scorecard,after,{history:undefined}),'<p>Team game logs are unavailable in this edition.</p>');
});

test('moving the date into the tested weeks hides the card, and moving back restores it as it was',()=>{
  const host=strictHost(), click=dataset=>host.click({target:{closest:()=>({dataset})}});
  const view=createFormView(host,{teams,history,games:{},scorecard},{});
  view.render(after);
  click({fmStat:'reb'});
  const shown=block(host.innerHTML);
  assert.match(shown,/data-fm-stat="reb" aria-pressed="true"/);
  view.render('2026-12-20');
  assert.equal(host.innerHTML,draw(undefined,'2026-12-20'));
  view.render(after);
  assert.equal(block(host.innerHTML),shown);
});

test('the card says how many games have verified player lines through history’s cutoff, and a scorecard without coverage still renders',()=>{
  // History's cutoff is pinned, because CI refreshes history.json before the tests run.
  const show=(card,through='2026-12-23')=>block(draw(card,after,{history:{...history,through}}));
  const covers=(card,through)=>show(card,through).match(/Positions follow ESPN box scores\.([^<]*)<\/p><\/details>$/)[1];
  const covered=cov=>({...structuredClone(scorecard),cov});
  assert.equal(covers(covered([451,452])),' Verified player lines cover 451 of 452 games played through Dec 23.');
  assert.equal(covers(covered([1225,1232]),'2027-04-11'),' Verified player lines cover 1,225 of 1,232 games played through Apr 11.');
  assert.equal(covers(covered([452,452])),' Verified player lines cover all 452 games played through Dec 23.');
  // Every tested game is logged, so the 227 tested games are the least coverage that can be shown.
  // The 98% floor is the build's rule (R3), not the page's.
  assert.equal(covers(covered([227,227])),' Verified player lines cover all 227 games played through Dec 23.');
  // cov counts history's games through its cutoff, here Wednesday Dec 23, but the card reads games only up to
  // Sunday Dec 20 (card.to). So the sentence dates what the log covers and never says the card uses every game.
  assert.doesNotMatch(show(scorecard),/\bUses\b|so far/);
  // A scorecard without coverage, or with none recorded, shows the same card without the sentence.
  const old=structuredClone(scorecard);
  delete old.cov;
  const card=show(old);
  assert.equal(covers(old),'');
  assert.equal(show(covered(null)),card);
  assert.equal(show(scorecard).replace(covers(scorecard),''),card);
  // Anything else hides the card: whole counts with tested <= logged <= history games only.
  const plain=draw(undefined);
  for(const cov of [[],[442],[442,452,1],[453,452],[226,452],[0,0],[-1,452],[442.5,452],['442',452],[442,'452'],
    [442,Infinity],[442,null],'442/452',{0:442,1:452,length:2},442,true])assert.equal(draw(covered(cov)),plain,JSON.stringify(cov));
});

test('the sentence follows the numbers, including when knowing the defense does not help',()=>{
  const host=strictHost();
  createFormView(host,{teams,history,games:{},scorecard},{}).render(after);
  const said=fmStat=>{host.click({target:{closest:()=>({dataset:{fmStat}})}});return sentence(block(host.innerHTML))};
  assert.equal(said('ast'),`For assists, ${lead} barely changes the average miss for guards, forwards, centers and team totals.`);
  assert.equal(said('stl'),`For steals, ${lead} barely changes the average miss for forwards, centers and team totals but raises it by 3% for guards.`);
  assert.equal(said('pm'),`For made threes, ${lead} cuts the average miss by 4% for centers, barely changes it for forwards and team totals, and raises it by 3% for guards.`);
  assert.equal(said('pts'),`For points, ${lead} cuts the average miss by 2% for centers but barely changes it for guards, forwards and team totals.`);
  assert.equal(said('tov'),`For turnovers, ${lead} barely changes the average miss for guards, forwards and centers but raises it by 2% for team totals.`);
  // A defense column that adds nothing over the offense reads as no help, never as a gain.
  const flat=structuredClone(scorecard);
  for(const g of ['G','F','C','TEAM'])flat.mae[g].fp[3]=flat.mae[g].fp[1];
  assert.equal(sentence(block(draw(flat))),`For fantasy points, ${lead} barely changes the average miss for guards, forwards, centers and team totals.`);
});

test('the stat switch redraws the table, keeps the card open and focused, and leaves the replay closed',()=>{
  const host=strictHost(['ratings']);
  createFormView(host,{teams,history,games:{},scorecard},{}).render(after);
  const click=dataset=>host.click({target:{closest:()=>({dataset})}});
  const names={fp:'Fantasy points',pts:'Points',reb:'Rebounds',ast:'Assists',pm:'Made threes',stl:'Steals',blk:'Blocks',tov:'Turnovers'};
  for(const k of ['pts','reb','ast','pm','stl','blk','tov','fp']){
    click({fmStat:k});
    const b=block(host.innerHTML), rows=rowsOf(tables(b)[0]);
    assert.match(b,/^<details class="fm-model" data-fm-card="ratings" open>/);
    assert.deepEqual([...b.matchAll(/data-fm-stat="(\w+)" aria-pressed="true"/g)].map(m=>m[1]),[k]);
    assert.match(b,new RegExp(`<caption>Average miss per team game <small>${names[k]} · `));
    assert.match(sentence(b),new RegExp(`^For ${names[k].toLowerCase()}, `));
    for(const [i,g] of ['G','F','C','TEAM'].entries()){
      // Small stats such as center steals often tie at the precision shown; ties share the mark.
      const shown=scorecard.mae[g][k].map(x=>x.toFixed(2)), low=Math.min(...shown);
      assert.deepEqual(rows[i].cells.map(c=>c.value),shown);
      assert.deepEqual(rows[i].cells.map(c=>c.best),shown.map(x=>+x===low));
    }
    // Picks and Targets always describe fantasy points.
    assert.match(tables(b)[1],/53% ± 2<small>498 pairs<\/small>/);
    assert.equal(host.focused,`[data-fm-stat="${k}"]`);
    assert.match(host.innerHTML,/<details class="fm-model" data-fm-card="threes">/);
  }
  const before=host.innerHTML;
  for(const fmStat of ['pa','pct','<b>',undefined])click({fmStat});
  assert.equal(host.innerHTML,before);
  click({fmStat:'blk'});click({fmMetric:'reb'});
  assert.match(host.innerHTML,/data-fm-metric="reb" aria-pressed="true"/);
  assert.match(block(host.innerHTML),/data-fm-stat="blk" aria-pressed="true"/);
  assert.equal(host.focused,'[data-fm-metric="reb"]');
});

test('a missing, null or malformed scorecard hides the card and leaves Form as before',()=>{
  const plain=draw(undefined);
  assert.doesNotMatch(plain,/"ratings"|matchup ratings|data-fm-stat/);
  const edits=[()=>null,()=>0,()=>'scorecard',()=>[],()=>({}),c=>({...c,v:'1'}),
    c=>{c.v=2},c=>{delete c.v},c=>{c.weeks=1},c=>{c.weeks='5'},c=>{c.games=0},c=>{c.games=2.5},
    // Invalid dates that sort before the render date, so only validation can hide them.
    c=>{c.from='2026-11-31'},c=>{c.to='2026-12-00'},c=>{c.from=c.to},c=>{c.to='12/20/2026'},c=>{delete c.from},
    c=>{c.base=['off','lg','def','both']},c=>{c.base='lg,off,def,both'},c=>{delete c.base},
    c=>{c.stats=c.stats.filter(k=>k!=='fp')},c=>{c.stats.push('min')},c=>{c.stats.push('pts')},c=>{c.stats='fp'},
    c=>{c.mae=null},c=>{delete c.mae.C},c=>{c.mae.G.n=-1},c=>{c.mae.G.n=4.5},c=>{c.mae.G.n='454'},c=>{c.mae.TEAM.n=0},
    c=>{c.mae.G.fp=c.mae.G.fp.slice(1)},c=>{c.mae.F.reb[2]=NaN},c=>{c.mae.F.reb[2]='3.6'},c=>{c.mae.C.blk[0]=-1},
    c=>{c.mae.C.blk[0]=null},c=>{delete c.mae.TEAM.tov},
    c=>{c.pick=[]},c=>{delete c.pick.F},c=>{c.pick.G=[498,1.2,.02]},c=>{c.pick.G=[498,.5,-.1]},c=>{c.pick.G=['498',.5,.02]},
    c=>{c.pick.G=[498,.5]},c=>{c.target.C.t=[0]},c=>{c.target.G.o=[431,'.494',.024]},c=>{c.target.F.t=[17,null,null]},
    c=>{delete c.target.TEAM}];
  for(const edit of edits){
    const card=structuredClone(scorecard), result=edit(card);
    assert.equal(draw(result===undefined?card:result),plain,edit.toString());
  }
});

test('only checked numbers, dates and fixed labels reach the page',()=>{
  const plain=draw(undefined), clean=draw(scorecard), hostile='<img src=x onerror=alert(1)>';
  for(const edit of [c=>{c.from=hostile},c=>{c.to='2026-12-20'+hostile},c=>{c.stats[0]=hostile},c=>{c.base[0]=hostile},
    c=>{c.mae.G.pts[0]=hostile},c=>{c.pick.G[1]=hostile},c=>{c.target.TEAM.o=hostile},c=>{c.cov=[hostile,452]},c=>{c.cov=hostile}]){
    const card=structuredClone(scorecard);
    edit(card);
    assert.equal(draw(card),plain,edit.toString());
  }
  // Unknown fields are never read.
  const extra=structuredClone(scorecard);
  Object.assign(extra,{note:hostile,[hostile]:hostile});
  extra.mae[hostile]={n:1,fp:[1,1,1,1]};extra.mae.G[hostile]=[1,2,3,4];extra.pick[hostile]=[1,1,0];extra.target.G[hostile]=hostile;
  assert.equal(draw(extra),clean);
  assert.doesNotMatch(clean,/<img|onerror/);
});

test('groups without test games show dashes and stay out of the sentence; equal-looking bests share the mark',()=>{
  const card=structuredClone(scorecard);
  card.mae.C={n:0};
  card.pick.C=[0,null,null];
  card.mae.G.fp=[9.842,9.91,9.801,9.803];
  const b=block(draw(card)), rows=rowsOf(tables(b)[0]);
  assert.deepEqual(rows[2].cells.map(c=>c.value+(c.best?'*':'')),['—','—','—','—']);
  assert.deepEqual(rows[0].cells.map(c=>c.value+(c.best?'*':'')),['9.84','9.91','9.80*','9.80*']);
  assert.equal(sentence(b),`For fantasy points, ${lead} cuts the average miss by 2% for forwards and 2% for team totals but barely changes it for guards.`);
  assert.equal(rowsOf(tables(b)[1])[2].cells[0].html,'—<small>0 pairs</small>');
  assert.doesNotMatch(b,/undefined|NaN|Infinity|null/);
});

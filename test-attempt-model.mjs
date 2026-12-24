import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync, existsSync} from 'node:fs';

const read = file => readFileSync(new URL(file,import.meta.url),'utf8');
const evaluate = vm.runInNewContext(read('./attempt-model.js')+'\n;evaluateAttempts');
const {threePointHoldouts:holdouts, evaluateThreePointReplay:weekly} =
  vm.runInNewContext(read('./attempt-model.js')+'\n;({threePointHoldouts,evaluateThreePointReplay})');
const day = n => '2026-11-'+String(n).padStart(2,'0');
const game = (n, away, home, pa, allowed, id=day(n)+away+home) =>
  ({id,date:day(n),away,home,a:{pa},h:{pa:allowed}});
const warmup = (n=8) => Array.from({length:n},(_,i) => [
  game(i+1,'A','B',30,40), game(i+1,'C','D',20,50)
]).flat();
const near = (x,y) => assert.ok(Math.abs(x-y) < 1e-9,x+' vs '+y);

// Offset 0 is Monday. The first six weeks include a daylight-saving change.
const iso = offset => new Date(Date.UTC(2026,9,19+offset)).toISOString().slice(0,10);
const match = (offset,away,home,pa,other) => ({
  id:iso(offset)+away+home, date:iso(offset),away,home,a:{pa,pm:pa*.4},h:{pa:other,pm:other*.4}
});
const history = () => [
  ...Array.from({length:8},(_,i)=>[match(i+1,'A','B',30,40),match(i+1,'C','D',20,50)]).flat(),
  match(14,'A','B',40,40),match(14,'C','D',25,50)
];

test('weekly replay holds out six calendar weeks and requires both teams to have eight earlier games',()=>{
  const games=history();
  assert.equal(weekly([...games,match(41,'C','B',15,40)]),null);
  assert.equal(weekly([...games,match(42,'C','X',15,40)]),null);
  const r=weekly([...games,match(42,'C','B',15,40)]);
  assert.equal(r.firstDate,'2026-11-30');
  assert.equal(r.lastDate,r.firstDate);
  assert.equal(r.weeks,1);
  assert.equal(r.samples,2);
});

test('context and opponent learning use disjoint residuals with preweek shot estimates',()=>{
  const games=[...history(),match(42,'C','B',15,40)];
  const [row]=holdouts(games);
  assert.equal(row.off,'C');
  const offense=(8*20+25)/9;
  near(row.offense.pa,offense);
  // Against B, the road comparison consists only of C's +5 at D.
  // B's +10 against A enters only in the opponent stage.
  near(row.context.pa,offense+5/11);
  near(row.opponent.pa,offense+5/11+10/11);
  near(row.opponent.pm,row.opponent.pa*.4);
  // Ten extra historical makes, on the same attempts, enter the pooled
  // prior and B's accuracy adjustment. They cannot change shot volume.
  games.find(g=>g.date===iso(14)&&g.away==='A').a.pm+=10;
  const [change]=holdouts(games);
  const rate=(74+80*(520-74)/(1275-185))/(185+80);
  near(change.opponent.pa,row.opponent.pa);
  near(change.context.rate,rate);
  near(change.opponent.rate,rate+10/(40+10*1275/36));
});

test('same-week results stay frozen while schedule rest flags are known and next Monday learns',()=>{
  const games=[...history(),match(42,'C','B',15,40),match(43,'C','B',25,50),match(49,'C','B',20,40)];
  const rows=holdouts(games);
  const before=weekly(games);
  assert.equal(before.weeks,2);
  assert.equal(before.samples,6);
  assert.deepEqual(weekly(games.slice().reverse()),before);
  const next=rows.find(r=>r.off==='C'&&r.date===iso(43));
  near(next.context.pa,next.offense.pa); // no past games with both sides on a back-to-back
  games.find(g=>g.date===iso(42)).a={pa:70,pm:60};
  const changed=holdouts(games);
  for(const [i,row] of rows.entries()) {
    for(const stage of ['offense','context','opponent']) {
      if(row.date<iso(49))assert.deepEqual(changed[i][stage],row[stage]);
    }
  }
  assert.notEqual(changed[4].offense.pa,rows[4].offense.pa);
});

test('reported weekly errors, accuracy-only comparison and outcomes match the same test cohort',()=>{
  const games=[...history(),match(42,'C','B',15,40),match(43,'C','B',25,50),match(49,'C','B',20,40)];
  games.at(-2).h.pm=30;
  const rows=holdouts(games),r=weekly(games);
  const average=fn=>rows.reduce((sum,row)=>sum+fn(row),0)/rows.length;
  for(const k of ['pa','pm']){
    const err=(row,stage)=>Math.abs(row[stage][k]-row.actual[k]);
    for(const stage of ['offense','context','opponent'])near(r[k][stage],average(row=>err(row,stage)));
    assert.equal(r[k].wins,rows.filter(row=>err(row,'context')-err(row,'opponent')>1e-10).length);
    assert.equal(r[k].losses,rows.filter(row=>err(row,'opponent')-err(row,'context')>1e-10).length);
    assert.equal(r[k].wins+r[k].ties+r[k].losses,r.samples);
  }
  near(r.volumeOnly,average(row=>Math.abs(row.opponent.pa*row.context.rate-row.actual.pm)));
});

test('weekly replay rejects invalid inputs, duplicate teams per date and incomplete makes',()=>{
  const good=[...history(),match(42,'C','B',20,40)];
  const game=match(43,'A','D',20,40);
  for(const bad of [match(42,'B','A',20,40),{...game,id:good[0].id},
    {...game,h:{pa:40}},{...game,h:{pa:40,pm:41}},{...game,a:{pa:3,pm:-1}},
    {...game,date:'2026-11-31'},{...game,date:[game.date]}]){
    assert.equal(weekly([...good,bad]),null);
  }
  assert.equal(weekly(good.map(row=>({...row,a:{pa:0,pm:0},h:{pa:0,pm:0}}))),null);
});

test('both teams need eight games strictly before the evaluation date', () => {
  assert.equal(evaluate([]),null);
  assert.equal(evaluate(warmup()),null);
  assert.equal(evaluate([...warmup(),game(9,'A','E',90,30)]),null);
  const report = evaluate([...warmup(),game(9,'A','B',35,30)]);
  assert.deepEqual({...report},{samples:2,firstDate:day(9),lastDate:day(9),days:1,
    maeBaseline:7.5, maeAdjusted:7.5, wins:0, ties:2, losses:0});
});

test('adjustment transfers across offenses and home/away with fixed ten-game shrinkage', () => {
  // B conceded 11 more than A's pregame 30. Against C, the adjustment
  // must be +11/(1+10) = +1, regardless of A's updated season mean.
  const prior = [...warmup(),game(9,'A','B',41,40)];
  const win = evaluate([...prior,game(10,'B','C',40,21)]);
  assert.deepEqual({...win},{samples:4,days:2,firstDate:day(9),lastDate:day(10),
    maeBaseline:3,maeAdjusted:2.75,wins:1,ties:3,losses:0});
  const loss = evaluate([...prior,game(10,'B','C',40,19)]);
  assert.deepEqual({...loss},{...win,maeAdjusted:3.25,wins:0,losses:1});
  const zero = evaluate([...prior,game(10,'B','C',40,20),game(11,'D','B',52,40)]);
  near(zero.maeBaseline,13/6);
  // C's zero residual costs one extra attempt in adjusted error on day 10,
  // then counts toward the shrinkage denominator on day 11.
  near(zero.maeAdjusted,(11+1+2-11/12)/6);
});

test('negative residuals reduce the forecast and ties use unrounded errors', () => {
  const prior = [...warmup(),game(9,'A','B',8,40)]; // -22/11 = -2
  const tie = evaluate([...prior,game(10,'C','B',19,40)]);
  assert.equal(tie.ties,4);
  assert.equal(tie.maeAdjusted,tie.maeBaseline);
  const better = evaluate([...prior,game(10,'C','B',18,40)]);
  assert.equal(better.wins,1);
  assert.equal(better.maeAdjusted,5.5);
});

test('a full day is held back together, including repeated teams in artificial data', () => {
  const rows = [...warmup(),game(9,'A','B',41,40),game(9,'B','A',40,19),game(10,'A','B',30,40)];
  const report = evaluate(rows);
  assert.equal(report.samples,6);
  assert.equal(report.days,2);
  assert.equal(report.ties,6);
  near(report.maeBaseline,22/6);
  assert.deepEqual({...evaluate(rows.slice().reverse())},{...report});
});

test('future outcomes cannot change errors already scored', () => {
  const prefix = [...warmup(),game(9,'A','B',41,40),game(10,'B','C',40,21)];
  const before = evaluate(prefix);
  for (const pa of [0,22,52,80]) {
    const after = evaluate([...prefix,game(11,'D','B',pa,40)]);
    near(after.maeBaseline*6 - before.maeBaseline*4, Math.abs(pa-50));
    near(after.maeAdjusted*6 - before.maeAdjusted*4, Math.abs(pa-51));
  }
});

test('invalid attempts and duplicate game ids invalidate the report', () => {
  const row = game(9,'A','B',32,40);
  for (const bad of [row,game(10,'A','B',-1,40),game(10,'B','C',20,NaN)]) {
    assert.equal(evaluate([...warmup(),row,bad]),null);
  }
});

const file = new URL('./history.json', import.meta.url);
if (existsSync(file)) test('bundled season matches an independent chronological replay', () => {
  const {games} = JSON.parse(read('./history.json'));
  const rows = games.flatMap(({date,away,home,a,h}) => [
    {date,off:away,def:home,pa:a.pa}, {date,off:home,def:away,pa:h.pa}
  ]);
  // Recompute from scratch at each cutoff, independent of running totals.
  const eligible = [];
  for (const row of rows) {
    const prior = rows.filter(x => x.date < row.date);
    const own = prior.filter(x => x.off === row.off);
    if (own.length < 8) continue;
    row.delta = row.pa - own.reduce((s,x) => s+x.pa,0)/own.length;
    if (prior.filter(x => x.off === row.def).length < 8) continue;
    const conceded = prior.filter(x => x.def === row.def && x.delta !== undefined);
    const correction = conceded.reduce((s,x) => s+x.delta,0)/(10+conceded.length);
    eligible.push({date:row.date,before:Math.abs(row.delta),after:Math.abs(row.delta-correction)});
  }
  const r = evaluate(games);
  assert.equal(r.samples,eligible.length);
  assert.equal(r.days,new Set(eligible.map(x => x.date)).size);
  assert.equal(r.firstDate,eligible[0].date);
  assert.equal(r.lastDate,eligible.at(-1).date);
  near(r.maeBaseline,eligible.reduce((s,x) => s+x.before,0)/r.samples);
  near(r.maeAdjusted,eligible.reduce((s,x) => s+x.after,0)/r.samples);
  assert.equal(r.wins,eligible.filter(x => x.before-x.after>1e-10).length);
  assert.equal(r.losses,eligible.filter(x => x.after-x.before>1e-10).length);
  assert.equal(r.wins+r.losses+r.ties,r.samples);
});

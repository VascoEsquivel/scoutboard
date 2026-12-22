import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync, existsSync} from 'node:fs';

const read = file => readFileSync(new URL(file,import.meta.url),'utf8');
const evaluate = vm.runInNewContext(read('./attempt-model.js')+'\n;evaluateAttempts');
const day = n => '2026-11-'+String(n).padStart(2,'0');
const game = (n, away, home, pa, allowed, id=day(n)+away+home) =>
  ({id,date:day(n),away,home,a:{pa},h:{pa:allowed}});
const warmup = (n=8) => Array.from({length:n},(_,i) => [
  game(i+1,'A','B',30,40), game(i+1,'C','D',20,50)
]).flat();
const near = (x,y) => assert.ok(Math.abs(x-y) < 1e-9,x+' vs '+y);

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

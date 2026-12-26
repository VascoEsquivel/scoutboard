// The opponent-adjusted ratings, and the checks they pass before the page uses them.
// Offline and deterministic: every season here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {allowance, both, calls, combine, marks, matchupModel, normal, pickChance, rateMatchups, ratedGroups, rawTier, sleeper, strictTier, targetRule, verdicts, withRatings} from './ratings.mjs';
import {scorecard, walkForward} from './model.mjs';
import {addDays, groups, keys, league, mulberry32, shuffle, starters, teams} from './synthetic-league.mjs';

const sum = (list, f) => list.reduce((total, x, i) => total + f(x, i), 0);
const near = (x, y, tolerance = 1e-9, why = '') => assert.ok(Math.abs(x - y) <= tolerance, why+' '+x+' vs '+y);
const rated = (rows, options, rule) => {
  const results = walkForward(rows, options);
  return {rows, results, ...rateMatchups(rows, starters(rows), results, rule)};
};
const fp = r => sum(keys, (k, i) => sleeper[i] * r[k]);
// Three test weeks. Guards differ on offense only, forwards on defense only, centers on both.
const season = rated(league({seed:4, days:48}));
// The same length without a single defensive effect.
const plain = rated(league({seed:6, days:48, effects:{G:[.6,0], F:[.6,0], C:[.6,0]}}));
const cut = '2026-11-30', early = rated(season.rows.filter(r => r.date < cut));
// The typical starter by hand: the mean line, and the swing of each player around his own mean.
const usualStarter = (rows, g) => {
  const lines = starters(rows).filter(r => r.g === g), players = new Map(), usual = (own, k) => sum(own, r => r[k]) / own.length;
  for (const r of lines) players.set(r.player, [...players.get(r.player) ?? [], r]);
  const swing = (a, b) => sum([...players.values()], own => { const [x, y] = [usual(own, a), usual(own, b)]; return sum(own, r => (r[a] - x) * (r[b] - y)); }) / (lines.length - players.size);
  return {line:keys.map(k => usual(lines, k)), spread:keys.map(a => keys.map(b => swing(a, b)))};
};

test('real defensive effects pass every check, and ratings without any are never switched on', () => {
  assert.deepEqual(season.weeks, ['2026-11-16','2026-11-23','2026-11-30']);
  assert.deepEqual(season.on, {stats:[false,true,true,true], fp:[false,true,true,true], picks:true, targets:{stats:true, fp:true}});
  const none = [false,false,false,false];
  assert.deepEqual(plain.on, {stats:none, fp:none, picks:false, targets:{stats:false, fp:false}});
  assert.deepEqual(plain.rule, targetRule);
  // Those defenses differ only in the offenses they happened to face. Raw allowances
  // blame them for it. Adjusted ratings do not.
  const spread = f => Math.sqrt(sum(ratedGroups.slice(0, 3), (_, g) => sum(calls, ([, w]) => sum(teams, (_, d) => f(g, w, d) ** 2))));
  const raw = spread((g, w, d) => allowance(plain.allowed, g, w)[d].lift), adjusted = spread((g, w, d) => 100 * combine(plain.ratings[g], w, d).lift);
  assert.ok(adjusted < raw / 5, 'typical gap '+adjusted+' vs '+raw);
  const strict = sum(calls, ([, w]) => sum([0, 1, 2], g => teams.filter((_, d) => strictTier(combine(plain.ratings[g], w, d)) === 'Target').length));
  assert.ok(strict <= 6, strict+' false strict Targets of 630');
});

test('each week is scored on what the page would have shown that Monday, from earlier games only', () => {
  // A run that stops the day before the last test week knows nothing of it.
  assert.deepEqual(early.weeks, season.weeks.slice(0, 2));
  for (const part of ['B', 'C']) assert.deepEqual(early.last[part], season.previous[part]);
  // The shuffled seasons too: a new game never changes an earlier deal.
  assert.deepEqual([early.last.A, early.last.pass], [season.previous.A, season.previous.pass]);
  assert.ok(early.forecasts.size > 0);
  for (const [key, forecast] of early.forecasts) assert.deepEqual(season.forecasts.get(key), forecast);
  assert.deepEqual(season.weekly[2].slice(0, 3), early.ratings);
  // Nor does a run that holds later games but stops at that day.
  const held = rateMatchups(season.rows, starters(season.rows), walkForward(season.rows, {through:addDays(cut, -1)}));
  for (const [k, value] of Object.entries(held)) assert.deepEqual(value, early[k], k);
  // Every pair of one starter's games in a week, judged with that Monday's ratings and the typical starter so far.
  const pairs = season.weeks.flatMap((monday, week) => {
    const typical = groups.slice(0, 3).map(g => usualStarter(season.rows.filter(r => r.date < monday), g)), slates = new Map();
    for (const r of starters(season.rows)) if (r.date >= monday && r.date < addDays(monday, 7)) slates.set(r.player, [...slates.get(r.player) ?? [], r]);
    return [...slates.values()].flatMap(own => own.flatMap((a, i) => own.slice(i + 1).flatMap(b => {
      const g = groups.indexOf(a.g), chance = pickChance(season.weekly[week][g], typical[g], sleeper, teams.indexOf(a.def), teams.indexOf(b.def));
      return fp(a) === fp(b) || a.def === b.def ? [] : [{week, chance:Math.max(chance, 1 - chance), right:+(chance > .5 === fp(a) > fp(b))}];
    })));
  });
  for (const [{B}, weeks] of [[season.previous, 2], [season.last, 3]]) {
    const own = pairs.filter(p => p.week < weeks), mean = f => sum(own, f) / own.length;
    // How far the stated chances were off in each of three ranges, weighted by their pairs.
    const off = (from, to) => Math.abs(mean(p => p.chance >= from && p.chance < to ? p.chance - p.right : 0));
    assert.equal(B.n, own.length);
    near(B.brier, mean(p => (p.chance - p.right) ** 2), 1e-9, 'Brier');
    near(B.said, mean(p => p.chance), 1e-9, 'said');
    near(B.right, mean(p => p.right), 1e-9, 'right');
    near(B.calibration, off(.5, .55) + off(.55, .6) + off(.6, 1.01), 1e-9, 'calibration');
  }
  // The last week's strict Targets.
  const flagged = kind => sum(season.rows.filter(r => r.date >= cut && r.g !== 'TEAM'), r => calls.filter(([k, w]) =>
    (k === 'fp') === (kind === 'fp') && strictTier(combine(early.ratings[groups.indexOf(r.g)], w, teams.indexOf(r.def))) === 'Target').length);
  for (const kind of ['stats', 'fp']) assert.equal(season.last.C[kind].strict.n - season.previous.C[kind].strict.n, flagged(kind), kind);
});

test('Target hit rates, gaps and errors match a count from the box scores', () => {
  const larger = [];
  for (const x of [season, plain]) {
    const {rows} = x, judged = [];
    for (const [week, monday] of x.weeks.entries()) {
      const known = rows.filter(r => r.date < monday), next = rows.filter(r => r.date >= monday && r.date < addDays(monday, 7));
      for (const g of ['G','F','C']) for (const [k, w] of calls) {
        const value = r => sum(keys, (key, i) => w[i] * r[key]), own = known.filter(r => r.g === g);
        const mean = (side, code) => { const list = own.filter(r => r[side] === code); return sum(list, value) / list.length; };
        const allowed = teams.map(t => +mean('def', t).toFixed(10)), average = sum(allowed, v => v) / 30, offense = teams.map(t => mean('off', t));
        for (const r of next) if (r.g === g) {
          const d = teams.indexOf(r.def), adjusted = combine(x.weekly[week][groups.indexOf(g)], w, d).lift;
          const v = allowed[d], rank = 1 + allowed.filter(x => x > v).length;
          judged.push({kind:k === 'fp' ? 'fp' : 'stats', cell:g+k, d:r.def, hit:+(value(r) > offense[teams.indexOf(r.off)]),
            target:rank <= 5 && 100 * (v - average) / average >= 5 - 1e-9 && adjusted >= .001});
        }
      }
    }
    for (const kind of ['stats', 'fp']) {
      const list = judged.filter(r => r.kind === kind), found = x.last.C[kind].raw;
      // The gap as a function of a weight on some of the results. The error by defense is the
      // size of its slopes at equal weights, and never less than for independent results.
      const gap = weights => {
        const others = new Map(), at = r => weights.get(r.d) ?? weights.get(r) ?? 1;
        for (const r of list) if (!r.target) { const box = others.get(r.cell) ?? [0, 0]; others.set(r.cell, [box[0] + at(r) * r.hit, box[1] + at(r)]); }
        const targets = list.filter(r => r.target), total = sum(targets, at);
        const hit = sum(targets, r => at(r) * r.hit) / total, usual = sum(targets, r => at(r) * others.get(r.cell)[0] / others.get(r.cell)[1]) / total;
        return {hit, usual, gap:hit - usual, n:targets.length};
      };
      const base = gap(new Map()), step = 1e-4;
      const slope = key => (gap(new Map([[key, 1 + step]])).gap - gap(new Map([[key, 1 - step]])).gap) / (2 * step), alike = new Map();
      for (const r of list) { const key = [r.cell, r.target, r.hit].join('/'); alike.set(key, [...alike.get(key) ?? [], r]); }
      const together = Math.sqrt(sum(teams, t => slope(t) ** 2)), alone = Math.sqrt(sum([...alike.values()], own => own.length * slope(own[0]) ** 2));
      assert.equal(found.n, base.n);
      near(found.share, base.n / list.length);
      for (const k of ['hit', 'usual', 'gap']) near(found[k], base[k], 1e-9, k);
      near(found.se, Math.max(together, alone), 1e-6, 'error');
      larger.push(together > alone);
    }
  }
  assert.deepEqual([...new Set(larger)].length, 2, 'each error is the larger one somewhere');
});

test('average misses, cells won and fantasy ratios follow from the forecasts', () => {
  const columns = [...keys, 'fp'], miss = groups.map(() => columns.map(() => [0, 0, 0]));
  for (const r of season.results.rows) {
    const forecast = season.forecasts.get([r.id, r.g, r.off].join('/')), g = groups.indexOf(r.g);
    near(forecast[7], sum(sleeper, (w, i) => w * forecast[i]));
    columns.forEach((k, s) => [r.p[k][1], r.p[k][2], forecast[s]].forEach((p, b) => { miss[g][s][b] += Math.abs(r.y[k] - p); }));
  }
  const n = season.results.rows.length / 4;
  assert.equal(season.n, n);
  groups.forEach((_, g) => {
    columns.forEach((_, s) => near(season.miss[g][s], miss[g][s][2] / n));
    near(season.last.A.ratio[g], miss[g][7][2] / Math.min(miss[g][7][0], miss[g][7][1]));
    assert.ok(season.last.A.beaten[g] >= 0 && season.last.A.beaten[g] <= marks.shuffles);
  });
  assert.deepEqual(season.last.A.cells, [sum(miss, row => row.slice(0, 7).filter(([, raw, adjusted]) => adjusted <= raw).length), 28]);
});

test('tiers, ranks and certainty by hand', () => {
  for (const [z, p] of [[0, .5], [1.2815515655446004, .9], [.6744897501960817, .75], [-1.2815515655446004, .1], [3, .9986501]]) near(normal(z), p, 2e-7);
  const strict = (lift, z) => strictTier({lift, z});
  assert.deepEqual([strict(.05, 1.29), strict(.0499, 3), strict(.2, 1.28), strict(.02, .68), strict(.0199, 3), strict(.2, .67), strict(-.05, -1.29), strict(-.0499, -3), strict(-.2, -1.28)],
    ['Target','Watch','Watch','Watch','Neutral','Neutral','Tough','Neutral','Neutral']);
  const raw = (rank, lift, adjusted = lift / 100) => rawTier({rank, lift}, adjusted);
  assert.deepEqual([raw(5, 5), raw(6, 5), raw(5, 4.9), raw(10, 2), raw(11, 9), raw(10, 1.9), raw(21, -5), raw(20, -9), raw(30, -4.9)],
    ['Target','Watch','Watch','Watch','Neutral','Neutral','Tough','Neutral','Neutral']);
  // A label needs an adjusted gap in the same direction, at least 0.1%.
  assert.deepEqual([raw(1, 30, .001), raw(1, 30, .0009), raw(1, 30, -.2), raw(8, 30, .001), raw(8, 30, 0), raw(30, -30, -.001), raw(30, -30, -.0009), raw(30, -30, .2)],
    ['Target','Neutral','Neutral','Watch','Neutral','Tough','Neutral','Neutral']);
  // Two stats that move together: 3 and 4 points of error, 60% correlated.
  const rating = {mean:[50, 10], effect:[[5], [-1]], error:[[3], [4]], together:[[1, .6], [.6, 1]]}, both = combine(rating, [1, 2], 0);
  near(both.lift, (5 - 2) / 70);
  near(both.variance, (9 + 4 * 16 + 2 * 2 * .6 * 12) / 70 ** 2);
  near(both.z, 3 / Math.sqrt(9 + 64 + 28.8));
  near(combine(rating, [1, 0], 0).lift, .1);
  assert.deepEqual(combine(rating, [-1, 1], 0), {lift:0, variance:0, z:0}, 'no positive league mean');
  assert.equal(combine({...rating, error:[[0], [0]]}, [1, 0], 0).z, 0, 'no detectable effect');
  // Per game, against the mean of the teams, with ties sharing the better rank.
  const table = allowance({played:[2, 4, 1], total:[[[20, 40, 16]]]}, 0, [1]);
  assert.deepEqual(table.map(r => [r.v, r.rank, r.average, r.lift]), [[10, 2, 12, -16.666666667], [10, 2, 12, -16.666666667], [16, 1, 12, 33.333333333]]);
  assert.deepEqual(calls.map(([k]) => k), ['pts','reb','ast','pm','stl','blk','fp'], 'a Target is never about turnovers');
});

test('the chance of the better game matches a simulation of two games', () => {
  const rand = mulberry32(9), normals = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const factor = M => M.reduce((L, row, i) => { row.slice(0, i + 1).forEach((v, j) => {
    const s = v - sum(L[j]?.slice(0, j) ?? [], (x, k) => x * (L[i]?.[k] ?? 0));
    (L[i] ??= [])[j] = i === j ? Math.sqrt(Math.max(0, s)) : s / L[j][j]; }); return L; }, []);
  const g = 2, {mean, effect, error, together} = season.ratings[g], {line, spread} = season.typical[g], usual = sum(sleeper, (w, k) => w * line[k]);
  const swing = factor(spread), doubt = factor(together), average = sum(sleeper, (w, k) => w * mean[k]), draws = 60000;
  const draw = L => { const e = keys.map(normals); return L.map(row => sum(row, (v, k) => v * e[k])); };
  // A game's fantasy points: the typical line, moved by a drawn defensive effect, plus that night's swing.
  const night = d => { const e = draw(doubt), s = draw(swing);
    return sum(sleeper, (w, k) => w * (s[k] + (effect[k][d] + error[k][d] * e[k]) * usual / average)) + usual; };
  const order = teams.map((_, d) => d).sort((x, y) => combine(season.ratings[g], sleeper, y).lift - combine(season.ratings[g], sleeper, x).lift);
  for (const [a, b] of [[order[0], order[29]], [order[4], order[12]]]) {
    let better = 0;
    for (let i = 0; i < draws; i++) better += night(a) > night(b);
    const chance = pickChance(season.ratings[g], season.typical[g], sleeper, a, b);
    near(chance, better / draws, .01, 'chance');
    assert.ok(chance > .5);
    near(chance + pickChance(season.ratings[g], season.typical[g], sleeper, b, a), 1);
  }
});

test('a typical starter is the mean line, and his swing pools each player around his own average', () => {
  for (const [g, {line, spread}] of season.typical.entries()) {
    const own = usualStarter(season.rows, groups[g]);
    keys.forEach((_, i) => { near(line[i], own.line[i]); keys.forEach((_, j) => near(spread[i][j], own.spread[i][j], 1e-8)); });
  }
});

test('the order of the rows changes nothing, and the input is left alone', () => {
  const rows = shuffle(season.rows, mulberry32(3)), copy = structuredClone(rows), again = rated(rows);
  const output = ({forecasts, rows, results, ...rest}) => JSON.stringify([rest, [...forecasts]]);
  assert.equal(output(again), output(season));
  assert.deepEqual(rows, copy);
});

test('every mark has to hold by itself, and a claim has to be earned on two Mondays in a row', () => {
  const all = () => ({stats:[true,true,true,true], fp:[true,true,true,true], picks:true, targets:{stats:true, fp:true}}), target = () => ({n:50, gap:.05, se:.025, share:.15});
  for (const [change, miss] of [
    // Every figure exactly on its mark.
    [() => {}, () => {}],
    [x => { x.A.cells[0] = 22; }, on => { on.stats.fill(false); on.fp.fill(false); }],
    [x => { x.A.beaten[1] = 17; }, on => { on.stats[1] = on.fp[1] = false; }],
    [x => { x.A.ratio[2] = 1.0051; }, on => { on.fp[2] = false; }],
    [x => { x.B.n = 599; }, on => { on.picks = false; }],
    [x => { x.B.brier = .2501; }, on => { on.picks = false; }],
    [x => { x.B.calibration = .0501; }, on => { on.picks = false; }],
    [x => { x.C.stats.strict.n = 49; }, on => { on.targets.stats = false; }],
    [x => { Object.assign(x.C.stats.strict, {gap:.0499, se:.0249}); }, on => { on.targets.stats = false; }],
    [x => { x.C.stats.strict.se = .0251; }, on => { on.targets.stats = false; }],
    [x => { x.C.stats.strict.share = .1501; }, on => { on.targets.stats = false; }],
    [x => { x.C.fp.raw.n = 49; }, on => { on.targets.fp = false; }],
    // Top five of 30 is a limit of its own, and a rule that is not in use decides nothing.
    [x => { x.C.fp.raw.share = .9; x.C.stats.raw.n = x.C.fp.strict.n = 0; }, () => {}]
  ]) {
    const x = {A:{cells:[23, 28], ratio:[1.005, 1.005, 1.005, 1.005], beaten:[18, 18, 18, 18]}, B:{n:600, brier:.25, calibration:.05},
      C:{stats:{raw:target(), strict:target()}, fp:{raw:target(), strict:target()}}}, want = all();
    change(x);
    miss(want);
    assert.deepEqual(verdicts(x, {stats:'strict', fp:'raw'}), want, String(change));
    assert.deepEqual([both(want, all()), both(all(), want)], [want, want]);
  }
  // In the shorter season, pick chances and fantasy-point Targets pass for the first time on the last Monday.
  assert.deepEqual([early.previous, early.last].map(x => [x.pass.picks, x.pass.targets.fp]), [[false, false], [true, true]]);
  assert.deepEqual(early.on, {...early.last.pass, picks:false, targets:{stats:true, fp:false}});
});

test('the rule in use decides which Targets count, and strict Targets must also stay rare', () => {
  const strict = rateMatchups(season.rows, starters(season.rows), season.results, {stats:'strict', fp:'raw'});
  assert.deepEqual([strict.last.A, strict.last.B, strict.last.C], [season.last.A, season.last.B, season.last.C]);
  assert.deepEqual(strict.rule, {stats:'strict', fp:'raw'});
  // Real effects this large flag far more than 15% of the games.
  const {n, gap, se, share} = strict.last.C.stats.strict;
  assert.ok(n >= marks.results && gap >= marks.gap && gap >= 2 * se && share > marks.share);
  assert.deepEqual([strict.last.pass.targets, strict.on.targets], [{stats:false, fp:true}, {stats:false, fp:true}]);
});

test('the report card and the page model have their documented shape and fit their limits late in the season', () => {
  const late = rated(league({seed:8, days:174}), {warmupEnd:'2027-03-29'}), games = late.rows.length / 8;
  assert.equal(games, 1218);
  assert.equal(late.weeks.length, 2);
  const card = withRatings({...scorecard(late.results), cov:[games, games]}, late), model = matchupModel(late);
  assert.ok(JSON.stringify(card).length <= 3000, 'card '+JSON.stringify(card).length);
  assert.ok(JSON.stringify(model).length <= 15000, 'model '+JSON.stringify(model).length);
  for (const x of [card, model]) assert.deepEqual(JSON.parse(JSON.stringify(x)), x);
  assert.equal(card.v, 2);
  assert.deepEqual(card.base, ['lg','off','def','both','adj']);
  assert.deepEqual(Object.keys(card), ['v','warmupEnd','from','to','weeks','games','base','stats','mae','pick','target','cov','adjPick','checks']);
  for (const [i, g] of groups.entries()) {
    [...keys, 'fp'].forEach((k, s) => { assert.equal(card.mae[g][k].length, 5); near(card.mae[g][k][4], late.miss[i][s], .0005); });
    assert.equal(card.adjPick[g].length, 3);
  }
  assert.deepEqual(Object.keys(card.checks), ['marks','cells','ratio','beaten','picks','targets','rule','pass','on']);
  assert.equal(card.checks.picks[0], late.last.B.n);
  assert.deepEqual(card.checks.targets.fp.raw.length, 5);
  assert.deepEqual(Object.keys(model), ['v','through','tuned','rule','teams','stats','groups','on']);
  assert.deepEqual(Object.keys(model.groups.G), ['mean','effect','error','together','line','spread']);
  assert.equal(model.tuned, '2027-04-01');
  assert.deepEqual([model.teams, model.stats, Object.keys(model.groups)], [teams, keys, ['G','F','C']]);
  for (const [i, g] of Object.values(model.groups).entries()) {
    assert.deepEqual([g.mean.length, g.effect.length, g.effect[0].length, g.error[6].length, g.together.length, g.line.length, g.spread.length], [7, 7, 30, 30, 21, 7, 28]);
    // The raw allowances behind the labels are exact sums of the box scores. The page has them already.
    const own = late.rows.filter(r => r.g === groups[i]);
    keys.forEach((k, s) => assert.deepEqual(late.allowed.total[i][s], teams.map(t => sum(own.filter(r => r.def === t), r => r[k]))));
    assert.deepEqual(late.allowed.played, teams.map(t => own.filter(r => r.def === t).length));
  }
});

test('the numbers on the card never contradict its verdicts', () => {
  const read = ({marks:m, cells, ratio, beaten, picks:[n, brier, off], targets, rule}) => {
    const real = beaten.map(b => cells[0] >= m.cells * cells[1] && b >= m.beaten);
    const target = kind => { const [n, hit, usual, errors, share] = targets[kind][rule[kind]];
      return n >= m.results && +(hit - usual).toFixed(6) >= m.gap && errors >= m.errors && (rule[kind] === 'raw' || share <= m.share); };
    return {stats:real, fp:real.map((r, g) => r && ratio[g] <= m.margin), picks:n >= m.pairs && brier <= m.brier && off <= m.calibration, targets:{stats:target('stats'), fp:target('fp')}};
  };
  const strict = rateMatchups(season.rows, starters(season.rows), season.results, {stats:'strict', fp:'strict'});
  for (const x of [season, plain, strict]) assert.deepEqual(read(withRatings(scorecard(x.results ?? season.results), x).checks), x.last.pass);
  // A hair past each mark still reads as a miss, and exactly on it as a pass.
  const at = e => {
    const target = {n:50, hit:.6, usual:.55 + e, gap:.05 - e, se:.025, share:.15 + e};
    return withRatings(scorecard(season.results), {...season, rule:{stats:'strict', fp:'raw'}, last:{...season.last, A:{cells:[28, 28], ratio:[1.005 + e, 1, 1, 1], beaten:[19, 19, 19, 19]},
      B:{n:600, brier:.25 + e, calibration:.05, said:.5, right:.5}, C:{stats:{raw:target, strict:target}, fp:{raw:target, strict:target}}}}).checks;
  };
  assert.deepEqual(read(at(0)), {stats:[true,true,true,true], fp:[true,true,true,true], picks:true, targets:{stats:true, fp:true}});
  assert.deepEqual(read(at(1e-6)), {stats:[true,true,true,true], fp:[false,true,true,true], picks:false, targets:{stats:false, fp:false}});
});

test('anything incomplete throws, so that the build can pause the model', () => {
  const {rows, results} = early, lines = starters(rows), run = (r = rows, l = lines, x = results) => rateMatchups(r, l, x);
  assert.throws(() => run(rows.filter(r => r.off !== 'T07' && r.def !== 'T07')), /all 30 teams, not 29/);
  assert.throws(() => run(rows.slice(1)), /needs guard, forward, center and team rows/);
  assert.throws(() => run(rows.map((r, i) => i === 9 ? {...r, pts:null} : r)), /Invalid model row/);
  assert.throws(() => run(rows, [{...lines[0], g:'PG'}, ...lines]), /Invalid starter row/);
  assert.throws(() => run(rows, [{...lines[0], ast:NaN}, ...lines]), /Invalid starter row/);
  assert.throws(() => run(rows, lines.filter(r => r.g !== 'F')), /No typical starter for F/);
  assert.throws(() => run(rows, lines, walkForward(rows, {warmupEnd:'2026-11-23'})), /two complete test weeks/);
  assert.throws(() => run(rows, lines, {...results, rows:results.rows.map((r, i) => i ? r : {...r, id:'0'})}), /No adjusted forecast for game 0/);
  assert.throws(() => withRatings(scorecard(season.results), early), /cover different games/);
});

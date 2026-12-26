// The ratings solver against slower, independent ways of doing the same sums.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDesign, createSums, fit, lambdaGrid, offenseGrid, scaled, teamCount, tune, tuneDefense} from './ridge.mjs';
import {normal as chance} from './ratings.mjs';
import {mulberry32, shuffle} from './synthetic-league.mjs';

const T = teamCount, ids = Array.from({length:T}, (_, i) => i);
const near = (x, y, tolerance, why = '') => assert.ok(Math.abs(x - y) <= tolerance, why+' '+x+' vs '+y);
const sum = (list, f) => list.reduce((total, x, i) => total + f(x, i), 0);
const only = (a, d) => ({a, levels:[[d, 1]]});
// Box-Muller on a seeded generator.
function normals(seed) {
  const rand = mulberry32(seed);
  return () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}
// Each round, every team plays once: 15 games and 30 team-games.
function schedule(rounds, seed = 7) {
  const rand = mulberry32(seed), games = [];
  for (let r = 0; r < rounds; r++) {
    const order = shuffle(ids, rand);
    for (let i = 0; i < T; i += 2) games.push({o:order[i], d:order[i+1], h:-.5}, {o:order[i+1], d:order[i], h:.5});
  }
  return games;
}
// Results with known effects: offense variance 1/a and defense variance 1/d when the noise is 1.
function results(games, a, d, normal) {
  const offense = ids.map(() => normal() / Math.sqrt(a)), defense = ids.map(() => normal() / Math.sqrt(d));
  return {offense, defense, y:games.map(g => 100 + 2 * g.h + offense[g.o] + defense[g.d] + normal())};
}
// Plain Gaussian elimination with pivoting. b holds one or more columns. Returns the solution and log|A|.
function gauss(A, b) {
  const n = A.length, M = A.map((row, i) => [...row, ...b[i]]);
  let logdet = 0;
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[best][c])) best = r;
    [M[c], M[best]] = [M[best], M[c]];
    logdet += Math.log(Math.abs(M[c][c]));
    for (let r = 0; r < n; r++) if (r !== c && M[r][c]) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k < M[r].length; k++) M[r][k] -= f * M[c][k];
    }
  }
  return {x:M.map((row, i) => row.slice(n).map(v => v / row[i])), logdet};
}
const identity = n => Array.from({length:n}, (_, i) => Array.from({length:n}, (_, j) => +(i === j)));
// The whole system at once. Unknowns: mean, home, 30 offenses, 30 defenses. An infinite
// penalty removes a set of effects. σ² is the penalized sum of squares over n - 2, where n
// adds up the weights.
function dense(games, weights, y, a, d) {
  const kept = [0, 1, ...(a === Infinity ? [] : ids.map(i => 2 + i)), ...(d === Infinity ? [] : ids.map(i => 32 + i))];
  const columns = g => kept.map(k => k === 0 ? 1 : k === 1 ? g.h : +(k < 32 ? k - 2 === g.o : k - 32 === g.d));
  const A = kept.map(() => kept.map(() => 0)), b = kept.map(() => 0);
  games.forEach((g, i) => {
    const x = columns(g);
    x.forEach((v, p) => { if (v) { b[p] += weights[i] * v * y[i]; x.forEach((w, q) => { A[p][q] += weights[i] * v * w; }); } });
  });
  kept.forEach((k, p) => { if (k > 1) A[p][p] += k < 32 ? a : d; });
  const {x} = gauss(A, b.map((v, p) => [v, ...identity(kept.length)[p]])), part = k => kept.indexOf(k);
  const penalized = sum(games, (g, i) => weights[i] * (y[i] - sum(columns(g), (v, p) => v * x[p][0])) ** 2)
    + sum(kept, (k, p) => k > 1 ? (k < 32 ? a : d) * x[p][0] ** 2 : 0);
  const effect = k => kept.includes(k) ? x[part(k)][0] : 0;
  return {mean:effect(0), home:effect(1), offense:ids.map(i => effect(2 + i)), defense:ids.map(i => effect(32 + i)),
    variance:ids.map(i => d === Infinity ? 0 : x[part(32 + i)][1 + part(32 + i)] * penalized / (sum(weights, w => w) - 2))};
}
const same = (found, wanted, why) => ['mean', 'home', 'offense', 'defense', 'variance'].forEach(k =>
  [found[k]].flat().forEach((v, i) => near(v, [wanted[k]].flat()[i], 1e-8, why+' '+k)));

test('the reduced solver gives the same fit and standard errors as the full 62-unknown system', () => {
  const games = schedule(20), rand = mulberry32(11), weights = games.map(() => .2 + .8 * rand());
  const {y} = results(games, 10, 25, normals(12)), design = createDesign(games, weights), sums = createSums(games, weights, i => y[i]);
  const pairs = [[12, 30], [1, 1000], [800, 2], [Infinity, 40], [15, Infinity], [Infinity, Infinity]];
  const found = fit(design, pairs.map(() => sums), pairs.map(([a, d]) => only(a, d)), true);
  pairs.forEach(([a, d], i) => same(found[i], dense(games, weights, y, a, d), a+'/'+d));
  // Several levels: the average fit, and errors that also cover how far the levels disagree.
  const levels = [[4, .3], [40, .5], [Infinity, .2]], parts = levels.map(([d]) => dense(games, weights, y, 12, d));
  const mix = f => sum(levels, ([, w], i) => w * f(parts[i])), [mixed] = fit(design, [sums], [{a:12, levels}], true);
  same(mixed, {mean:mix(p => p.mean), home:mix(p => p.home), offense:ids.map(i => mix(p => p.offense[i])), defense:ids.map(i => mix(p => p.defense[i])),
    variance:ids.map(i => mix(p => p.variance[i] + p.defense[i] ** 2) - mix(p => p.defense[i]) ** 2)}, 'mixed');
  assert.equal(fit(design, [sums], [only(12, 30)])[0].variance, undefined, 'errors only on request');
});

test('tuning finds the same shrinkage as the restricted likelihood written out in full', () => {
  const games = schedule(5, 21), rand = mulberry32(22), weights = games.map(() => .4 + .6 * rand()), normal = normals(23);
  const grid = [2, 6, 20, 60, Infinity], design = createDesign(games, weights), n = sum(weights, w => w);
  const trials = Array.from({length:12}, (_, i) => results(games, [3, 12, 1e9][i % 3], [4, 25, 1e9][i % 2 + (i > 8)], normal).y);
  const slow = trials.map(() => new Map());
  for (const a of grid) for (const d of grid) {
    // V = noise + offense + defense covariance. REML = log|V| + log|X'V⁻¹X| + (n - 2) log(y'Py).
    const V = games.map((g, i) => games.map((x, j) => (i === j ? 1 / weights[i] : 0) + (g.o === x.o ? 1 / a : 0) + (g.d === x.d ? 1 / d : 0)));
    const {x:solved, logdet} = gauss(V, games.map((g, i) => [1, g.h, ...trials.map(y => y[i])]));
    const X = [() => 1, i => games[i].h], cross = X.map(x => X.map((_, q) => sum(games, (_, i) => x(i) * solved[i][q])));
    const det = cross[0][0] * cross[1][1] - cross[0][1] ** 2;
    trials.forEach((y, t) => {
      const u = X.map(x => sum(games, (_, i) => x(i) * solved[i][2 + t]));
      const beta = [(cross[1][1] * u[0] - cross[0][1] * u[1]) / det, (cross[0][0] * u[1] - cross[0][1] * u[0]) / det];
      const residual = sum(games, (_, i) => y[i] * solved[i][2 + t]) - beta[0] * u[0] - beta[1] * u[1];
      slow[t].set(a+'/'+d, logdet + Math.log(det) + (n - 2) * Math.log(residual));
    });
  }
  const sums = trials.map(y => createSums(games, weights, i => y[i])), found = tune(design, sums, grid, grid);
  found.forEach(({a, d, levels}, t) => {
    const low = Math.min(...slow[t].values());
    near(slow[t].get(a+'/'+d), low, 1e-9, 'trial '+t);
    // The prior is even over the size of the effects, 1/√d: each level stands for the sizes nearest to it.
    const size = grid.map(x => 1 / Math.sqrt(x)), span = grid.map((_, i) => (size[i - 1] ?? size[i]) - (size[i + 1] ?? size[i]));
    const weight = grid.map((x, i) => Math.exp((low - slow[t].get(a+'/'+x)) / 2) * span[i]), kept = weight.map(w => w >= Math.max(...weight) / 1000 ? w : 0);
    assert.deepEqual(levels.map(([x]) => x), grid.filter((_, i) => kept[i]));
    levels.forEach(([x, w]) => near(w, kept[grid.indexOf(x)] / sum(kept, v => v), 1e-9, 'level '+x));
  });
  assert.ok(new Set(found.map(({a, d}) => a+'/'+d)).size > 4, 'the trials should not all agree');
  // With each offense setting already chosen, the defense settings come from the same search.
  assert.deepEqual(tuneDefense(design, sums, found.map(({a}) => a), grid), found);
});

// A season to Christmas: 30 rounds of 30 team-games, and 240 made-up stats sharing it.
const season = schedule(30, 31), even = season.map(() => 1), truth = {a:12, d:36};
const made = (() => {
  const normal = normals(32), design = createDesign(season, even);
  const stats = Array.from({length:240}, () => results(season, truth.a, truth.d, normal));
  const sums = stats.map(({y}) => createSums(season, even, i => y[i]));
  return {design, stats, sums, tuned:tune(design, sums)};
})();

test('known shrinkage comes back within a factor of 1.5, and 80% ranges hold 75% to 85% of true effects', () => {
  const median = list => list.sort((x, y) => x - y)[list.length / 2];
  for (const name of ['a', 'd']) {
    const typical = median(made.tuned.map(x => x[name]));
    assert.ok(typical > truth[name] / 1.5 && typical < truth[name] * 1.5, name+' came back as '+typical);
  }
  const held = (shrinkage, stats, sums) => sum(fit(made.design, sums, shrinkage, true), (f, s) =>
    ids.filter(i => Math.abs(f.defense[i] - stats[s].defense[i]) <= 1.2815515655446004 * Math.sqrt(f.variance[i])).length) / stats.length / T;
  const share = held(made.tuned, made.stats, made.sums);
  assert.ok(share > .75 && share < .85, 'coverage '+share);
  // The reason for averaging: one best level alone is too sure of weak effects.
  const normal = normals(33), weak = Array.from({length:240}, () => results(season, truth.a, 120, normal));
  const sums = weak.map(({y}) => createSums(season, even, i => y[i])), tuned = tune(made.design, sums);
  const averaged = held(tuned, weak, sums), single = held(tuned.map(({a, d}) => only(a, d)), weak, sums);
  assert.ok(averaged > .75 && averaged < .85 && single < .7, 'weak effects '+averaged+' vs '+single);
});

test('a full season of fading weights does not make ratings look surer than they are', () => {
  // Constant weak effects, 82 games a team. The page fades games with a half-life of 25.
  const games = schedule(82, 51), normal = normals(52), fading = games.map((_, i) => .5 ** ((81 - Math.floor(i / T)) / 25));
  const stats = Array.from({length:200}, () => results(games, truth.a, 120, normal));
  const judge = weights => {
    const design = createDesign(games, weights), sums = stats.map(({y}) => createSums(games, weights, i => y[i])), sure = [];
    fit(design, sums, tune(design, sums), true).forEach((f, s) => f.defense.forEach((v, i) => {
      const said = chance(Math.abs(v) / Math.sqrt(f.variance[i]));
      if (said >= .9) sure.push({said:Math.min(.99, said), right:+(Math.sign(v) === Math.sign(stats[s].defense[i]))});
    }));
    return {n:sure.length, over:sum(sure, x => x.said - x.right) / sure.length};
  };
  // Weights that add up to the number of games claim more evidence than there is.
  const total = sum(fading, w => w), fair = judge(scaled(fading)), naive = judge(fading.map(w => w * games.length / total));
  assert.ok(fair.n > 100 && fair.over < .035, 'said minus right '+fair.over+' on '+fair.n);
  assert.ok(naive.n > 2 * fair.n && naive.over > .045, 'naive '+naive.over+' on '+naive.n);
  // Scaled weights add up to the number of equal games with the same evidence. Equal weights stay as they are.
  near(sum(scaled(fading), w => w), total ** 2 / sum(fading, w => w * w), 1e-9);
  assert.deepEqual(scaled([1, 1, 1]), [1, 1, 1]);
});

test('offenses that differ by more than one game of noise are not cut short', () => {
  const normal = normals(61), stats = Array.from({length:60}, () => results(season, .3, truth.d, normal));
  const levels = tune(made.design, stats.map(({y}) => createSums(season, even, i => y[i]))).map(({a}) => a).sort((x, y) => x - y);
  assert.ok(levels[30] > .2 && levels[30] < .45 && levels.at(-1) < 1 && levels[0] > offenseGrid[0], 'came back as '+levels[30]);
});

test('restricted likelihood agrees with the method of moments within 20%', () => {
  // Henderson's third method: what defenses explain on top of offenses, mean and home.
  const free = [0, 1, ...ids.slice(1).map(i => 2 + i)], full = [...free, ...ids.slice(1).map(i => 32 + i)];
  const value = (g, k) => k === 0 ? 1 : k === 1 ? g.h : +(k < 32 ? k - 2 === g.o : k - 32 === g.d);
  const cross = (p, q) => p.map(a => q.map(b => sum(season, g => value(g, a) * value(g, b))));
  const explained = columns => {
    const right = columns.map(k => made.stats.map(({y}) => sum(season, (g, i) => value(g, k) * y[i])));
    const {x} = gauss(cross(columns, columns), right);
    return made.stats.map((_, s) => sum(columns, (_, p) => x[p][s] * right[p][s]));
  };
  const own = cross(free, ids.map(i => 32 + i)), {x:shared} = gauss(cross(free, free), own);
  const trace = sum(ids, j => season.filter(g => g.d === j).length - sum(free, (_, p) => own[p][j] * shared[p][j]));
  const small = explained(free), large = explained(full), n = season.length;
  const fits = fit(made.design, made.sums, made.tuned.map(({a, d}) => only(a, d)));
  let moments = 0, likelihood = 0;
  made.stats.forEach(({y}, s) => {
    const noise = (sum(y, v => v * v) - large[s]) / (n - full.length);
    moments += (large[s] - small[s] - (T - 1) * noise) / trace;
    // σ²/d, from the penalized sum of squares at the tuned pair.
    const {a, d} = made.tuned[s], f = fits[s];
    likelihood += (sum(season, (g, i) => (y[i] - f.mean - f.home * g.h - f.offense[g.o] - f.defense[g.d]) ** 2)
      + (a === Infinity ? 0 : a * sum(f.offense, v => v * v)) + (d === Infinity ? 0 : d * sum(f.defense, v => v * v))) / (n - 2) / d;
  });
  near(likelihood / moments, 1, .2, 'defense variance');
  near(moments / made.stats.length, 1 / truth.d, .15 / truth.d, 'the moments themselves');
});

test('with no real effects the ratings stay near zero, and a schedule or result that cannot be rated throws', () => {
  const normal = normals(41), quiet = Array.from({length:40}, () => results(season, 12, Infinity, normal).y);
  const sums = quiet.map(y => createSums(season, even, i => y[i])), tuned = tune(made.design, sums), fits = fit(made.design, sums, tuned, true);
  tuned.forEach(({levels}) => {
    near(sum(levels, ([, w]) => w), 1, 1e-12, 'weights');
    assert.equal(levels.at(-1)[0], Infinity, 'no effect stays possible');
  });
  const effects = fits.flatMap(f => f.defense.map((v, i) => ({v, z:v / Math.sqrt(f.variance[i])})));
  assert.ok(Math.sqrt(sum(effects, e => e.v ** 2) / effects.length) < .06, 'typical size against a noise of 1');
  assert.ok(effects.filter(e => Math.abs(e.z) >= 1.2815515655446004).length <= effects.length * .02, 'false alarms');
  // Defenses: 40 steps from 1 to 1,000 games of prior evidence, then no effect at all. Offenses start at 0.01.
  assert.deepEqual([lambdaGrid.length, lambdaGrid[0], +lambdaGrid[39].toFixed(6), lambdaGrid[40]], [41, 1, 1000, Infinity]);
  assert.deepEqual([offenseGrid.length, offenseGrid.slice(26)], [67, [...lambdaGrid]]);
  near(offenseGrid[0], .01, 1e-12);
  // Every game at home leaves nothing to separate home court from the mean.
  const home = season.map(g => ({...g, h:.5}));
  assert.throws(() => tune(createDesign(home, even), [createSums(home, even, i => i % 7)]), /cannot separate/);
  assert.throws(() => tune(made.design, [createSums(season, even, () => 0)]), /No shrinkage fits/);
});

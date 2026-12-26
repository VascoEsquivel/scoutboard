// Ridge regression with two sets of team effects, for the opponent-adjusted ratings:
//   y = mean + home * (±½) + offense[team] + defense[team] + noise.
// Offense and defense effects are random, with variances σ²/a and σ²/d, so a and d
// read as "games of prior evidence". A game of weight w counts as w games.
// Every stat shares one schedule, so the heavy work is done once for all of them:
// eliminate the offenses (a diagonal block), then mean and home, and turn the 30
// defenses that are left into a tridiagonal system. Trying another d is then cheap.
// Pure and deterministic: no files, network, clock or randomness.
export const teamCount = 30;
const T = teamCount, R = T + 2, MEAN = T, HOME = T + 1;
// 1 to 1,000 games in 40 even log steps. Infinity means no effect at all.
export const lambdaGrid = Object.freeze([...Array.from({length:40}, (_, i) => 10 ** (3 * i / 39)), Infinity]);
// Offenses can differ by more than one game's noise, so their levels start at 0.01 games.
export const offenseGrid = Object.freeze([...Array.from({length:26}, (_, i) => 10 ** (3 * (i - 26) / 39)), ...lambdaGrid]);

// Uneven weights hold less evidence than their games do. Scaled, they add up to the number
// of equal games that would pin down an average as well. Without this, a long season of
// fading weights makes the noise look small and every rating too certain.
export function scaled(weights) {
  let total = 0, square = 0;
  for (const w of weights) { total += w; square += w * w; }
  return weights.map(w => w * total / square);
}

// games: [{o, d, h}] with team indexes 0-29 and h = +½ at home or -½ away.
export function createDesign(games, weights) {
  const own = new Float64Array(T), cross = new Float64Array(T * R), rest = new Float64Array(R * R);
  let n = 0;
  games.forEach(({o, d, h}, i) => {
    const w = weights[i], at = [d, MEAN, HOME], x = [1, 1, h];
    n += w;
    own[o] += w;
    for (let a = 0; a < 3; a++) {
      cross[o * R + at[a]] += w * x[a];
      for (let b = 0; b < 3; b++) rest[at[a] * R + at[b]] += w * x[a] * x[b];
    }
  });
  return {own, cross, rest, n};
}

// Weighted sums of one stat, in the same layout. value(i) is game i's result.
export function createSums(games, weights, value) {
  const own = new Float64Array(T), rest = new Float64Array(R);
  let square = 0;
  games.forEach(({o, d, h}, i) => {
    const y = value(i), wy = weights[i] * y;
    own[o] += wy;
    rest[d] += wy;
    rest[MEAN] += wy;
    rest[HOME] += wy * h;
    square += wy * y;
  });
  return {own, rest, square};
}

// The defenses' own system for one a: (tridiagonal + d) z = u for each stat. finish()
// turns a solution z back into the four parts of the fit.
function reduce({own, cross, rest}, a, sums) {
  const S = rest.slice(), inverse = new Float64Array(T);
  let logdet = 0;
  if (a !== Infinity) for (let o = 0; o < T; o++) {
    const e = inverse[o] = 1 / (own[o] + a), row = o * R;
    logdet -= Math.log(e * a);
    for (let i = 0; i < R; i++) {
      const c = cross[row + i] * e;
      if (c) for (let j = 0; j <= i; j++) S[i * R + j] -= c * cross[row + j];
    }
  }
  const mm = S[MEAN * R + MEAN], hm = S[HOME * R + MEAN], hh = S[HOME * R + HOME], det = mm * hh - hm * hm;
  if (!(det > 0)) throw new Error('The schedule cannot separate the ratings');
  const lean = (m, h) => [(hh * m - hm * h) / det, (mm * h - hm * m) / det];
  const share = Array.from({length:T}, (_, i) => lean(S[MEAN * R + i], S[HOME * R + i])), M = new Float64Array(T * T);
  for (let i = 0; i < T; i++) for (let j = 0; j <= i; j++)
    M[i * T + j] = M[j * T + i] = S[i * R + j] - share[i][0] * S[MEAN * R + j] - share[i][1] * S[HOME * R + j];
  const {diagonal, beside, turn, restore} = tridiagonal(M);
  const sides = sums.map(s => {
    const r = s.rest.slice();
    let unexplained = s.square;
    for (let o = 0; o < T; o++) {
      const e = inverse[o] * s.own[o];
      unexplained -= e * s.own[o];
      if (e) for (let i = 0; i < R; i++) r[i] -= e * cross[o * R + i];
    }
    const [m, h] = lean(r[MEAN], r[HOME]);
    return {u:turn(share.map((c, i) => r[i] - c[0] * r[MEAN] - c[1] * r[HOME])), unexplained:unexplained - m * r[MEAN] - h * r[HOME],
      finish(z) {
        const defense = restore([...z]), mean = share.reduce((v, c, i) => v - c[0] * defense[i], m), home = share.reduce((v, c, i) => v - c[1] * defense[i], h);
        const all = [...defense, mean, home];
        return {mean, home, offense:Array.from(inverse, (e, o) => e * all.reduce((v, x, i) => v - cross[o * R + i] * x, s.own[o])), defense};
      }};
  });
  return {diagonal, beside, turn, sides, logdet:logdet + Math.log(det)};
}
// Householder reflections: M = Q (tridiagonal) Q'. turn(u) = Q'u and restore(z) = Qz, in place.
function tridiagonal(M) {
  const reflections = [], beside = new Float64Array(T), p = new Float64Array(T);
  for (let k = 0; k < T - 2; k++) {
    const v = new Float64Array(T);
    let norm = 0, length = 0, along = 0;
    for (let i = k + 1; i < T; i++) norm += (v[i] = M[i * T + k]) ** 2;
    if (!norm) continue;
    beside[k + 1] = v[k + 1] > 0 ? -Math.sqrt(norm) : Math.sqrt(norm);
    v[k + 1] -= beside[k + 1];
    for (let i = k + 1; i < T; i++) length += v[i] * v[i];
    for (let i = k + 1; i < T; i++) {
      let s = 0;
      for (let j = k + 1; j < T; j++) s += M[i * T + j] * v[j];
      p[i] = 2 * s / length;
      along += p[i] * v[i];
    }
    for (let i = k + 1; i < T; i++) p[i] -= along / length * v[i];
    for (let i = k + 1; i < T; i++) for (let j = k + 1; j < T; j++) M[i * T + j] -= v[i] * p[j] + p[i] * v[j];
    reflections.push({k, v, scale:2 / length});
  }
  beside[T - 1] = M[(T - 1) * T + T - 2];
  const reflect = (u, {k, v, scale}) => {
    let s = 0;
    for (let i = k + 1; i < T; i++) s += v[i] * u[i];
    for (let i = k + 1; i < T; i++) u[i] -= scale * s * v[i];
    return u;
  };
  return {diagonal:Float64Array.from({length:T}, (_, i) => M[i * T + i]), beside,
    turn:u => reflections.reduce(reflect, u), restore:z => reflections.reduceRight(reflect, z)};
}
// Splits tridiagonal + d into L D L'. Fills D (pivot) and L (ratio), and returns log|D| - 30 log d.
function split({diagonal, beside}, d, pivot, ratio) {
  let size = 0;
  for (let i = 0; i < T; i++) {
    ratio[i] = i && beside[i] / pivot[i - 1];
    pivot[i] = diagonal[i] + d - ratio[i] * beside[i];
    size += Math.log(pivot[i] / d);
  }
  return size;
}

// Restricted maximum likelihood on the grid, with σ² profiled out. For each set of
// sums: the best a and d, where ties keep the smaller a, then the smaller d, and
// levels = [[d, weight], ...], how plausible each d is beside that a. Treating one d as
// certain overstates weak effects, so fit() averages over the levels.
export function tune(design, sums, grid = lambdaGrid, offenses = offenseGrid) {
  return search(design, sums, offenses, () => true, grid);
}
// The same, with each a already chosen.
export function tuneDefense(design, sums, chosen, grid = lambdaGrid) {
  return search(design, sums, [...new Set(chosen)], (i, a) => chosen[i] === a, grid);
}
function search(design, sums, offenses, wants, grid) {
  const best = new Float64Array(sums.length).fill(Infinity), found = [];
  const pivot = new Float64Array(T), ratio = new Float64Array(T);
  for (const a of offenses) {
    const which = [...sums.keys()].filter(i => wants(i, a)), system = reduce(design, a, which.map(i => sums[i]));
    const values = which.map(() => new Float64Array(grid.length));
    grid.forEach((d, g) => {
      const size = system.logdet + (d === Infinity ? 0 : split(system, d, pivot, ratio));
      system.sides.forEach(({u, unexplained}, n) => {
        let residual = unexplained;
        if (d !== Infinity) for (let j = 0, y = 0; j < T; j++) {
          y = u[j] - ratio[j] * y;
          residual -= y * y / pivot[j];
        }
        values[n][g] = (design.n - 2) * Math.log(residual) + size;
      });
    });
    which.forEach((i, n) => {
      const low = Math.min(...values[n]);
      if (!(low < best[i])) return;
      best[i] = low;
      found[i] = {a, d:grid[values[n].indexOf(low)], levels:plausible(values[n], low, grid)};
    });
  }
  if (!best.every(Number.isFinite)) throw new Error('No shrinkage fits these results');
  return found;
}
// Likelihood times a prior that is even over the size of the effects, 1/√d (the trapezoid
// rule, down to no effect at all). Levels under a thousandth of the top weight are dropped.
function plausible(values, low, grid) {
  const size = g => 1 / Math.sqrt(grid[Math.max(0, Math.min(g, grid.length - 1))]);
  const weights = grid.map((_, g) => Math.exp((low - values[g]) / 2) * (size(g - 1) - size(g + 1))), top = Math.max(...weights);
  const kept = weights.map(w => w >= top / 1000 ? w : 0), total = kept.reduce((x, y) => x + y);
  return grid.flatMap((d, g) => kept[g] ? [[d, kept[g] / total]] : []);
}

// Each stat's effects, averaged over its levels. shrinkage[i] = {a, levels}. With errors,
// variance holds each defense's squared standard error. It covers the doubt within a
// level and how far the levels disagree.
export function fit(design, sums, shrinkage, errors = false) {
  const out = [], pivot = new Float64Array(T), ratio = new Float64Array(T);
  for (const a of new Set(shrinkage.map(x => x.a))) {
    const which = [...sums.keys()].filter(i => shrinkage[i].a === a), system = reduce(design, a, which.map(i => sums[i]));
    const units = errors ? Array.from({length:T}, (_, j) => system.turn(Array.from({length:T}, (_, i) => +(i === j)))) : [];
    which.forEach((i, n) => {
      const {u, unexplained, finish} = system.sides[n], total = new Float64Array(T), square = new Float64Array(T);
      for (const [d, w] of shrinkage[i].levels) {
        if (d === Infinity) continue; // Every effect is zero there.
        split(system, d, pivot, ratio);
        const z = new Float64Array(T);
        let residual = unexplained;
        for (let j = 0; j < T; j++) {
          z[j] = u[j] - (j && ratio[j] * z[j - 1]);
          residual -= z[j] * z[j] / pivot[j];
        }
        for (let j = T - 1; j >= 0; j--) {
          z[j] = z[j] / pivot[j] - (j < T - 1 ? ratio[j + 1] * z[j + 1] : 0);
          total[j] += w * z[j];
        }
        units.forEach((q, defense) => {
          let effect = 0, variance = 0;
          for (let j = 0, y = 0; j < T; j++) {
            y = q[j] - ratio[j] * y;
            variance += y * y / pivot[j];
            effect += q[j] * z[j];
          }
          square[defense] += w * (variance * residual / (design.n - 2) + effect * effect);
        });
      }
      out[i] = finish(total);
      if (errors) out[i].variance = out[i].defense.map((v, j) => Math.max(0, square[j] - v * v));
    });
  }
  return out;
}

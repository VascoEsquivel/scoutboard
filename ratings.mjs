// Opponent-adjusted ratings for guards, forwards, centers and whole teams. Each is
// replayed over the report card's test weeks and has to pass its checks before the
// page may use it. Pure and deterministic: no files, network or clock, and the only
// random numbers come from a fixed seed. Input = groupRows() and starterRows() from
// player-log.mjs, and walkForward() from model.mjs.
import {createDesign, createSums, fit, scaled, teamCount, tune, tuneDefense} from './ridge.mjs';
import {dayNumber, isoDate, pickAccuracy, readRows, round} from './model.mjs';

const stats = ['pts','reb','ast','pm','stl','blk','tov'];
const groups = ['G','F','C','TEAM'], positions = groups.slice(0, 3);
// Sleeper's default points scoring, in the order of stats.
const sleeper = [.5, 1, 1, .5, 2, 2, -1];
const FP = stats.length;
// What a Target can be about: each stat alone, or fantasy points. Never turnovers.
const calls = [...stats.map((k, s) => [k, stats.map((_, i) => +(i === s))]).filter(([k]) => k !== 'tov'), ['fp', sleeper]];

// A game counts half as much after its two teams have played 25 more games each.
const halfLife = 25;
// The pass marks. DATA.md explains each one.
export const marks = Object.freeze({
  cells:.8, margin:1.005, shuffles:19, beaten:18, // A: the ratings themselves
  brier:.25, calibration:.05, pairs:600,          // B: the chance that a pick is right
  gap:.05, errors:2, results:50, share:.15        // C: calling a matchup a Target
});
// Which rule names the Targets, for single stats and for fantasy points. 'raw' is the
// page's long-standing rule on unadjusted allowances (top five, and 5% over the mean) with
// an adjusted gap in the same direction. 'strict' asks the adjusted rating for 5% and at
// least 90% likely real. Both are scored.
export const targetRule = Object.freeze({stats:'raw', fp:'raw'});
// "At least 90% likely real" and "at least 75%", as standard normal quantiles.
const sure = 1.2815515655446004, likely = .6744897501960817;

const sum = (list, f) => list.reduce((total, x, i) => total + f(x, i), 0);
const sumOf = (n, f) => { let total = 0; for (let i = 0; i < n; i++) total += f(i); return total; };
// Normal distribution function (Abramowitz and Stegun 26.2.17, error below 1e-7).
export function normal(z) {
  const t = 1 / (1 + .2316419 * Math.abs(z)), density = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
  const tail = density * t * (.319381530 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - tail : tail;
}

// One entry per team-game in date order: teams as indexes, y[group][stat].
function teamGames(rows) {
  const list = readRows(rows), codes = [...new Set(list.flatMap(r => [r.off, r.def]))].sort();
  if (codes.length !== teamCount) throw new Error('Ratings need all 30 teams, not '+codes.length);
  const index = new Map(codes.map((code, i) => [code, i])), games = [];
  for (let i = 0; i < list.length; i += groups.length) {
    const lines = list.slice(i, i + groups.length), {id, day, off, def, home} = lines[0];
    if (lines.length !== groups.length || (home !== 0 && home !== 1) ||
        lines.some((r, g) => r.group !== g || r.id !== id || r.off !== off || r.home !== home))
      throw new Error('Game '+id+' needs guard, forward, center and team rows for '+off);
    games.push({id, day, off, o:index.get(off), d:index.get(def), h:home - .5, y:lines.map(r => r.y)});
  }
  return {codes, index, games};
}
// Games are in date order, so everything before a day is a prefix.
const before = (games, day) => {
  const end = games.findIndex(g => g.day >= day);
  return end < 0 ? games : games.slice(0, end);
};
function recency(games) {
  const later = new Int32Array(teamCount), weights = new Float64Array(games.length);
  for (let i = games.length - 1, j; i >= 0; i = j) {
    for (j = i; j >= 0 && games[j].day === games[i].day; j--)
      weights[j] = .5 ** ((later[games[j].o] + later[games[j].d]) / 2 / halfLife);
    for (let k = j + 1; k <= i; k++) later[games[k].o]++;
  }
  return scaled(weights);
}

// Results before one day, ready to fit. Cells run group by group, stat by stat.
const cells = groups.flatMap((_, g) => stats.map((_, s) => [g, s]));
function prepare(games) {
  if (!games.length) throw new Error('No earlier games to rate from');
  const weights = recency(games), design = createDesign(games, weights);
  return {games, weights, design, sums:cells.map(([g, s]) => createSums(games, weights, i => games[i].y[g][s]))};
}
const cell = (g, s) => g * stats.length + s;
const predict = (f, game) => f.mean + f.home * game.h + f.offense[game.o] + f.defense[game.d];

// Each group's ratings: league mean, effect and standard error per stat and defense,
// and how the seven stats' unexplained parts move together within a team-game.
function rate({games, weights}, fits) {
  return groups.map((_, g) => {
    const own = stats.map((_, s) => fits[cell(g, s)]);
    const noise = own.map((f, s) => games.map(game => game.y[g][s] - predict(f, game)));
    const cross = (a, b) => sumOf(games.length, i => weights[i] * a[i] * b[i]);
    return {mean:own.map(f => f.mean), effect:own.map(f => f.defense),
      error:own.map(f => f.variance.map(Math.sqrt)),
      together:noise.map((a, k) => noise.map((b, l) => k === l ? 1 : cross(a, b) / Math.sqrt(cross(a, a) * cross(b, b)) || 0))};
  });
}
// One defense's effect on any weighted sum of the stats: the lift over the league
// mean as a fraction, its variance, and z = effect / standard error.
export function combine({mean, effect, error, together}, weights, defense) {
  const n = weights.length, average = sumOf(n, k => weights[k] * mean[k]);
  if (!(average > 0)) return {lift:0, variance:0, z:0};
  const delta = sumOf(n, k => weights[k] * effect[k][defense]);
  const variance = sumOf(n, k => weights[k] && sumOf(n, l =>
    weights[k] * weights[l] * together[k][l] * error[k][defense] * error[l][defense]));
  return {lift:delta / average, variance:variance / average ** 2, z:variance > 0 ? delta / Math.sqrt(variance) : 0};
}
export function strictTier({lift, z}) {
  return z >= sure && lift >= .05 ? 'Target' : z >= likely && lift >= .02 ? 'Watch'
    : z <= -sure && lift <= -.05 ? 'Tough' : 'Neutral';
}

// What every defense has allowed, unadjusted: games played, and totals by group and stat.
function allowances(games) {
  const played = Array(teamCount).fill(0), total = positions.map(() => stats.map(() => Array(teamCount).fill(0)));
  for (const {d, y} of games) {
    played[d]++;
    total.forEach((rows, g) => rows.forEach((row, s) => { row[d] += y[g][s]; }));
  }
  return {played, total};
}
// One group's allowance per game, its rank (1 = most) and its gap over the mean of the
// 30 teams in percent. Rounding only drops floating-point noise, so equal rates tie.
export function allowance({played, total}, g, weights) {
  const each = played.map((n, d) => +(sumOf(weights.length, k => weights[k] * total[g][k][d]) / n).toFixed(10));
  const average = sum(each, v => v) / each.length;
  return each.map(v => ({v, average, lift:+(100 * (v - average) / average).toFixed(9), rank:1 + each.filter(x => x > v).length}));
}
// The adjusted lift has to read at least 0.1% the same way, so that no label contradicts
// the number beside it.
export function rawTier({rank, lift}, adjusted) {
  const more = adjusted >= .001, less = adjusted <= -.001;
  return more && rank <= 5 && lift >= 5 ? 'Target' : more && rank <= 10 && lift >= 2 ? 'Watch'
    : less && rank >= 21 && lift <= -5 ? 'Tough' : 'Neutral';
}

// A typical starter at each position before one day: the mean line, and how one
// player's stats vary and move together from game to game.
function starters(lines) {
  return positions.map((_, g) => {
    const own = lines.filter(r => r.g === g), players = new Map();
    for (const r of own) players.set(r.player, [...players.get(r.player) ?? [], r.y]);
    const spread = stats.map(() => stats.map(() => 0));
    for (const games of players.values()) {
      const usual = stats.map((_, k) => sum(games, y => y[k]) / games.length);
      for (const y of games) stats.forEach((_, k) => stats.forEach((_, l) => { spread[k][l] += (y[k] - usual[k]) * (y[l] - usual[l]); }));
    }
    const freedom = own.length - players.size;
    if (freedom < 1) throw new Error('No typical starter for '+positions[g]);
    return {line:stats.map((_, k) => sum(own, r => r.y[k]) / own.length), spread:spread.map(row => row.map(v => v / freedom))};
  });
}
// The chance that a typical starter does better against defense a than against b.
export function pickChance(rating, {line, spread}, weights, a, b) {
  const n = weights.length, usual = sumOf(n, k => weights[k] * line[k]);
  const swing = sumOf(n, k => sumOf(n, l => weights[k] * weights[l] * spread[k][l]));
  const [first, second] = [a, b].map(d => combine(rating, weights, d));
  return normal(usual * (first.lift - second.lift) /
    Math.sqrt(2 * swing + usual ** 2 * (first.variance + second.variance)));
}

function generator(seed) { // mulberry32
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
// A placebo: the same season with each date's defenses dealt out at random. Every date has
// a generator of its own, so a new game never changes an earlier deal.
function shuffled(games, season) {
  const out = games.slice();
  for (let i = 0, j = 0; i < out.length; i = j) {
    while (j < out.length && out[j].day === out[i].day) j++;
    const dealt = games.slice(i, j).map(g => g.d), random = generator(Math.imul(season + 1, 0x9E3779B1) ^ out[i].day);
    for (let k = dealt.length - 1; k > 0; k--) {
      const n = Math.floor(random() * (k + 1));
      [dealt[k], dealt[n]] = [dealt[n], dealt[k]];
    }
    for (let k = i; k < j; k++) out[k] = {...games[k], d:dealt[k - i]};
  }
  return out;
}

// Rate every test week from earlier games only. Shrinkage is tuned at the end of the
// warm-up and again at each month start, never on the week being tested. A placebo
// keeps the real season's offense settings and tunes its own defense settings.
function replay(games, weeks, start, real) {
  const tuned = new Map();
  const settings = day => {
    const month = dayNumber(isoDate(day).slice(0, 8)+'01'), at = Math.max(start, month);
    if (!tuned.has(at)) {
      const {design, sums} = prepare(before(games, at));
      tuned.set(at, real ? tuneDefense(design, sums, real.settings(day).shrinkage.map(x => x.a)) : tune(design, sums));
    }
    return {at, shrinkage:tuned.get(at)};
  };
  const rated = weeks.map(monday => {
    const known = prepare(before(games, monday)), fits = fit(known.design, known.sums, settings(monday).shrinkage, !real);
    const played = games.filter(g => g.day >= monday && g.day < monday + 7);
    // Sums of absolute misses: [group][stat], with fantasy points last.
    const miss = groups.map(() => new Float64Array(FP + 1)), forecasts = new Map();
    for (const game of played) groups.forEach((_, g) => {
      const p = stats.map((_, s) => predict(fits[cell(g, s)], game));
      p.push(sum(p, (v, s) => sleeper[s] * v));
      p.forEach((v, s) => { miss[g][s] += Math.abs(game.y[g][s] - v); });
      if (!real) forecasts.set([game.id, groups[g], game.off].join('/'), p);
    });
    return {monday, miss, n:played.length, ...(real ? {} : {ratings:rate(known, fits), forecasts})};
  });
  return {settings, rated};
}

// Mean gap between one rule's Targets and other games of the same position and stat. The
// standard error counts the other games' uncertainty too and lets results against one defense
// move together. With few defenses that can come out too small, so it is never less than
// the error of independent results.
function targetGap(results, rule) {
  const other = new Map(), key = r => r.g+'/'+r.k;
  for (const r of results) if (!r[rule]) {
    const box = other.get(key(r)) ?? other.set(key(r), {n:0, hits:0, targets:0}).get(key(r));
    box.n++;
    box.hits += r.hit;
  }
  const targets = results.filter(r => r[rule] && other.has(key(r))), n = targets.length;
  if (!n) return {n, share:0, hit:null, usual:null, gap:null, se:null};
  for (const r of targets) other.get(key(r)).targets++;
  const rateOf = r => other.get(key(r)).hits / other.get(key(r)).n;
  const hit = sum(targets, r => r.hit) / n, usual = sum(targets, rateOf) / n, gap = hit - usual, clusters = new Map();
  let alone = 0;
  const add = (r, v) => { alone += v * v; clusters.set(r.d, (clusters.get(r.d) ?? 0) + v); };
  for (const r of targets) add(r, r.hit - rateOf(r) - gap);
  for (const r of results) if (!r[rule]) add(r, -other.get(key(r)).targets / other.get(key(r)).n * (r.hit - rateOf(r)));
  return {n, share:n / results.length, hit, usual, gap, se:Math.sqrt(Math.max(alone, sum([...clusters.values()], v => v * v))) / n};
}

// Which claims the figures of the three checks have earned. Every mark has to hold on its own.
export function verdicts({A, B, C}, rule) {
  const real = A.beaten.map(n => A.cells[0] >= marks.cells * A.cells[1] && n >= marks.beaten);
  const earned = kind => {
    const {n, gap, se, share} = C[kind][rule[kind]];
    return n >= marks.results && gap >= marks.gap && gap >= marks.errors * se && (rule[kind] === 'raw' || share <= marks.share);
  };
  return {stats:real, fp:real.map((ok, g) => ok && A.ratio[g] <= marks.margin),
    picks:B.n >= marks.pairs && B.brier <= marks.brier && B.calibration <= marks.calibration,
    targets:{stats:earned('stats'), fp:earned('fp')}};
}
// A claim has to be earned on two Mondays in a row. One miss switches it off.
export const both = (x, y) => Array.isArray(x) ? x.map((v, i) => both(v, y[i])) : typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).map(k => [k, both(x[k], y[k])])) : x && y;

// All three checks on the first `count` test weeks.
function check({rated, placebos, base, pairs, results, rule}, count) {
  const weeks = [...Array(count).keys()], n = sum(weeks, w => rated[w].n);
  const mean = (list, g, s) => sum(weeks, w => list[w].miss[g][s]) / n;
  const against = (g, s, b) => sum(weeks, w => base[w][g][s][b]) / n;
  // A. The offense's own average is base 0 and the raw defense allowance base 1.
  const wins = cells.filter(([g, s]) => mean(rated, g, s) <= against(g, s, 1)).length;
  const index = (list, g) => sum(stats, (_, s) => mean(list, g, s) / against(g, s, 0)) / stats.length;
  const A = {cells:[wins, cells.length],
    ratio:groups.map((_, g) => mean(rated, g, FP) / Math.min(against(g, FP, 0), against(g, FP, 1))),
    beaten:groups.map((_, g) => placebos.filter(p => index(rated, g) < index(p, g)).length)};
  // B. Pairs of one starter's games in one week. Equal results are left out, as on the card.
  const own = pairs.filter(p => p.week < count), B = {n:own.length, brier:null, calibration:null, right:null, said:null};
  if (own.length) {
    B.brier = sum(own, p => (p.chance - p.right) ** 2) / own.length;
    B.said = sum(own, p => p.chance) / own.length;
    B.right = sum(own, p => p.right) / own.length;
    B.calibration = sum([[.5, .55], [.55, .6], [.6, 1.01]], ([from, to]) =>
      Math.abs(sum(own.filter(p => p.chance >= from && p.chance < to), p => p.chance - p.right))) / own.length;
  }
  // C. Fantasy points and the six counting stats are judged separately. The rule in use
  // has to pass. Top five of 30 is a limit of its own, so only 'strict' has a share mark.
  const seen = results.filter(r => r.week < count), rules = list => ({raw:targetGap(list, 'raw'), strict:targetGap(list, 'strict')});
  const C = {stats:rules(seen.filter(r => r.k !== 'fp')), fp:rules(seen.filter(r => r.k === 'fp'))};
  return {A, B, C, pass:verdicts({A, B, C}, rule)};
}

// results = walkForward(rows, ...). Returns the forecasts for the report card, the
// checks, each test week's ratings and those the page would show the day after `through`.
export function rateMatchups(rows, lines, results, rule = targetRule) {
  const {codes, index, games} = teamGames(rows), start = dayNumber(results.warmupEnd), end = dayNumber(results.through);
  const weeks = [...new Set(results.rows.map(r => dayNumber(r.week)))].sort((x, y) => x - y);
  if (weeks.length < 2) throw new Error('Ratings need two complete test weeks');
  const starts = lines.map(r => {
    const day = dayNumber(r.date), g = positions.indexOf(r.g), y = stats.map(k => r[k]);
    if (!Number.isFinite(day) || g < 0 || !index.has(r.off) || !index.has(r.def) || !y.every(Number.isFinite))
      throw new Error('Invalid starter row');
    return {day, g, player:String(r.player), d:index.get(r.def), y, fp:sum(y, (v, s) => sleeper[s] * v)};
  }).sort((a, b) => a.day - b.day || (a.player < b.player ? -1 : +(a.player > b.player)));
  const real = replay(games, weeks, start), {rated} = real;
  const placebos = Array.from({length:marks.shuffles}, (_, i) => replay(shuffled(games, i), weeks, start, real).rated);

  const base = weeks.map(() => groups.map(() => Array.from({length:FP + 1}, () => [0, 0]))), judged = [], forecasts = new Map();
  const flagged = rated.map(({monday, ratings}) => {
    const known = allowances(before(games, monday));
    return positions.map((_, g) => calls.map(([, w]) => {
      const raw = allowance(known, g, w);
      return codes.map((_, d) => {
        const own = combine(ratings[g], w, d);
        return {raw:rawTier(raw[d], own.lift) === 'Target', strict:strictTier(own) === 'Target'};
      });
    }));
  });
  for (const w of rated) for (const [key, p] of w.forecasts) forecasts.set(key, p);
  for (const r of results.rows) {
    const week = weeks.indexOf(dayNumber(r.week)), g = groups.indexOf(r.g), d = index.get(r.def);
    if (!forecasts.has([r.id, r.g, r.off].join('/'))) throw new Error('No adjusted forecast for game '+r.id);
    [...stats, 'fp'].forEach((k, s) => [1, 2].forEach((b, i) => { base[week][g][s][i] += Math.abs(r.y[k] - r.p[k][b]); }));
    if (g < positions.length) calls.forEach(([k], c) =>
      judged.push({week, g, k, d, ...flagged[week][g][c][d], hit:+(r.y[k] > r.p[k][1])}));
  }
  const pairs = weeks.flatMap((monday, week) => {
    const typical = starters(starts.filter(r => r.day < monday)), slates = new Map();
    for (const r of starts) if (r.day >= monday && r.day < monday + 7) slates.set(r.player, [...slates.get(r.player) ?? [], r]);
    return [...slates.values()].flatMap(own => own.flatMap((a, i) => own.slice(i + 1).flatMap(b => {
      const chance = pickChance(rated[week].ratings[a.g], typical[a.g], sleeper, a.d, b.d);
      // Two games that rate the same, such as two against one defense, leave nothing to pick.
      if (a.fp === b.fp || Math.abs(chance - .5) < 1e-6) return [];
      return [{week, chance:Math.max(chance, 1 - chance), right:+(chance > .5 === a.fp > b.fp)}];
    })));
  });

  const evidence = {rated, placebos, base, pairs, results:judged, rule}, teamGameCount = sum(rated, w => w.n);
  const lift = r => combine(rated[weeks.indexOf(dayNumber(r.week))].ratings[groups.indexOf(r.g)], sleeper, index.get(r.def)).lift;
  const last = check(evidence, weeks.length), previous = check(evidence, weeks.length - 1);
  const now = before(games, end + 1), known = prepare(now), {at, shrinkage} = real.settings(end + 1);
  return {codes, through:results.through, weeks:weeks.map(isoDate), n:teamGameCount, forecasts, last, previous, rule, on:both(last.pass, previous.pass),
    miss:groups.map((_, g) => [...stats, 'fp'].map((_, s) => sum(rated, w => w.miss[g][s]) / teamGameCount)),
    pick:groups.map(g => pickAccuracy(results.rows.filter(r => r.g === g), lift)),
    weekly:rated.map(w => w.ratings), tuned:isoDate(at), shrinkage, ratings:rate(known, fit(known.design, known.sums, shrinkage, true)).slice(0, positions.length),
    typical:starters(starts.filter(r => r.day <= end)), allowed:allowances(now)};
}

// The report card with the adjusted ratings as a fifth forecast, plus their checks.
// A figure with a pass mark is cut against its claim, so on the page a miss never reads as a pass.
export function withRatings(card, {n, miss, pick, last, rule, on}) {
  const down = (x, digits = 3) => +(Math.floor(+(x * 10 ** digits).toFixed(6)) / 10 ** digits).toFixed(digits), up = (x, digits) => -down(-x, digits);
  // Targets, their hit rate, that rate less the gap, the gap in standard errors, and their share of games.
  const record = ({n, hit, gap, se, share}) => n ? [n, round(hit), round(round(hit) - down(gap)), Math.max(-99, Math.min(99, down(gap / se || 0, 1))), up(share)] : [0, null, null, null, null];
  const target = ({raw, strict}) => ({raw:record(raw), strict:record(strict)});
  const {A, B, C, pass} = last;
  if (groups.some(g => card.mae[g].n !== n)) throw new Error('The adjusted ratings and the report card cover different games');
  return {...card, v:2, base:[...card.base, 'adj'],
    mae:Object.fromEntries(groups.map((g, i) => [g, {n, ...Object.fromEntries([...stats, 'fp'].map((k, s) =>
      [k, [...card.mae[g][k], round(miss[i][s])]]))}])),
    adjPick:Object.fromEntries(groups.map((g, i) => [g, pick[i]])),
    checks:{marks, cells:A.cells, ratio:A.ratio.map(x => up(x, 4)), beaten:A.beaten,
      picks:B.n ? [B.n, up(B.brier, 4), up(B.calibration), round(B.said), round(B.right)] : [0, null, null, null, null],
      targets:{stats:target(C.stats), fp:target(C.fp)}, rule, pass, on}};
}

// What the page needs: league means, effects and standard errors by stat and defense, how
// the stats move together, and a typical starter. Symmetric tables keep one half. The raw
// allowances travel apart from it (positionTable in player-log.mjs), so they outlive a pause.
export function matchupModel({codes, through, tuned, ratings, typical, rule, on}) {
  const short = (x, digits = 4) => +x.toPrecision(digits);
  const half = (table, from) => table.flatMap((row, k) => row.slice(k + from)).map(x => short(x));
  return {v:1, through, tuned, rule, teams:codes, stats:[...stats],
    groups:Object.fromEntries(positions.map((g, i) => [g, {mean:ratings[i].mean.map(x => short(x, 6)),
      effect:ratings[i].effect.map(row => row.map(x => short(x))), error:ratings[i].error.map(row => row.map(x => short(x))),
      together:half(ratings[i].together, 1), line:typical[i].line.map(x => short(x)), spread:half(typical[i].spread, 0)}])), on};
}
export {calls, groups as ratedGroups, sleeper};

// Report card for the matchup ratings. Replay the season one Monday-Sunday week
// at a time and rate each week from earlier rows only. Pure and deterministic:
// no files, network, clock or randomness. Input = groupRows() from player-log.mjs.
const stats = ['pts','reb','ast','pm','stl','blk','tov','fp'];
const groups = ['G','F','C','TEAM'];
const bases = ['lg','off','def','both'];
const fp = stats.indexOf('fp'), msPerDay = 86400000;

export function dayNumber(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) return NaN;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === date ? time / msPerDay : NaN;
}
export const isoDate = day => new Date(day * msPerDay).toISOString().slice(0,10);
// These are Eastern calendar labels. UTC day numbers avoid DST shifts.
export const mondayOf = day => day - (new Date(day * msPerDay).getUTCDay() + 6) % 7;
// Code-unit order, independent of locale.
const compare = (x, y) => x < y ? -1 : x > y ? 1 : 0;

// Validate, then sort into one canonical order so that floating-point sums and
// the output never depend on the order of the input rows.
export function readRows(rows) {
  if (!Array.isArray(rows)) throw new Error('Model rows must be an array');
  const keys = new Set(), games = new Map();
  const list = rows.map((row, i) => {
    const id = typeof row?.id === 'string' || Number.isSafeInteger(row?.id) ? String(row.id) : '';
    const day = dayNumber(row?.date), group = groups.indexOf(row?.g), y = stats.map(k => row?.[k]);
    if (!id || !Number.isFinite(day) || group < 0 || typeof row.off !== 'string' || !row.off ||
        typeof row.def !== 'string' || !row.def || row.off === row.def || !y.every(Number.isFinite))
      throw new Error('Invalid model row '+i);
    const key = [id, row.g, row.off].join('/');
    if (keys.has(key)) throw new Error('Duplicate model row '+key);
    keys.add(key);
    const game = [row.date, ...[row.off, row.def].sort()].join('/');
    if ((games.get(id) ?? game) !== game) throw new Error('Inconsistent model rows for game '+id);
    games.set(id, game);
    return {id, date:row.date, day, off:row.off, def:row.def, home:row.home, g:row.g, group, y};
  });
  return list.sort((x, y) => x.day - y.day || compare(x.id, y.id) || compare(x.off, y.off) || x.group - y.group);
}

const tally = () => ({n:0, sum:stats.map(() => 0)});
function learn(totals, row) {
  const {league, offense, defense} = totals[row.group];
  const team = (map, code) => map.get(code) ?? map.set(code, tally()).get(code);
  for (const box of [league, team(offense, row.off), team(defense, row.def)]) {
    box.n++;
    row.y.forEach((value, s) => { box.sum[s] += value; });
  }
}

function predict({league, offense, defense}, row) {
  const o = offense.get(row.off), d = defense.get(row.def);
  return Object.fromEntries(stats.map((k, s) => {
    // A team without earlier rows in this group falls back to the league mean.
    const lg = league.sum[s] / league.n;
    const off = o ? o.sum[s] / o.n : lg, def = d ? d.sum[s] / d.n : lg;
    return [k, [lg, off, def, off + def - lg]];
  }));
}

// Form's Season table, on group FP. Like teamFormIndex(): rate only when all 30
// teams have a value, the league mean is the mean of the 30 team means, a rank
// counts strictly higher teams (ties share the better rank) and lift is rounded
// to 9 decimals before any comparison.
function ratings({offense, defense}) {
  const teams = [...new Set([...offense.keys(), ...defense.keys()])].sort();
  if (teams.length !== 30 || !teams.every(code => offense.has(code) && defense.has(code))) return null;
  const table = map => {
    const rows = teams.map(team => ({team, gp:map.get(team).n, value:map.get(team).sum[fp] / map.get(team).n}));
    const mean = rows.reduce((v, r) => v + r.value, 0) / rows.length;
    for (const row of rows) {
      row.rank = 1 + rows.filter(r => r.value > row.value).length;
      row.lift = mean > 0 ? +(100 * (row.value - mean) / mean).toFixed(9) : null;
    }
    return {mean, index:new Map(rows.map(r => [r.team, r]))};
  };
  return {attack:table(offense), allowance:table(defense)};
}
// form.js matchup(): Target = !small && lift >= 5 && (rank <= 5 || (rank <= 10 && match)).
function isTarget(table, offense, defense) {
  const off = table?.attack.index.get(offense), def = table?.allowance.index.get(defense);
  if (!off || !def || def.lift === null) return false;
  const match = off.rank <= 10 && off.value > table.attack.mean;
  const small = Math.min(def.gp, off.gp) < 8;
  return !small && def.lift >= 5 && (def.rank <= 5 || (def.rank <= 10 && match));
}

// Test weeks run Monday-Sunday, start on or after warmupEnd and end by through.
// Each is rated from every row dated before its Monday (an expanding window), so
// no result from that week or later reaches its predictions or Target flags.
export function walkForward(rows, {warmupEnd = '2026-11-16', through} = {}) {
  const start = dayNumber(warmupEnd);
  if (!Number.isFinite(start)) throw new Error('Invalid model warm-up end');
  const list = readRows(rows);
  through ??= list.at(-1)?.date;
  const end = through == null ? -Infinity : dayNumber(through);
  if (Number.isNaN(end)) throw new Error('Invalid model through date');
  const totals = groups.map(() => ({league:tally(), offense:new Map(), defense:new Map()}));
  const scored = [];
  let learned = 0;
  for (let i = 0, j = 0; i < list.length; i = j) {
    const monday = mondayOf(list[i].day);
    while (j < list.length && list[j].day < monday + 7) j++;
    if (monday < start || monday + 6 > end) continue;
    while (learned < i) learn(totals, list[learned++]);
    const tables = totals.map(ratings), week = isoDate(monday);
    for (const row of list.slice(i, j)) {
      const known = totals[row.group];
      if (!known.league.n) continue; // Nothing earlier in this group to rate from.
      scored.push({id:row.id, date:row.date, week, off:row.off, def:row.def, g:row.g,
        y:Object.fromEntries(stats.map((k, s) => [k, row.y[s]])), p:predict(known, row),
        target:isTarget(tables[row.group], row.off, row.def)});
    }
  }
  return {warmupEnd, through:through ?? null, rows:scored};
}

export function round(x, digits = 3) {
  if (!Number.isFinite(x)) throw new Error('Non-finite model score');
  return Math.round(x * 10 ** digits) / 10 ** digits;
}
function share(hits, n) {
  if (!n) return [0, null, null];
  const rate = hits / n;
  return [n, round(rate), round(Math.sqrt(rate * (1 - rate) / n))];
}
// Pairs from one offense-week share games, so they are not independent. The
// standard error is cluster-robust by offense-week: sqrt(sum over clusters of
// (right - rate * pairs)^2) / n, with no small-sample factor (CR0). With one
// pair per cluster it equals share()'s sqrt(rate * (1 - rate) / n).
function clustered(clusters) {
  const n = clusters.reduce((sum, [pairs]) => sum + pairs, 0);
  if (!n) return [0, null, null];
  const rate = clusters.reduce((sum, [, right]) => sum + right, 0) / n;
  const spread = clusters.reduce((sum, [pairs, right]) => sum + (right - rate * pairs) ** 2, 0);
  return [n, round(rate), round(Math.sqrt(spread) / n)];
}
// Within each week, order every pair of one offense's games by the defense
// rating alone. Skip pairs tied in the prediction or in the outcome.
export function pickAccuracy(list, rating) {
  const slates = new Map(), clusters = [];
  for (const r of list) {
    const key = r.week+'/'+r.off;
    if (!slates.has(key)) slates.set(key, []);
    slates.get(key).push(r);
  }
  for (const slate of slates.values()) {
    let pairs = 0, right = 0;
    for (let i = 0; i < slate.length; i++) for (let j = i + 1; j < slate.length; j++) {
      const [a, b] = [slate[i], slate[j]], [x, y] = [rating(a), rating(b)];
      if (x === y || a.y.fp === b.y.fp) continue;
      pairs++;
      if ((x > y) === (a.y.fp > b.y.fp)) right++;
    }
    if (pairs) clusters.push([pairs, right]);
  }
  return clustered(clusters);
}

export function scorecard(results) {
  const rows = results?.rows;
  if (!Array.isArray(rows)) return null;
  const weeks = [...new Set(rows.map(r => r.week))].sort();
  if (weeks.length < 2) return null;
  const mae = {}, pick = {}, target = {};
  for (const g of groups) {
    const list = rows.filter(r => r.g === g), n = list.length;
    mae[g] = {n};
    for (const k of stats) mae[g][k] = bases.map((_, b) =>
      n ? round(list.reduce((sum, r) => sum + Math.abs(r.y[k] - r.p[k][b]), 0) / n) : null);
    pick[g] = pickAccuracy(list, r => r.p.fp[2]);
    // A hit beats the offense's own earlier average in this group. Each team-game
    // counts once here, so the Target and other-game errors stay per game.
    const hits = set => share(set.filter(r => r.y.fp > r.p.fp[1]).length, set.length);
    target[g] = {t:hits(list.filter(r => r.target)), o:hits(list.filter(r => !r.target))};
  }
  return {v:1, warmupEnd:results.warmupEnd, from:weeks[0], to:isoDate(dayNumber(weeks.at(-1)) + 6),
    weeks:weeks.length, games:new Set(rows.map(r => r.id)).size, base:[...bases], stats:[...stats],
    mae, pick, target};
}

// A made-up season for the tests. Seeded and offline, so every run sees the same games.
import {matchupModel, rateMatchups} from './ratings.mjs';
import {walkForward} from './model.mjs';

export const groups = ['G','F','C','TEAM'];
export const keys = ['pts','reb','ast','pm','stl','blk','tov'];
export const teams = Array.from({length:30}, (_, i) => 'T'+String(i).padStart(2,'0'));
export const addDays = (date, n) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0,10);

export function mulberry32(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function shuffle(list, rand) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// A seeded 30-team league with seven games a day from the Oct 20 opener. Each team
// has fixed offense and defense effects per group and stat, scaled by effects[g] =
// [offense, defense]: G has offense effects only, F defense effects only and C both.
// TEAM = G + F + C, so it has both. FP uses the Sleeper weights, as groupRows does.
const weight = {pts:.5, reb:1, ast:1, pm:.5, stl:2, blk:2, tov:-1};
const average = {G:{pts:52,reb:12,ast:15,pm:8,stl:4,blk:1,tov:7}, F:{pts:42,reb:18,ast:8,pm:5,stl:3,blk:2,tov:5},
  C:{pts:18,reb:14,ast:3,pm:1,stl:1,blk:2,tov:2}};
const spread = {pts:6, reb:3, ast:3, pm:2, stl:1.5, blk:1.5, tov:1.5};
export function league({seed = 1, days = 70, perDay = 7, effects = {G:[1,0], F:[0,1], C:[1,1]}, codes = teams} = {}) {
  const rand = mulberry32(seed);
  const effect = size => (2 * rand() - 1) * size;
  // Sum of four uniforms: roughly normal, using exact arithmetic only.
  const noise = size => (rand() + rand() + rand() + rand() - 2) * size;
  const fx = {};
  for (const g of ['G','F','C']) {
    const [a, b] = effects[g];
    fx[g] = Object.fromEntries(codes.map(t => [t, {
      off:Object.fromEntries(keys.map(k => [k, effect(a * spread[k])])),
      def:Object.fromEntries(keys.map(k => [k, effect(b * spread[k])]))}]));
  }
  const rows = [];
  for (let d = 0; d < days; d++) {
    const date = addDays('2026-10-20', d), order = shuffle(codes, rand);
    for (let n = 0; n < perDay; n++) {
      const away = order[2*n], home = order[2*n+1], id = String(401900000 + d * 20 + n);
      for (const [off, def, side] of [[away, home, 0], [home, away, 1]]) {
        const lines = {};
        for (const g of ['G','F','C']) lines[g] = Object.fromEntries(keys.map(k =>
          [k, Math.max(0, Math.round(average[g][k] + fx[g][off].off[k] + fx[g][def].def[k] + noise(spread[k])))]));
        lines.TEAM = Object.fromEntries(keys.map(k => [k, lines.G[k] + lines.F[k] + lines.C[k]]));
        for (const g of groups) rows.push({id, date, off, def, home:side, g, min:{G:96,F:96,C:48,TEAM:240}[g],
          ...lines[g], fp:keys.reduce((sum, k) => sum + weight[k] * lines[g][k], 0)});
      }
    }
  }
  return rows;
}
// Two starters share each guard and forward line, and one center has his own. Same shape as starterRows().
export function starters(rows) {
  return rows.filter(r => r.g !== 'TEAM').flatMap(({id, date, off, def, g, ...line}) =>
    Array.from({length:g === 'C' ? 1 : 2}, (_, i) => ({id, date, player:off+g+i, g, off, def,
      ...Object.fromEntries(keys.map(k => [k, g === 'C' ? line[k] : Math.floor((line[k] + i) / 2)]))})));
}

// A model for the page tests, rated from a made-up season of these teams. Every claim is
// switched on unless on says otherwise.
const seasons = new Map(), every = [true,true,true,true];
export function pageModel(codes, on = {}, rule = {stats:'raw', fp:'raw'}) {
  const key = codes.join();
  if (!seasons.has(key)) {
    const rows = league({seed:3, days:48, effects:{G:[.6,.3], F:[.6,.3], C:[.6,.3]}, codes});
    seasons.set(key, JSON.stringify(matchupModel(rateMatchups(rows, starters(rows), walkForward(rows)))));
  }
  return {...JSON.parse(seasons.get(key)), rule, on:{stats:every, fp:every, picks:true, targets:{stats:true, fp:true}, ...on}};
}

// What a defense has allowed a group per game, worked out from the page's totals (dv) without
// the engines: the value, the 30-team mean, the gap in percent, the rank and how many share it.
// what = one stat, or fantasy weights.
export function rawAllowance(dv, team, g, what) {
  const weights = Object.entries(typeof what === 'string' ? {[what]:1} : what);
  const each = t => +(weights.reduce((sum, [k, w]) => sum + w * dv[t][g][k], 0) / dv[t].n).toFixed(10);
  const all = Object.keys(dv).map(each), v = each(team), avg = all.reduce((sum, x) => sum + x, 0) / all.length;
  return {v, avg, lift:+(100 * (v - avg) / avg).toFixed(9), rank:1 + all.filter(x => x > v).length, tied:all.filter(x => x === v).length};
}
// A copy of the page's data in which every defense has played ten games.
export function tenGames(data, change = () => {}) {
  const copy = structuredClone(data);
  for (const line of Object.values(copy.dv)) line.n = 10;
  change(copy.dv, copy);
  return copy;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {walkForward, scorecard} from './model.mjs';

// Offline and synthetic only: nothing here reads player-log.json or status-log.ndjson.
const stats = ['pts','reb','ast','pm','stl','blk','tov','fp'];
const groups = ['G','F','C','TEAM'];
const near = (x, y, tolerance = 1e-9) => assert.ok(Math.abs(x - y) <= tolerance, x+' vs '+y);
const addDays = (date, n) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0,10);
const weeksOf = result => [...new Set(result.rows.map(r => r.week))];
const card = (rows, options) => scorecard(walkForward(rows, options));

function mulberry32(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function shuffle(list, rand) {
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
const keys = ['pts','reb','ast','pm','stl','blk','tov'];
const weight = {pts:.5, reb:1, ast:1, pm:.5, stl:2, blk:2, tov:-1};
const average = {G:{pts:52,reb:12,ast:15,pm:8,stl:4,blk:1,tov:7}, F:{pts:42,reb:18,ast:8,pm:5,stl:3,blk:2,tov:5},
  C:{pts:18,reb:14,ast:3,pm:1,stl:1,blk:2,tov:2}};
const spread = {pts:6, reb:3, ast:3, pm:2, stl:1.5, blk:1.5, tov:1.5};
const teams = Array.from({length:30}, (_, i) => 'T'+String(i).padStart(2,'0'));
function league({seed = 1, days = 70, perDay = 7, effects = {G:[1,0], F:[0,1], C:[1,1]}} = {}) {
  const rand = mulberry32(seed);
  const effect = size => (2 * rand() - 1) * size;
  // Sum of four uniforms: roughly normal, using exact arithmetic only.
  const noise = size => (rand() + rand() + rand() + rand() - 2) * size;
  const fx = {};
  for (const g of ['G','F','C']) {
    const [a, b] = effects[g];
    fx[g] = Object.fromEntries(teams.map(t => [t, {
      off:Object.fromEntries(keys.map(k => [k, effect(a * spread[k])])),
      def:Object.fromEntries(keys.map(k => [k, effect(b * spread[k])]))}]));
  }
  const rows = [];
  for (let d = 0; d < days; d++) {
    const date = addDays('2026-10-20', d), order = shuffle(teams, rand);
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

// Thirty teams in fixed warm-up pairs (T00-T01, T02-T03, ...), eight games each from
// Friday Nov 6. allow[i] = [FP the first team allows, FP the second allows]; its
// partner scores exactly that. played[i] gives a pair fewer games. TEAM rows only.
const code = i => 'T'+String(i).padStart(2,'0');
const line = (id, date, off, def, fp, home) =>
  ({id, date, off, def, home, g:'TEAM', min:240, pts:0, reb:0, ast:0, pm:0, stl:0, blk:0, tov:0, fp});
function warmup(allow, played = {}) {
  const rows = [];
  for (let d = 0; d < 8; d++) allow.forEach(([first, second], i) => {
    if (d >= (played[i] ?? 8)) return;
    const id = 'w'+i+'-'+d, date = addDays('2026-11-06', d);
    rows.push(line(id, date, code(2*i+1), code(2*i), first, 1), line(id, date, code(2*i), code(2*i+1), second, 0));
  });
  return rows;
}
const pairs = (...top) => [...top, ...Array(15 - top.length).fill([100, 100])];
// [date, away, home, FP scored by away, FP scored by home]
const games = list => list.flatMap(([date, away, home, a, h], i) =>
  [line('g'+i+'-'+date, date, away, home, a, 0), line('g'+i+'-'+date, date, home, away, h, 1)]);

test('synthetic league: league average is worst and each rating helps only where its effect exists', () => {
  for (const seed of [1, 2, 3]) {
    const r = card(league({seed}));
    const [G, F, C, T] = groups.map(g => r.mae[g]);
    for (const k of stats) {
      const why = 'seed '+seed+' '+k;
      // G guards carry offense effects only.
      assert.ok(G[k][1] < G[k][0] && G[k][1] < G[k][2] && G[k][3] < G[k][0], 'G '+why);
      // F forwards carry defense effects only.
      assert.ok(F[k][2] < F[k][0] && F[k][2] < F[k][1] && F[k][3] < F[k][0], 'F '+why);
      // C and TEAM carry both: league average is worst and offense + defense is best.
      for (const [name, m] of [['C', C], ['TEAM', T]]) {
        const [lg, off, def, both] = m[k];
        assert.ok(lg > off && lg > def && both < off && both < def, name+' '+why);
      }
    }
    // Without an effect, the matching rating adds only estimation noise.
    assert.ok(G.fp[2] > G.fp[0] - .05 && F.fp[1] > F.fp[0] - .05, 'seed '+seed);
    // Ranking one offense's games by the defense rating beats a coin flip only
    // where defenses differ, and Targets beat the offense's average more often.
    for (const g of ['F','C','TEAM']) {
      const [n, acc, se] = r.pick[g];
      assert.ok(n > 500 && acc - .5 > 3 * se, g+' pick, seed '+seed);
      const {t, o} = r.target[g];
      assert.ok(t[0] > 0 && t[1] > o[1], g+' target, seed '+seed);
    }
    assert.ok(Math.abs(r.pick.G[1] - .5) < 3 * r.pick.G[2], 'G pick, seed '+seed);
  }
});

test('every test row matches an independent recomputation from earlier rows only', () => {
  const rows = league({seed:4, days:63}); // through Monday Dec 21: five complete test weeks
  const result = walkForward(rows);
  assert.equal(result.rows.length, rows.filter(r => r.date >= '2026-11-16' && r.date <= '2026-12-20').length);
  const cache = new Map();
  function frozen(monday, g) {
    // Recompute from scratch for each Monday, with no running totals.
    const id = monday+g;
    if (cache.has(id)) return cache.get(id);
    const train = rows.filter(x => x.g === g && x.date < monday);
    const mean = (list, k) => list.reduce((sum, x) => sum + x[k], 0) / list.length;
    const side = key => {
      const list = teams.map(t => {
        const own = train.filter(x => x[key] === t);
        return {t, gp:own.length, v:mean(own, 'fp')};
      });
      const m = list.reduce((sum, x) => sum + x.v, 0) / list.length;
      for (const x of list) Object.assign(x, {rank:1 + list.filter(y => y.v > x.v).length, lift:100 * (x.v - m) / m});
      return {m, get:t => list.find(x => x.t === t)};
    };
    const value = {train, mean, attack:side('off'), allowance:side('def')};
    cache.set(id, value);
    return value;
  }
  for (const r of result.rows) {
    assert.ok(r.date >= r.week && r.date <= addDays(r.week, 6));
    const {train, mean, attack, allowance} = frozen(r.week, r.g);
    const own = train.filter(x => x.off === r.off), allowed = train.filter(x => x.def === r.def);
    for (const k of stats) {
      const lg = mean(train, k), off = own.length ? mean(own, k) : lg, def = allowed.length ? mean(allowed, k) : lg;
      [lg, off, def, off + def - lg].forEach((v, b) => near(r.p[k][b], v));
    }
    const o = attack.get(r.off), d = allowance.get(r.def);
    const expected = Math.min(o.gp, d.gp) >= 8 && d.lift >= 5 &&
      (d.rank <= 5 || (d.rank <= 10 && o.rank <= 10 && o.v > attack.m));
    assert.equal(r.target, expected, r.id+' '+r.g+' '+r.off);
  }
  // Each reported average miss equals the mean over the same rows.
  const report = scorecard(result);
  for (const g of groups) {
    const list = result.rows.filter(r => r.g === g);
    assert.equal(report.mae[g].n, list.length);
    for (const k of stats) for (let b = 0; b < 4; b++) {
      near(report.mae[g][k][b], list.reduce((sum, r) => sum + Math.abs(r.y[k] - r.p[k][b]), 0) / list.length, 5e-4 + 1e-9);
    }
    // Weekly picks, pair by pair, with one cluster per offense and week.
    const slates = new Map();
    for (const r of list) slates.set(r.week+' '+r.off, [...slates.get(r.week+' '+r.off) ?? [], r]);
    const tallies = [...slates.values()].map(slate => slate.flatMap((a, i) => slate.slice(i + 1).map(b =>
      (a.p.fp[2] - b.p.fp[2]) * (a.y.fp - b.y.fp))).filter(x => x !== 0)).map(x => [x.length, x.filter(v => v > 0).length]);
    const n = tallies.reduce((sum, [k]) => sum + k, 0), rate = tallies.reduce((sum, [, right]) => sum + right, 0) / n;
    assert.ok(n > 100 && tallies.some(([k]) => k > 1), g+' needs offense-weeks with several pairs');
    assert.equal(report.pick[g][0], n);
    near(report.pick[g][1], rate, 5e-4 + 1e-9);
    near(report.pick[g][2], Math.sqrt(tallies.reduce((sum, [k, right]) => sum + (right - rate * k) ** 2, 0)) / n, 5e-4 + 1e-9);
  }
});

test('no row dated on or after a test Monday affects that week or any earlier week', () => {
  const rows = league({seed:5, days:56}), through = '2026-12-13';
  const base = walkForward(rows, {through});
  const mondays = weeksOf(base);
  assert.deepEqual(mondays, ['2026-11-16','2026-11-23','2026-11-30','2026-12-07']);
  const view = (result, last) => result.rows.filter(r => r.week <= last).map(r => [r.id, r.g, r.off, r.p, r.target]);
  const rand = mulberry32(99);
  for (const [i, monday] of mondays.entries()) {
    // Change every stat of every row from this Monday on, including earlier days of the same week.
    const changed = rows.map(r => r.date < monday ? r :
      {...r, ...Object.fromEntries(stats.map(k => [k, r[k] + Math.floor(rand() * 41) - 20]))});
    const after = walkForward(changed, {through});
    assert.deepEqual(view(after, monday), view(base, monday));
    // The change is not vacuous: the following week is rated from it.
    if (mondays[i + 1]) assert.notDeepEqual(view(after, mondays[i + 1]), view(base, mondays[i + 1]));
  }
  // Removing rows after a week leaves that week and every earlier week unchanged.
  const cut = walkForward(rows.filter(r => r.date <= '2026-11-29'), {through});
  assert.deepEqual(view(cut, '2026-11-23'), view(base, '2026-11-23'));
});

test('only complete Monday-Sunday weeks starting on or after the warm-up end are tested', () => {
  const rows = league({seed:6, days:49}); // Tuesday Oct 20 through Monday Dec 7
  assert.equal(rows.at(-1).date, '2026-12-07');
  // By default `through` is the last row date, so the week of Monday Dec 7 is incomplete.
  const result = walkForward(rows);
  assert.equal(result.warmupEnd, '2026-11-16');
  assert.equal(result.through, '2026-12-07');
  assert.deepEqual(weeksOf(result), ['2026-11-16','2026-11-23','2026-11-30']);
  assert.deepEqual(weeksOf(walkForward(rows, {through:'2026-12-05'})), ['2026-11-16','2026-11-23']);
  assert.deepEqual(weeksOf(walkForward(rows, {through:'2026-12-06'})), ['2026-11-16','2026-11-23','2026-11-30']);
  // A test week starts on a Monday on or after warmupEnd.
  assert.deepEqual(weeksOf(walkForward(rows, {warmupEnd:'2026-11-17'})), ['2026-11-23','2026-11-30']);
  assert.deepEqual(weeksOf(walkForward(rows, {warmupEnd:'2026-11-15'})), ['2026-11-16','2026-11-23','2026-11-30']);
  const late = walkForward(rows, {warmupEnd:'2026-11-23'});
  assert.equal(late.rows.length, rows.filter(r => r.date >= '2026-11-23' && r.date <= '2026-12-06').length);
  const r = scorecard(result);
  assert.deepEqual([r.warmupEnd, r.from, r.to, r.weeks], ['2026-11-16','2026-11-16','2026-12-06',3]);
  assert.equal(r.games, new Set(rows.filter(x => x.date >= '2026-11-16' && x.date <= '2026-12-06').map(x => x.id)).size);
  assert.equal(r.mae.TEAM.n, 2 * r.games);
});

test('fewer than two test weeks gives no scorecard', () => {
  const rows = league({seed:7, days:42});
  assert.equal(weeksOf(walkForward(rows, {through:'2026-11-22'})).length, 1);
  assert.equal(card(rows, {through:'2026-11-22'}), null);
  assert.equal(card(rows, {through:'2026-11-29'}).weeks, 2);
  assert.equal(card(rows, {warmupEnd:'2026-12-31'}), null);
  assert.deepEqual(walkForward([]), {warmupEnd:'2026-11-16', through:null, rows:[]});
  assert.equal(card([]), null);
  for (const bad of [null, undefined, {}, {rows:'x'}]) assert.equal(scorecard(bad), null);
});

test('a group without test rows reports zero counts and nulls', () => {
  const r = card(league({seed:8, days:49}).filter(x => x.g === 'TEAM'));
  for (const g of ['G','F','C']) {
    assert.deepEqual(r.mae[g], {n:0, ...Object.fromEntries(stats.map(k => [k, [null,null,null,null]]))});
    assert.deepEqual(r.pick[g], [0, null, null]);
    assert.deepEqual(r.target[g], {t:[0, null, null], o:[0, null, null]});
  }
  assert.ok(r.mae.TEAM.n > 0 && r.mae.TEAM.fp.every(Number.isFinite) && r.pick.TEAM[0] > 0);
  assert.doesNotMatch(JSON.stringify(r), /NaN|Infinity|undefined/);
});

test('a team with no earlier rows falls back to the league average', () => {
  const rows = league({seed:9, days:49});
  rows.push(...['G','F','C','TEAM'].flatMap(g => [['T00','NEW'],['NEW','T00']].map(([off, def]) =>
    ({id:'999', date:'2026-12-02', off, def, home:+(off === 'T00'), g, min:1, pts:9, reb:9, ast:9, pm:9, stl:9, blk:9, tov:9, fp:9}))));
  const result = walkForward(rows);
  const find = (off, g) => result.rows.find(r => r.id === '999' && r.off === off && r.g === g);
  for (const g of groups) for (const k of stats) {
    const fresh = find('NEW', g).p[k], known = find('T00', g).p[k];
    assert.equal(fresh[1], fresh[0]);
    near(fresh[3], fresh[2]);
    assert.equal(known[2], known[0]);
    near(known[3], known[1]);
  }
  assert.equal(find('NEW', 'TEAM').target, false);
});

test('hand-computed example: weekly pick accuracy, Target hit rates and average misses', () => {
  // T00 allows 120 FP (rank 1) and T02 allows 110 (rank 2); everyone else allows 100.
  // Each partner scores what its pair allows, so T00 averages 80 and T02 averages 90.
  const rows = [...warmup(pairs([120, 80], [110, 90])), ...games([
    // Week 1, rated from the warm-up alone (league 100). T04 vs T00 120, T02 110 and T06 100:
    // all three pairs ordered correctly. T00's two games are tied at 100: skipped.
    ['2026-11-16','T04','T00',125,85], // T04: Target, hit. T00: 85 > 80, hit.
    ['2026-11-18','T04','T02',100,95], // T04: Target, 100 is not above 100. T02: 95 > 90, hit.
    ['2026-11-20','T06','T04',104,98], // neither is a Target; T06 hits, T04 misses.
    ['2026-11-21','T08','T00',100,75], // T08: Target, miss. T00: miss.
    // Week 2 also learns from week 1: T00 allows 1185/10 = 118.5, T02 980/9 and averages 815/9.
    ['2026-11-23','T10','T02',99,92],  // T10: Target, miss. T02: 92 > 90.56, hit.
    ['2026-11-24','T14','T00',100,70], // T14: Target, miss. T00: miss.
    ['2026-11-25','T10','T12',103,101],// both hit.
    ['2026-11-26','T14','T16',100,100],// both miss. T14's pair is tied in the outcome: skipped.
    ['2026-11-27','T10','T00',115,81], // T10: Target, hit. T00: 81 > 80, hit.
    // T10's pairs: T02 over T12 is wrong, T00 over T02 and T00 over T12 are right. T00's
    // two games are tied again (T14 and T10 both allow 100): skipped. 5 of 6 pairs right.
    // The pairs form two offense-weeks, T04 3 of 3 and T10 2 of 3. Their sums of
    // right - 5/6 * pairs are +0.5 and -0.5, so se = sqrt(0.25 + 0.25) / 6 = .118.
  ])];
  const result = walkForward(rows, {through:'2026-11-29'});
  assert.deepEqual(result.rows.filter(r => r.target).map(r => r.off+'-'+r.def),
    ['T04-T00','T04-T02','T08-T00','T10-T02','T14-T00','T10-T00']);
  const empty = {n:0, ...Object.fromEntries(stats.map(k => [k, [null,null,null,null]]))};
  const none = [0, null, null];
  const expected = {v:1, warmupEnd:'2026-11-16', from:'2026-11-16', to:'2026-11-29', weeks:2, games:9,
    base:['lg','off','def','both'], stats,
    mae:{G:empty, F:empty, C:empty, TEAM:{n:18, ...Object.fromEntries(stats.map(k => [k, [0,0,0,0]])),
      // Week 1 + week 2 misses over 18 rows. lg: (76 + 277 - 2 * 24782/248) / 18.
      // off: (46 + 32.444) / 18. def: (86 + 92.889) / 18. both: (56 + 48.478) / 18.
      fp:[8.508, 4.358, 9.938, 5.804]}},
    pick:{G:none, F:none, C:none, TEAM:[6, .833, .118]},
    target:{G:{t:none, o:none}, F:{t:none, o:none}, C:{t:none, o:none},
      TEAM:{t:[6, .333, .192], o:[12, .583, .142]}}};
  // Exact text, so the key order is checked too.
  assert.equal(JSON.stringify(scorecard(result)), JSON.stringify(expected));
});

test('hand-computed example: the weekly-pick error is cluster-robust by offense-week, Target errors stay per game', () => {
  // The warm-up above: T00 allows 120, T02 110, T03 90, T01 80 and everyone else 100.
  const week = [
    ['2026-11-16','T04','T00',130,80],  // T04 faces defenses rated 120, 110 and 100 and
    ['2026-11-17','T04','T02',120,90],  // scores 130, 120 and 110 in the same order, so its
    ['2026-11-18','T06','T04',100,110], // three pairs, which share games, are all right.
    ['2026-11-19','T08','T00',90,80],   // T08 faces the same ratings and scores 90, 100
    ['2026-11-20','T08','T02',100,90],  // and 110: all three of its pairs are wrong.
    ['2026-11-21','T10','T08',100,110],
    ['2026-11-16','T12','T01',95,120],  // T12: rated 80 then 100, scores 95 then 105: right.
    ['2026-11-22','T12','T14',105,100],
    // T00 and T02 each face two defenses rated 100: tied, skipped. Week 2 has no pairs.
    ['2026-11-23','T16','T18',101,99]];
  const report = list => scorecard(walkForward([...warmup(pairs([120, 80], [110, 90])), ...games(list)],
    {through:'2026-11-29'}));
  const r = report(week);
  // 4 of 7 right. Per offense-week, right - 4/7 * pairs is 3 - 12/7 = 9/7, 0 - 12/7 = -12/7
  // and 1 - 4/7 = 3/7, so se = sqrt((81 + 144 + 9) / 49) / 7 = sqrt(234) / 49 = .312.
  assert.deepEqual(r.pick.TEAM, [7, .571, .312]);
  // Treating the seven pairs as independent would claim sqrt(4/7 * 3/7 / 7) = .187.
  assert.equal(Math.round(1000 * Math.sqrt(4/7 * 3/7 / 7)) / 1000, .187);
  // Targets stay per game: T04 beat its average of 100 twice and T08 never, so 2 of 4 hit
  // with se = sqrt(.5 * .5 / 4) = .25, not the offense-week value sqrt(1 + 1) / 4 = .354.
  // Other games: T04 and T08 at home, T12 against T14, and T16 hit; ten more do not.
  assert.deepEqual(r.target.TEAM, {t:[4, .5, .25], o:[14, .286, .121]});
  // With one pair per offense-week the clustered error equals the binomial one:
  // 2 of 3 right gives sqrt(2/3 * 1/3 / 3) = .272 either way.
  const single = report([week[0], week[2], ['2026-11-17','T08','T02',90,90], week[5], ...week.slice(6)]);
  assert.deepEqual(single.pick.TEAM, [3, .667, .272]);
});

test('Target mirrors Form: lift of at least 5, shared ranks, the top-10 offense clause and eight games', () => {
  const flags = (allow, list, played) => {
    const {rows} = walkForward([...warmup(allow, played), ...games(list)], {through:'2026-11-22'});
    assert.equal(rows.length, 2 * list.length);
    return rows.filter(r => r.target).map(r => r.off+'-'+r.def).sort();
  };
  // Allowed FP: 115 x2 (rank 1), 108 x4 (rank 3, places 3-6), 106 (rank 7), exactly 105 x4
  // (rank 8, places 8-11; lift exactly 5), the rest at or below the mean of 100. Offense
  // values mirror them: T01 and T03 score 115, T05-T11 108, T13 106, T15-T21 105, T22-T29 100.
  // T02 and T03 play only seven games.
  const ladder = [[115,85],[115,85],[108,92],[108,92],[108,92],[108,92],[106,94],
    [105,95],[105,95],[105,95],[105,95],[100,100],[100,100],[100,100],[100,100]];
  assert.deepEqual(flags(ladder, [
    ['2026-11-16','T22','T10',99,99], // sixth-highest defense shares rank 3: any offense
    ['2026-11-16','T23','T12',99,99], // rank 7 needs a top-10 offense above the mean
    ['2026-11-16','T13','T20',99,99], // 11th shares rank 8, lift 5.000, offense rank 7: Target
    ['2026-11-16','T24','T18',99,99], // same defense, offense rank 12
    ['2026-11-16','T05','T14',99,99], // same tier, offense rank 3: Target
    ['2026-11-16','T25','T02',99,99], // rank 1 defense with seven games
    ['2026-11-16','T03','T04',99,99], // offense with seven games
    ['2026-11-16','T26','T00',99,99], // eight games each is enough
  ], {1:7}), ['T05-T14','T13-T20','T22-T10','T26-T00']);
  // Five defenses allow 112 and T10 allows 110 (rank 6). T11 scores 110 (rank 6); every
  // offense from T12 on is rank 7 at exactly the mean, which is not above it.
  assert.deepEqual(flags([[112,88],[112,88],[112,88],[112,88],[112,88],[110,90],...pairs().slice(6)], [
    ['2026-11-16','T12','T10',99,99],
    ['2026-11-18','T11','T10',99,99],
    ['2026-11-16','T13','T00',99,99],
  ]), ['T11-T10','T13-T00']);
  // A lone rank-1 defense needs a lift of at least 5, and every one of the 30 teams needs a value.
  const lone = (allowed, count = 15) =>
    flags(pairs([allowed, 200 - allowed]).slice(0, count), [['2026-11-16','T02','T00',99,99]]).length === 1;
  assert.equal(lone(104), false);
  assert.equal(lone(105), true);
  assert.equal(lone(130, 14), false);
  // Like Form, the league mean is the mean of the 30 team averages, not the pooled game
  // mean. T28 and T29 play once, so they count fully in the first and barely in the second.
  const lopsided = (top, last) => flags([...pairs(top).slice(0, 14), last],
    [['2026-11-16','T02','T00',99,99]], {14:1}).length === 1;
  assert.equal(lopsided([104, 96], [70, 70]), true); // team mean 98: +6.1%. Pooled 99.7: +4.3%.
  assert.equal(lopsided([106, 94], [130, 130]), false); // team mean 102: +3.9%. Pooled 100.3: +5.7%.
});

test('Target flags equal the Season tier from form.js itself on the same group FP', () => {
  const teamFormIndex = vm.runInNewContext(readFileSync(new URL('./form.js', import.meta.url), 'utf8')+'\n;teamFormIndex');
  const rows = league({seed:13, days:63}), result = walkForward(rows);
  let targets = 0;
  for (const g of groups) {
    // Form reads team box lines, so put this group's FP in the points slot of each game.
    const byGame = new Map();
    for (const r of rows.filter(x => x.g === g)) {
      const game = byGame.get(r.id) ?? byGame.set(r.id, {id:r.id, date:r.date}).get(r.id);
      Object.assign(game, r.home ? {home:r.off, h:{pts:r.fp}} : {away:r.off, a:{pts:r.fp}});
    }
    const history = {through:rows.at(-1).date, games:[...byGame.values()]}, forms = new Map();
    for (const r of result.rows.filter(x => x.g === g)) {
      if (!forms.has(r.week)) forms.set(r.week, teamFormIndex(history, teams, r.week));
      assert.equal(r.target, forms.get(r.week).matchup(r.off, r.def, 'pts', 0).tier === 'Target', g+' '+r.id+' '+r.off);
      targets += r.target;
    }
  }
  assert.ok(targets > 100, targets+' Targets');
});

test('same input gives byte-identical JSON, whatever the row order, and the input is not changed', () => {
  const rows = league({seed:10, days:63});
  const before = JSON.stringify(rows);
  const text = JSON.stringify(card(rows));
  assert.equal(JSON.stringify(card(rows)), text);
  assert.equal(JSON.stringify(card(shuffle(rows, mulberry32(3)))), text);
  assert.equal(JSON.stringify(card(rows.slice().reverse())), text);
  assert.equal(JSON.stringify(rows), before);
});

test('a full-season-sized input fits the 3072-character budget', () => {
  const rows = league({seed:11, days:176}); // 1,232 games through Tuesday Apr 13
  assert.equal(new Set(rows.map(r => r.id)).size, 1232);
  const r = card(rows), text = JSON.stringify(r);
  assert.ok(text.length <= 3072, text.length+' characters');
  assert.deepEqual(Object.keys(r), ['v','warmupEnd','from','to','weeks','games','base','stats','mae','pick','target']);
  assert.deepEqual([r.from, r.to, r.weeks], ['2026-11-16','2027-04-11',21]);
  for (const g of groups) {
    assert.deepEqual(Object.keys(r.mae[g]), ['n', ...stats]);
    assert.ok(stats.every(k => r.mae[g][k].length === 4 && r.mae[g][k].every(x => /^\d+(\.\d{1,3})?$/.test(String(x)))));
    assert.ok(r.pick[g].length === 3 && r.target[g].t.length === 3 && r.target[g].o.length === 3);
  }
});

test('invalid rows or options throw so the caller can fail closed', () => {
  const rows = league({seed:12, days:35});
  const good = rows[0];
  for (const bad of [{...good, date:'2026-02-30'}, {...good, date:'2026-1-5'}, {...good, g:'PG'},
    {...good, fp:NaN}, {...good, pts:'5'}, {...good, tov:Infinity}, {...good, def:good.off},
    {...good, off:''}, {...good, id:''}, {...good, id:null}, null, 7]) {
    assert.throws(() => walkForward([...rows, bad]), /Invalid model row/);
  }
  assert.throws(() => walkForward([...rows, {...good}]), /Duplicate model row/);
  // Rows of one game must agree on date and teams.
  const other = rows.find(r => r.id === good.id && r.off !== good.off);
  assert.throws(() => walkForward([...rows.filter(r => r !== other), {...other, date:'2026-10-21'}]), /Inconsistent/);
  assert.throws(() => walkForward([...rows.filter(r => r !== other), {...other, def:'T99'}]), /Inconsistent/);
  assert.throws(() => walkForward('rows'), /array/);
  assert.throws(() => walkForward(rows, {warmupEnd:'2026-13-01'}), /warm-up/);
  assert.throws(() => walkForward(rows, {through:'Dec 6'}), /through/);
  // Numeric game ids are accepted as their string form.
  assert.equal(walkForward(rows.map(r => ({...r, id:Number(r.id)}))).rows.length, walkForward(rows).rows.length);
});

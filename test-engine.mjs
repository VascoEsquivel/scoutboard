import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import test from 'node:test';
import {pageModel, tenGames} from './synthetic-league.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const json = path => JSON.parse(read(path));
const make = vm.runInNewContext(read('./engine.js') + '\ncreateScoutEngine;');
const runtime = vm.runInNewContext(read('./model-runtime.js') + '\ncreateMatchupModel;');
const splits = json('./offense_splits.json');
const DATA = {
  ...json('./snapshot.json'),
  dv: json('./position.json').data,
  off: json('./offense.json').data,
  off10: splits.last10,
  off5: splits.last5
};
const engine = make(DATA);
const ids = Object.keys(DATA.teams);
const groupOf = {PG: 'G', SG: 'G', SF: 'F', PF: 'F', C: 'C', G: 'G', F: 'F'};
const roles = Object.keys(groupOf);
const inTeamView = {astg: ['G', 'ast'], rebg: ['G', 'reb'], rebf: ['F', 'reb'], rebc: ['C', 'reb']};
const stats = ['pts', 'reb', 'ast', 'pm', 'stl', 'blk', 'tov'];
const many = (t, o, w, p, k) => engine.recommend(t, o, w, p, k);
const one = (t, o, w, p, k) => many(t, o, w, p, k)[0];
const competition = (all, v) => all.filter(x => x > v).length + 1;
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y);

test('ALL rankings use the selected window, real league means and competition ranks', () => {
  assert.equal(ids.length, 30);
  for (const w of [0, 1, 2]) {
    for (const k of ['pm', 'pa', 'pct', 'or', 'dr', 'reb', 'om', 'oa', 'op', 'wm', 'wa', 'wp']) {
      const values = ids.map(t => DATA.box[t].windows[w][k]);
      close(engine.mean(k, w), values.reduce((a, b) => a + b, 0) / 30);
      for (const [i, t] of ids.entries()) {
        assert.equal(engine.value(t, k, w), values[i]);
        assert.equal(engine.rank(t, k, w), competition(values, values[i]));
      }
    }
  }
  assert.equal(engine.rank('DEN', 'wa'), 2);
  assert.equal(engine.value('DAL', 'wa', 1), 21.8);
  assert.equal(engine.value('LAL', 'or', 2), 13.8);
});

test('every position reads its group: exact totals per game, exact ties and the league mean', () => {
  for (const p of roles) for (const k of stats) {
    const g = groupOf[p], total = t => DATA.dv[t][g][k], games = t => DATA.dv[t].n;
    const avg = ids.reduce((sum, t) => sum + total(t) / games(t), 0) / 30;
    assert.equal(engine.group(p), g);
    for (const [i, t] of ids.entries()) {
      const v = engine.value(t, k, 2, p);
      close(v, total(t) / games(t));
      // Whole numbers decide the rank, so 238 in 28 games and 221 in 26 are a true tie.
      assert.equal(engine.rank(t, k, 1, p), 1 + ids.filter(o => total(o) * games(t) > total(t) * games(o)).length);
      close(engine.mean(k, 0, p), avg);
      const o = ids[(i + 1) % ids.length];
      const rows = many(t, o, 1, p, k);
      if (k === 'tov') {
        assert.equal(rows.length, 0);
        continue;
      }
      assert.equal(rows.length, 1);
      const row = rows[0];
      assert.equal(row.p, g);
      assert.equal(row.w, 0);
      assert.equal(row.v, v);
      assert.equal(row.sample, games(t));
      assert.equal(row.small, false);
      assert.equal(row.offValue, null);
      assert.equal(row.offRank, null);
      assert.equal(row.offWindow, null);
      assert.equal(row.offStrong, false);
      close(row.delta, v - avg);
      close(row.lift, 100 * (v - avg) / avg);
    }
  }
  assert.equal(one('ATL', 'CHA', 2, 'C', 'pts').v.toFixed(3), '18.731');
  assert.deepEqual(['CLE', 'DAL', 'MIL', 'PHX'].map(t => engine.rank(t, 'pm', 0, 'SG')), [3, 3, 2, 5]);
  assert.equal(one('DEN', 'LAL', 0, 'PF', 'pm').rank, 1);
  assert.equal(one('LAL', 'DEN', 0, 'PG', 'ast').tier, 'Target');
  assert.equal(engine.group('ALL'), null);
  assert.equal(engine.group('toString'), null);
});

test('the team view reads guard assists and rebounds by group from the same totals', () => {
  assert.deepEqual(stats.concat('pg', 'rebpg', 'rebsg', 'constructor').map(k => engine.split(k)), Array(11).fill(null));
  for (const [key, [g, k]] of Object.entries(inTeamView)) {
    assert.deepEqual([...engine.split(key)], [g, k]);
    for (const w of [0, 1, 2]) for (const [i, t] of ids.entries()) {
      const [row] = many(t, ids[(i + 1) % 30], w, 'ALL', key), [same] = many(t, ids[(i + 1) % 30], w, g, k);
      assert.equal(engine.value(t, key, w), engine.value(t, k, 0, g));
      assert.equal(engine.rank(t, key, w), engine.rank(t, k, 0, g));
      assert.deepEqual({...row}, {...same, p: 'ALL', k: key});
    }
  }
  assert.deepEqual(['LAL', 'WAS', 'MIA'].map(t => engine.rank(t, 'astg')), [1, 2, 3]);
  // Position numbers can cover fewer games than the team box scores beside them.
  const late = make(tenGames(DATA));
  for (const t of ids) assert.deepEqual([['G', 'ast'], ['ALL', 'astg'], ['ALL', 'reb']].map(([p, k]) => late.recommend(t, null, 0, p, k)[0].sample), [10, 10, DATA.box[t].gp]);
});

test('PnR uses season games and shot quality uses tracked game counts', () => {
  for (const k of ['bvol', 'rvol', 'bpp', 'rpp', 'bfreq', 'rfreq']) {
    const row = one('ATL', 'ORL', 2, 'ALL', k);
    assert.equal(row.w, 0);
    assert.equal(row.v, DATA.box.ATL[k]);
    assert.equal(row.sample, 24);
    assert.equal(row.offWindow, null);
  }
  const short = one('LAL', 'DEN', 2, 'ALL', 'wp');
  assert.equal(short.sample, 4);
  assert.equal(short.small, true);
  assert.equal(short.tier, 'Watch');
  assert.equal(short.offValue, null);
  assert.equal(one('LAL', 'DEN', 2, 'ALL', 'astg').small, false);
  assert.equal(one('LAL', 'DEN', 2, 'ALL', 'astg').w, 0);
  assert.equal(one('LAL', 'DEN', 2, 'ALL', 'reb').sample, 5);
});

test('offense aligns stat and window, and falls back to a complete league sample', () => {
  const sources = [DATA.off, DATA.off10, DATA.off5];
  for (const [w, source] of sources.entries()) for (const k of ['pm', 'pa', 'pct', 'reb', 'or']) {
    for (const [i, t] of ids.entries()) {
      const o = ids[(i + 1) % ids.length];
      const row = one(t, o, w, 'ALL', k);
      assert.equal(row.offKey, k);
      assert.equal(row.offWindow, w);
      assert.equal(row.offValue, source[o][k]);
      assert.equal(row.offRank, competition(ids.map(x => source[x][k]), source[o][k]));
    }
  }
  const d = structuredClone(DATA);
  delete d.off10.OKC.pm;
  delete d.off5;
  const fallback = make(d);
  for (const w of [1, 2]) {
    const row = fallback.recommend('DAL', 'CHI', w, 'ALL', 'pm')[0];
    assert.equal(row.offWindow, 0);
    assert.equal(row.offValue, DATA.off.CHI.pm);
  }
  assert.equal(fallback.recommend('DAL', 'CHI', 1, 'ALL', 'pa')[0].offWindow, 1);
  assert.equal(one('LAL', null, 1, 'ALL', 'pa').offWindow, null);
  assert.equal(one('LAL', 'LAL', 1, 'ALL', 'pa').offWindow, null);
  assert.equal(one('LAL', 'DEN', 1, 'ALL', 'dr').offKey, null);
});

test('thresholds, matching offense, small samples and relative percentage lift', () => {
  function bench(v, high, offense, window = 0) {
    const d = structuredClone(DATA);
    // Mean is 100.  Exact 2% and 5% thresholds should count.
    const low = (3000 - v - high * 110) / (29 - high);
    for (const [i, t] of ids.entries()) {
      d.box[t].windows[window].pa = !i ? v : i <= high ? 110 : low;
      d.off[t].pa = 120 - i;
    }
    const s = make(d);
    return s.recommend(ids[0], offense ? ids[1] : ids[29], window, 'ALL', 'pa')[0];
  }
  assert.equal(bench(105, 4, false).tier, 'Target');
  assert.equal(bench(105, 5, false).tier, 'Watch');
  assert.equal(bench(105, 5, true).tier, 'Target');
  assert.equal(bench(105, 9, true).tier, 'Target');
  assert.equal(bench(105, 10, true).tier, 'Neutral');
  assert.equal(bench(102, 0, true).tier, 'Watch');
  assert.equal(bench(101.99, 0, true).tier, 'Neutral');
  assert.equal(bench(105, 0, true, 2).tier, 'Watch');
  const weak = one('POR', 'CHA', 0, 'ALL', 'pm');
  assert.equal(weak.offStrong, true);
  assert.equal(weak.tier, 'Tough');
  const pct = one('CHA', 'POR', 0, 'ALL', 'pct');
  assert.equal(pct.tier, 'Target');
  assert.equal(pct.delta.toFixed(1), '2.8');
  assert.equal(pct.lift.toFixed(1), '8.0');
});

test('no incomplete coverage, fabricated statistics, or reversed comparisons', () => {
  const d = structuredClone(DATA);
  d.box.ATL.windows[0].pa = null;
  delete d.dv.POR.G.ast;
  d.dv.POR.F.stl = -1;
  delete d.off;
  const s = make(d);
  assert.equal(s.value('ATL', 'pa'), null);
  assert.equal(s.rank('BKN', 'pa'), null);
  assert.equal(s.mean('pa'), null);
  for (const p of ['PG', 'SG', 'G']) assert.equal(s.mean('ast', 0, p), null);
  assert.equal(s.mean('astg'), null);
  assert.equal(s.mean('stl', 0, 'SF'), null);
  assert.equal(s.mean('ast', 0, 'F'), engine.mean('ast', 0, 'F'));
  // Totals without a number of games are not averages, and without a table only team totals remain.
  for (const n of [0, undefined, null, NaN]) {
    const x = make({...DATA, dv: {...DATA.dv, POR: {...DATA.dv.POR, n}}});
    assert.equal(x.value('POR', 'pts', 0, 'C'), null);
    assert.equal(x.mean('pts', 0, 'C'), null);
    assert.equal(x.recommend('LAL', 'DEN', 0, 'C').length, 0);
  }
  for (const dv of [null, undefined, {}]) {
    const x = make({...DATA, dv});
    for (const p of roles) assert.equal(x.recommend('LAL', 'DEN', 0, p).length, 0);
    assert.deepEqual(x.recommend('LAL', 'DEN').map(r => r.k).sort(), many('LAL', 'DEN').map(r => r.k).filter(k => k !== 'astg').sort());
  }
  assert.equal(s.recommend('BKN', 'ATL', 0, 'ALL', 'pa').length, 0);
  assert.equal(s.recommend('ATL', 'BKN', 0, 'ALL', 'pm')[0].offRank, null);
  assert.equal(s.recommend('N/A', 'BKN').length, 0);
  assert.equal(s.recommend('LAL', 'DEN', 0, 'XX').length, 0);
  assert.equal(s.value('DAL', 'tov', 2), null);
  assert.equal(s.value('DAL', 'pa', 0, 'C'), null);
  assert.equal(make({}).recommend('ATL', 'BKN').length, 0);
});

test('all matched sides, roles and windows sort by tier, compare the right teams and retain units', () => {
  const order = ['Target', 'Watch', 'Neutral', 'Tough'];
  let count = 0;
  for (const [a, b] of Object.values(DATA.games).flat()) {
    for (const [t, o] of [[a,b], [b,a]]) for (const p of ['ALL', ...roles]) for (const w of [0, 1, 2]) {
      const rows = many(t, o, w, p);
      assert.equal(rows.length, p === 'ALL' ? 10 : 4);
      assert.equal(new Set(rows.map(x => x.k)).size, rows.length);
      for (const [i, row] of rows.entries()) {
        assert.equal(row.t, t);
        assert.equal(row.opp, o);
        assert.equal(row.p, groupOf[p] ?? 'ALL');
        assert.equal(row.v, engine.value(t, row.k, w, p));
        assert.ok(Number.isFinite(row.score));
        if (i) {
          assert.ok(rows[i - 1].score >= row.score);
          assert.ok(order.indexOf(rows[i - 1].tier) <= order.indexOf(row.tier));
        }
        if (row.tier === 'Target') {
          assert.ok(row.rank <= 5 || row.rank <= 10 && row.offStrong);
          assert.ok(row.lift >= 5 && !row.small);
        }
        count++;
      }
    }
  }
  assert.equal(count, 67 * 2 * 3 * (10 + 7 * 4));
});

test('with a model on, position tiers and order follow it, raw numbers stay, and team totals are untouched', () => {
  const plain = x => JSON.parse(JSON.stringify(x)), tiers = ['Target', 'Watch', 'Neutral', 'Tough'];
  for (const rule of ['raw', 'strict']) {
    const model = runtime({...DATA, model:pageModel(ids, {}, {stats:rule, fp:rule})}), rated = make(DATA, model), seen = new Set();
    let large = 0;
    assert.ok(model);
    assert.equal(rated.model, model);
    const bare = ({adj, tier, score, ...rest}) => plain(rest);
    for (const p of roles) for (const k of stats.slice(0, -1)) {
      const rows = ids.map(t => {
        const [row] = rated.recommend(t, null, 0, p, k), [before] = engine.recommend(t, null, 0, p, k);
        assert.deepEqual(plain(row.adj), plain(model.rate(t, groupOf[p], k, {rank: before.rank, lift: before.lift})));
        assert.equal(row.tier, row.adj.tier);
        assert.deepEqual(bare(row), bare(before));
        assert.equal(before.adj, undefined);
        seen.add(row.tier);
        return row;
      }).sort((a, b) => b.score - a.score);
      rows.slice(1).forEach((row, i) => {
        const step = tiers.indexOf(row.tier) - tiers.indexOf(rows[i].tier);
        assert.ok(step > 0 || step === 0 && rows[i].adj.lift >= row.adj.lift, p+' '+k);
        // Two gaps past the same ±15% keep their order too.
        if (!step && rows[i].adj.lift > row.adj.lift && Math.min(rows[i].adj.lift, row.adj.lift) > 15) large++;
      });
    }
    assert.deepEqual([...seen].sort(), [...tiers].sort());
    assert.ok(large);
    // Team totals keep the raw rules. Position stats inside the team view carry their own group's adjusted gap.
    const list = ['pm', 'pa', 'pct', 'reb', 'or', 'dr', 'oa', 'wa', 'bpp', 'rpp', ...Object.keys(inTeamView)];
    for (const t of ids.slice(0, 6)) for (const w of [0, 1, 2]) {
      const by = rows => new Map(rows.map(r => [r.k, r])), now = by(rated.recommend(t, ids[10], w, 'ALL', list)), before = by(engine.recommend(t, ids[10], w, 'ALL', list));
      assert.equal(now.size, list.length);
      assert.equal(before.size, list.length);
      for (const [k, row] of now) {
        const {rank, lift} = before.get(k);
        if (inTeamView[k]) assert.deepEqual([plain(row.adj), row.tier, bare(row)], [plain(model.rate(t, ...inTeamView[k], {rank, lift})), row.adj.tier, bare(before.get(k))]);
        else assert.deepEqual(plain(row), plain(before.get(k)));
      }
    }
  }
  // A weekly pick follows the adjusted gap only for fantasy points, and once pick chances have passed their check.
  const [passed, waiting] = [true, false].map(picks => make(DATA, runtime({...DATA, model:pageModel(ids, {picks})})));
  const [row] = passed.recommend('BOS', null, 0, 'PG', 'ast'), points = {...row, k:'fp'};
  assert.deepEqual([passed, waiting].map(x => x.worth(points)), [row.adj.lift, row.score]);
  assert.deepEqual([passed, waiting].map(x => x.worth(row)), [row.score, row.score]);
  assert.equal(engine.worth(engine.recommend('BOS', null, 0, 'PG', 'ast')[0]), engine.recommend('BOS', null, 0, 'PG', 'ast')[0].score);
});

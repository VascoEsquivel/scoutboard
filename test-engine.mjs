import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const json = path => JSON.parse(read(path));
const make = vm.runInNewContext(read('./engine.js') + '\ncreateScoutEngine;');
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
const roles = ['PG', 'SG', 'SF', 'PF', 'C'];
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
  assert.equal(engine.rank('LAL', 'pg'), 1);
  assert.equal(engine.rank('CHI', 'pg'), 2);
  assert.equal(engine.rank('CLE', 'pg'), 2);
  assert.equal(engine.rank('DEN', 'wa'), 2);
  assert.equal(engine.value('DAL', 'wa', 1), 21.8);
  assert.equal(engine.value('LAL', 'or', 2), 13.8);
});

test('30 teams × 5 positions × 7 categories use same-position season denominators', () => {
  for (const p of roles) for (const k of stats) {
    const column = ids.map(t => DATA.dv[t][p][k]);
    const avg = column.reduce((a, b) => a + b, 0) / 30;
    for (const [i, t] of ids.entries()) {
      const v = column[i];
      assert.equal(engine.value(t, k, 2, p), v);
      assert.equal(engine.rank(t, k, 1, p), competition(column, v));
      close(engine.mean(k, 0, p), avg);
      const o = ids[(i + 1) % ids.length];
      const rows = many(t, o, 1, p, k);
      if (k === 'tov') {
        assert.equal(rows.length, 0);
        continue;
      }
      assert.equal(rows.length, 1);
      const row = rows[0];
      assert.equal(row.w, 0);
      assert.equal(row.v, v);
      assert.equal(row.sample, null);
      assert.equal(row.offValue, null);
      assert.equal(row.offRank, null);
      assert.equal(row.offWindow, null);
      assert.equal(row.offStrong, false);
      close(row.delta, v - avg);
      close(row.lift, 100 * (v - avg) / avg);
    }
  }
  assert.equal(one('POR', 'CHA', 2, 'C', 'pts').v, 22.1);
  assert.equal(one('ORL', 'ATL', 1, 'SG', 'pm').v, 5);
  assert.equal(one('DEN', 'LAL', 0, 'PF', 'pm').rank, 1);
  assert.equal(one('LAL', 'DEN', 0, 'PG', 'ast').tier, 'Target');
  assert.equal(many('LAL', 'DEN', 2, 'ALL', 'pgto').length, 0);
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
  assert.equal(one('LAL', 'DEN', 2, 'ALL', 'pg').small, false);
  assert.equal(one('LAL', 'DEN', 2, 'ALL', 'pg').w, 0);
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
  delete d.dv.POR.PG.ast;
  delete d.off;
  const s = make(d);
  assert.equal(s.value('ATL', 'pa'), null);
  assert.equal(s.rank('BKN', 'pa'), null);
  assert.equal(s.mean('pa'), null);
  assert.equal(s.mean('ast', 0, 'PG'), null);
  assert.equal(s.mean('pg'), null);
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
        assert.equal(row.p, p);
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
  assert.equal(count, 67 * 2 * 3 * (10 + 5 * 4));
});

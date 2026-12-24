import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const scout = vm.runInNewContext(read('engine.js') + '\ncreateScoutEngine');
const fantasy = vm.runInNewContext(read('fantasy-engine.js') + '\ncreateFantasyEngine');
const source = read('scoring.js') + '\ncreateLeagueScoring()';
const config = (store = new Map()) => vm.runInNewContext(source, {
  localStorage: {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)}
});
const data = {...JSON.parse(read('snapshot.json')), dv: JSON.parse(read('position.json')).data};
const teams = Object.keys(data.teams);
const positions = ['PG', 'SG', 'SF', 'PF', 'C'];
const roster = teams.flatMap(team => positions.map(pos => ({id: team + pos, team, pos})));
const E = scout(data);
const F = fantasy(data, E);
const stats = ['pts', 'reb', 'ast', 'pm', 'stl', 'blk', 'tov'];
const weights = values => Object.fromEntries(stats.map((stat, i) => [stat, values[i]]));
const custom = weights([0.875, 1.125, 1.65, 0.375, 2.7, 3.25, -1.45]);
const sleeper = weights([0.5, 1, 1, 0.5, 2, 2, -1]);
const standard = weights([1, 1.2, 1.5, 0, 3, 3, -1]);
const points = {
  sleeper: [sleeper, true],
  gamepick: [sleeper, true],
  yahoo: [standard, false],
  highscore: [weights([1, 1, 2, 0, 3, 3, 0]), true],
  espn: [weights([1, 1, 2, 1, 4, 4, -2]), false],
  season: [standard, false],
  custom: [sleeper, true]
};
const categories = {h2h9: true, h2h8: false, most: true, roto9: true, roto8: false};
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y);

// Independent fixed-point reference. Position figures have one decimal place
// and these test weights have at most three. Keep ranks and thresholds exact.
function reference(pos, w) {
  const units = teams.map(t => stats.reduce((sum, k) =>
    sum + Math.round(data.dv[t][pos][k] * 10) * Math.round(w[k] * 1000), 0));
  const sum = units.reduce((a, b) => a + b, 0);
  assert.equal(units.length, 30);
  assert.ok(sum > 0);
  return Object.fromEntries(teams.map((t, i) => {
    const rank = 1 + units.filter(x => x > units[i]).length;
    const gap = (30 * units[i] - sum) * 100;
    const tier = rank <= 5 && gap >= 5 * sum ? 'Target'
      : rank <= 10 && gap >= 2 * sum ? 'Watch'
      : rank >= 21 && gap <= -5 * sum ? 'Tough' : 'Neutral';
    return [t, {rank, tier, v: units[i] / 10000, avg: sum / 300000, lift: gap / sum}];
  }));
}

// Monday starts a new week. The Unix epoch was a Thursday.
const week = date => Math.floor((Date.parse(date) / 86400000 + 3) / 7);
function checkSchedule(format, w, weekly) {
  assert.deepEqual({...format.weights}, w);
  assert.equal(format.weekly, weekly);
  const tables = Object.fromEntries(positions.map(pos => [pos, reference(pos, w)]));
  const dates = Object.keys(data.games).sort();
  const covered = new Set();
  for (const span of [dates.slice(0, 7), dates.slice(-3)]) {
    const plan = F.plan(roster, span[0], span.length, 'fp', format);
    assert.equal(plan.rows.length, roster.length);
    const expectedWaivers = [];
    for (const row of plan.rows) {
      const {team, pos, id} = row.player;
      const schedule = span.flatMap(date => data.games[date]
        .filter(([a, b]) => a === team || b === team)
        .map(([a, b]) => ({date, opp: a === team ? b : a})));
      assert.deepEqual(Array.from(row.games, ({date, opp}) => ({date, opp})), schedule);
      const picks = new Map();
      for (const [i, {date, opp}] of schedule.entries()) {
        const m = row.games[i].metric;
        const expected = tables[pos][opp];
        covered.add(opp + pos);
        assert.equal(m, row.games[i].metrics.fp);
        assert.equal(m.k, 'fp');
        assert.equal(m.t, opp);
        assert.equal(m.opp, team);
        assert.equal(m.p, pos);
        assert.equal(m.rank, expected.rank, opp + ' ' + pos);
        assert.equal(m.tieCount, teams.filter(t=>tables[pos][t].rank===expected.rank).length);
        assert.equal(m.tier, expected.tier);
        near(m.v, expected.v);
        near(m.avg, expected.avg);
        near(m.delta, expected.v - expected.avg);
        near(m.lift, expected.lift);
        const bucket = weekly ? week(date) : date;
        if (!picks.has(bucket) || expected.v > picks.get(bucket).v) {
          picks.set(bucket, {...expected, date});
        }
      }
      const counted = [...picks.values()];
      const selected = counted.map(p => p.date);
      assert.deepEqual(Array.from(row.countedGames, g => g.date), selected);
      assert.deepEqual(Array.from(row.games, g => g.counted), schedule.map(g => selected.includes(g.date)));
      assert.equal(row.best?.date, counted.toSorted((a, b) => b.v - a.v)[0]?.date);
      for (const [tier, field] of Object.entries({Target:'targets', Watch:'watches', Neutral:'neutral', Tough:'tough'})) {
        assert.equal(row[field], counted.filter(g => g.tier === tier).length);
      }
      if (counted.some(g => g.tier === 'Target' || g.tier === 'Watch')) expectedWaivers.push(id);
    }
    assert.deepEqual(Array.from(plan.streamers, r => r.player.team + r.player.pos), expectedWaivers);
  }
  assert.equal(covered.size, 150);
}

for (const [id, [w, weekly]] of Object.entries(points)) {
  test(id + ' matches all 150 defensive splits, calendar picks and waiver eligibility', () => {
    const league = config();
    assert.equal(league.choose(id), true);
    checkSchedule(league.active, w, weekly);
  });
}

test('custom fractional scoring can switch between one game per week and all games', () => {
  const league = config();
  for (const weekly of [false, true]) {
    assert.equal(league.customize(custom, weekly), true);
    checkSchedule(league.active, custom, weekly);
  }
});

test('exact zero after a decimal turnover penalty ties across different box scores', () => {
  // BOS PF 2.4 - 0.8 * 3 and WAS PF 1.6 - 0.8 * 2 are both zero.
  const w = weights([0, 0, 0, 1, 0, 0, -0.8]);
  const expected = reference('PF', w);
  const {rows} = F.plan(roster.filter(p => p.pos === 'PF'), data.date, 7, 'fp', {weights: w});
  const games = rows.flatMap(r => r.games);
  for (const opp of ['BOS', 'WAS']) {
    const m = games.find(g => g.opp === opp).metric;
    assert.ok(m.v === 0); // Either sign of numeric zero is acceptable.
    assert.equal(m.rank, expected[opp].rank);
  }
});

test('decimal FP gaps include the exact 5%, 2% and −5% tier boundaries', () => {
  const d = structuredClone(data);
  const [a, b, c, e] = teams;
  // Mean 2.00 FP. Equal-and-opposite adjustments keep the denominator fixed.
  for (const t of teams) Object.assign(d.dv[t].SG, {pm: 2.8, tov: 2});
  d.dv[a].SG.pm = 2.9;
  d.dv[b].SG.tov = 1.9;
  d.dv[c].SG.tov = 2.1;
  d.dv[e].SG.pm = 2.7;
  d.games = {[d.date]: [[a, b, '18:00'], [c, e, '19:00']]};
  const w = weights([0, 0, 0, 1, 0, 0, -0.4]);
  const {rows} = fantasy(d, scout(d)).plan([a, b, c, e].map(team => ({team, pos: 'SG'})), d.date, 1, 'fp', {weights: w});
  const actual = Array.from(rows, r => {
    const {t, rank, lift, tier} = r.best.metric;
    return [t, rank, lift, tier];
  });
  assert.deepEqual(actual, [[a, 1, 5, 'Target'], [b, 2, 2, 'Watch'], [c, 29, -2, 'Neutral'], [e, 30, -5, 'Tough']]);
});

test('a zero or negative position average cannot generate percentage lifts or waiver targets', () => {
  // The 30 SG rows total 63 steals and 90 turnovers. A 0.7 penalty exactly cancels the steals.
  const w = weights([0, 0, 0, 0, 1, 0, -0.7]);
  const {rows, streamers, unratedPositions} = F.plan(roster, data.date, 7, 'fp', {weights: w, weekly: true});
  const excluded = positions.filter(pos => teams.reduce((net, team) => {
    const line = data.dv[team][pos];
    return net + 10 * Math.round(line.stl * 10) - 7 * Math.round(line.tov * 10);
  }, 0) <= 0);
  assert.ok(excluded.includes('SG'));
  assert.deepEqual([...unratedPositions].sort(), excluded.sort());
  assert.ok(streamers.every(r => !excluded.includes(r.player.pos)));
  for (const row of rows.filter(r => excluded.includes(r.player.pos))) {
    assert.equal(row.best, null);
    assert.equal(row.countedGames.length, 0);
    assert.ok(row.games.every(g => g.metric === null && g.metrics.stl));
  }
});

test('only missing stats that contribute to a score invalidate a position', () => {
  const d = structuredClone(data);
  const [team, opp] = d.games[d.date][0];
  delete d.dv[team].PG.tov;
  delete d.dv[opp].PG.pm;
  const engine = fantasy(d, scout(d));
  const metric = id => engine.plan([{team, pos: 'PG'}], d.date, 1, 'fp', config().presets[id]).rows[0].games[0].metric;
  const expected = reference('PG', points.highscore[0])[opp];
  near(metric('highscore').v, expected.v);
  assert.equal(metric('highscore').rank, expected.rank);
  assert.equal(metric('yahoo'), null);
  assert.equal(metric('sleeper'), null);
});

test('category formats never create FP or promote turnovers, including after changing formats', () => {
  const league = config();
  assert.deepEqual(Object.keys(league.presets).sort(), [...Object.keys(points), ...Object.keys(categories)].sort());
  for (const [id, risk] of Object.entries(categories)) {
    league.choose('espn');
    assert.ok(F.plan(roster, data.date, 1, 'fp', league.active).streamers.length);
    assert.equal(league.choose(id), true);
    assert.equal(league.active.risk, risk);
    assert.equal(league.active.weights, undefined);
    for (const stat of ['fp', ...stats]) {
      const {rows, streamers} = F.plan(roster, data.date, 7, stat, league.active);
      const eligible = stat !== 'fp' && stat !== 'tov';
      if (!eligible) assert.equal(streamers.length, 0);
      else assert.ok(streamers.length);
      for (const row of rows) for (const game of row.games) {
        assert.equal(game.counted, true);
        assert.deepEqual(Object.keys(game.metrics).sort(), stats.slice(0, -1).sort());
        assert.equal(game.metric, eligible ? game.metrics[stat] : null);
        if (eligible) assert.equal(game.metric.v, data.dv[game.opp][row.player.pos][stat]);
      }
    }
  }
});

const key = 'scoutboard.format.v1';
test('format and custom settings survive reloads without reading or rewriting a roster', () => {
  const store = new Map([['scoutboard.roster.v1', '[{"name":"Local","team":"ATL","pos":"SG"}]']]);
  const original = [...store];
  const touched = new Set();
  const io = {
    get(k) { touched.add(k); return store.get(k); },
    set(k, v) { touched.add(k); store.set(k, v); }
  };
  const league = config(io);
  const edited = {...custom, extra: 123};
  assert.equal(league.customize(edited, false), true);
  edited.pts = 0;
  assert.deepEqual({...league.active.weights}, custom);
  for (const id of Object.keys(league.presets)) {
    assert.equal(league.choose(id), true);
    const restored = config(io);
    assert.equal(restored.id, id);
    assert.equal(restored.presets.custom.weekly, false);
    assert.deepEqual({...restored.presets.custom.weights}, custom);
    assert.deepEqual({...restored.presets.sleeper.weights}, sleeper);
  }
  assert.deepEqual([...touched], [key]);
  store.delete(key);
  assert.deepEqual([...store], original);
});

test('invalid settings never overwrite saved scoring and unavailable storage still allows session changes', () => {
  const store = new Map();
  const league = config(store);
  league.customize(custom, false);
  const saved = store.get(key);
  for (const id of ['__proto__', 'constructor', 'unknown']) assert.equal(league.choose(id), false);
  for (const w of [null, {}, {...custom, pts: NaN}, {...custom, tov: 1}, {...custom, reb: -0.1},
    {...custom, ast: '2'}, {...custom, blk: 101}, {...custom, tov: -101}, weights([0, 0, 0, 0, 0, 0, -1])]) {
    assert.equal(league.customize(w, true), null);
  }
  assert.equal(league.customize(custom, 'false'), null);
  assert.equal(store.get(key), saved);
  assert.deepEqual({...league.active.weights}, custom);
  for (const raw of ['{', 'null', '{"format":"constructor"}', '{"format":["espn"]}']) {
    store.set(key, raw);
    assert.equal(config(store).id, 'sleeper');
  }
  for (const malformed of [{weights: {...custom, tov: 1}, weekly: false}, {weights: custom, weekly: 'false'}]) {
    store.set(key, JSON.stringify({format: 'custom', ...malformed}));
    const fallback = config(store);
    assert.deepEqual({...fallback.presets.custom.weights}, sleeper);
    assert.equal(fallback.presets.custom.weekly, true);
  }
  const blocked = vm.runInNewContext(source, {});
  assert.equal(blocked.customize(custom, false), false);
  assert.equal(blocked.id, 'custom');
  assert.deepEqual({...blocked.active.weights}, custom);
  assert.equal(blocked.choose('roto8'), false);
  assert.equal(blocked.id, 'roto8');
});

test('drafting preserves presets and storage, saving retains each points mode and its game rule', () => {
  for(const [id,[original,weekly]] of Object.entries(points)){
    const store=new Map(),league=config(store);
    league.choose(id);
    const before=store.get(key);
    const draft=league.draft(custom,weekly);
    assert.equal(league.id,id);
    assert.equal(league.mode,id);
    assert.deepEqual({...league.active.weights},original);
    assert.deepEqual({...league.presets.custom.weights},sleeper);
    assert.deepEqual({...draft.weights},custom);
    assert.equal(league.draft({...custom,tov:1},weekly),null);
    assert.equal(store.get(key),before);
    assert.equal(league.customize(custom,weekly),true);
    const restored=config(store);
    assert.equal(restored.id,'custom');
    assert.equal(restored.mode,id);
    assert.equal(restored.active.weekly,weekly);
    assert.deepEqual({...restored.active.weights},custom);
    if(id!=='custom')assert.deepEqual({...restored.presets[id].weights},original);
    restored.customize({...custom,pts:2},weekly);
    assert.equal(config(store).mode,id);
    restored.customize(custom,!weekly);
    assert.equal(config(store).mode,'custom');
  }
  for(const mode of [undefined,'constructor','roto9','yahoo',['sleeper']]){
    const saved=JSON.stringify({format:'custom',weights:custom,weekly:true,mode});
    assert.equal(config(new Map([[key,saved]])).mode,'custom');
  }
});

test('preview shows changed full-week picks only, keeping the same player even when rankings reorder', () => {
  const league=config(),date='2026-12-22';
  const list=['SG','SF','C'].map(pos=>({team:'TOR',pos,name:pos}));
  const draft=league.draft({...sleeper,ast:10},true);
  const result=F.previewWeek(list,date,league.active,draft);
  assert.equal(result.weekStart,'2026-12-21');
  assert.equal(result.weekEnd,'2026-12-27');
  assert.equal(result.truncated,false);
  assert.equal(result.checked,3);
  assert.equal(result.changes.length,1);
  const [{player,prior,next,driver}]=result.changes;
  assert.equal(player,list[0]);
  assert.equal(prior.opp,'ORL');
  assert.equal(next.opp,'WAS');
  assert.equal(next.closeCall,'Close call');
  assert.equal(driver.k,'ast');
  near(driver.shift,6.3);
  assert.equal(F.previewWeek(list,date,league.active,league.active).changes.length,0);
  assert.equal(F.previewWeek(list,date,league.active,league.presets.yahoo),null);
  assert.equal(F.previewWeek(list,date,league.presets.h2h9,draft),null);
  const unavailable=F.previewWeek(list,date,league.active,league.draft({...sleeper,tov:-100},true));
  assert.equal(unavailable.changes.length,0);
  assert.equal(unavailable.checked,0);
  assert.deepEqual([...unavailable.unrated].sort(),['C','SF','SG']);
});

test('a changed turnover penalty can move a weekly highlight into a tie, with partial coverage reported', () => {
  const d=structuredClone(data);
  const [team,first,last]=teams;
  d.games={'2026-12-21':[[team,first,'18:00']],'2026-12-24':[],'2026-12-27':[[last,team,'20:00']]};
  Object.assign(d.dv[first].PG,{pts:22,tov:1});
  Object.assign(d.dv[last].PG,{pts:25,tov:4});
  const league=config(),engine=fantasy(d,scout(d));
  const current=league.draft(weights([1,0,0,0,0,0,0]),true);
  const proposed=league.draft({...current.weights,tov:-1},true);
  const result=engine.previewWeek([{team,pos:'PG'}],'2026-12-27',current,proposed);
  assert.equal(result.truncated,true);
  assert.equal(result.dates.length,3);
  const [flip]=result.changes;
  assert.equal(flip.prior.opp,last);
  assert.equal(flip.next.opp,first);
  assert.equal(flip.next.closeCall,'Tied');
  assert.equal(flip.driver.k,'tov');
  near(flip.driver.shift,3);
});

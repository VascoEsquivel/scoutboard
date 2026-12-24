import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const scout = vm.runInNewContext(read('./engine.js') + '\ncreateScoutEngine;');
const fantasy = vm.runInNewContext(read('./fantasy-engine.js') + '\ncreateFantasyEngine;');
const data = {...JSON.parse(read('./snapshot.json')), dv: JSON.parse(read('./position.json')).data};
const E = scout(data);
const F = fantasy(data, E);
const roles = ['PG', 'SG', 'SF', 'PF', 'C'];
const keys = ['ast', 'stl', 'blk', 'reb', 'pm', 'pts'];
const player = (team, pos) => ({id: team + '-' + pos, name: 'My slot', team, pos});
const roster = Object.keys(data.teams).flatMap(t => roles.map(p => player(t, p)));

test('roster games face the correct defense and keep the same season split as the board', () => {
  const [away, home, time] = data.games[data.date][0];
  const list = [player(away, 'SG'), player(home, 'C')];
  const result = F.plan(list, data.date, 1, 'ast');
  assert.equal(result.dates.length, 1);
  assert.equal(result.truncated, false);
  for (const {player, games, best} of result.rows) {
    assert.equal(games.length, 1);
    assert.equal(best, games[0]);
    assert.equal(best.date, data.date);
    assert.equal(best.home, player.team === home);
    assert.equal(best.opp, player.team === home ? away : home);
    assert.equal(best.time, time);
    assert.equal(best.metric, best.metrics.ast);
    assert.deepEqual(Object.keys(best.metrics).sort(), [...keys].sort());
    for (const key of keys) {
      const m = best.metrics[key];
      assert.equal(m.t, best.opp);
      assert.equal(m.opp, player.team);
      assert.equal(m.p, player.pos);
      assert.equal(m.w, 0);
      assert.equal(m.v, data.dv[best.opp][player.pos][key]);
      assert.equal(m.offRank, null);
      assert.equal(m.rank, E.rank(best.opp, key, 0, player.pos));
      assert.equal(m.avg, E.mean(key, 0, player.pos));
    }
  }
});

test('all five positions and six categories use only the selected category for ordering and waivers', () => {
  const original = structuredClone(roster);
  for (const days of [1, 3, 7]) for (const key of keys) {
    const {dates, rows, streamers} = F.plan(roster, data.date, days, key);
    assert.equal(rows.length, 150);
    const games = dates.reduce((count, date) => count + data.games[date].length, 0);
    assert.equal(rows.reduce((n, row) => n + row.games.length, 0), games * 2 * roles.length);
    const slots = rows.filter(row => row.targets || row.watches).map(row => row.player.id);
    assert.deepEqual(Array.from(streamers, row => row.player.id), Array.from(slots));
    assert.ok(streamers.every(row => !row.player.name));
    for (const [i, row] of rows.entries()) {
      if (i) assert.ok(rows[i - 1].score >= row.score);
      const count = tier => row.games.filter(game => game.metric.tier === tier).length;
      assert.equal(row.targets, count('Target'));
      assert.equal(row.watches, count('Watch'));
      assert.equal(row.tough, count('Tough'));
      assert.equal(row.neutral, count('Neutral'));
      assert.equal(row.unrated, 0);
      assert.equal(row.best === null, !row.games.length);
      for (const game of row.games) {
        assert.ok(dates.includes(game.date));
        assert.equal(game.metric, game.metrics[key]);
        assert.ok(row.best.metric.score >= game.metric.score);
      }
    }
  }
  assert.deepEqual(roster, original);
});

test('a known off-day, missing dates, truncated coverage and back-to-backs stay distinct', () => {
  const games = {
    '2026-03-07': [['ATL', 'BOS', '19:00']],
    '2026-03-08': [['ATL', 'DEN', '20:00']],
    '2026-03-09': [],
    '2026-03-11': [['DEN', 'ATL', '20:30']]
  };
  const {plan} = fantasy({...data, games}, E);
  const list = [player('MIA', 'SG'), player('ATL', 'SF'), player('DEN', 'C')];
  const multi = plan(list, '2026-03-07', 3, 'blk');
  assert.deepEqual([...multi.dates], ['2026-03-07', '2026-03-08', '2026-03-09']);
  assert.equal(multi.truncated, false);
  const atl = multi.rows.find(r => r.player.team === 'ATL');
  assert.equal(atl.games[0].backToBack, null);
  assert.equal(atl.games[1].backToBack, true);
  assert.equal(multi.rows.find(r => r.player.team === 'DEN').games[0].backToBack, false);
  assert.equal(multi.rows.at(-1).player.team, 'MIA');
  assert.equal(multi.rows.at(-1).best, null);
  const holiday = plan(list, '2026-03-09', 1, 'blk');
  assert.equal(holiday.streamers.length, 0);
  assert.equal(holiday.truncated, false);
  assert.ok(holiday.rows.every(r => r.games.length === 0));
  const partial = plan(list, '2026-03-08', 3, 'blk');
  assert.equal(partial.truncated, true);
  assert.deepEqual([...partial.dates], ['2026-03-08', '2026-03-09']);
  const end = plan(list, '2026-03-11', 7, 'ast');
  assert.deepEqual([...end.dates], ['2026-03-11']);
  assert.equal(end.truncated, true);
  assert.equal(plan(list, '2026-02-30', 7, 'ast').dates.length, 0);
});

test('missing position samples retain the schedule and never borrow team data or recommend turnovers', () => {
  const d = structuredClone(data);
  delete d.dv.ATL.SG.stl;
  const {plan} = fantasy(d, scout(d));
  const [a] = d.games[d.date][0];
  const list = [player(a, 'SG'), player(a, 'ALL'), null, player('XXX', 'SG')];
  const incomplete = plan(list, d.date, 1, 'stl');
  assert.equal(incomplete.rows.length, 1);
  const row = incomplete.rows[0];
  assert.equal(row.games.length, 1);
  assert.equal(row.unrated, 1);
  assert.equal(row.best, null);
  assert.equal(row.games[0].metric, null);
  assert.ok(row.games[0].metrics.blk);
  assert.ok(incomplete.streamers.every(r => r.player.pos !== 'SG'));
  const risk = plan(list, d.date, 3, 'tov');
  assert.equal(risk.streamers.length, 0);
  assert.ok(risk.rows[0].games.every(g => g.metric === null && !('tov' in g.metrics)));
});

test('category opportunities favor repeat targets and keep the earliest tied game and each roster slot', () => {
  const ordered = Object.keys(data.teams).sort((a,b) => E.rank(a, 'ast', 0, 'PG') - E.rank(b, 'ast', 0, 'PG'));
  const [easy, ...others] = ordered;
  const [teamA, teamB] = others.slice(-2);
  const games = {
    '2026-12-31': [[teamA, easy, '20:00']],
    '2027-01-01': [[easy, teamB, '18:00']],
    '2027-01-02': [[easy, teamA, '19:00']]
  };
  const {plan} = fantasy({...data, games}, E);
  const list = [player(teamB, 'PG'), player(teamA, 'PG'), {...player(teamA, 'PG'), id: 'another-slot'}];
  const {rows, streamers} = plan(list, '2026-12-31', 3, 'ast');
  assert.deepEqual(Array.from(rows, r => r.targets), [2, 2, 1]);
  assert.equal(rows[0].best.date, '2026-12-31');
  assert.equal(rows[1].player.id, 'another-slot');
  assert.equal(streamers.filter(r => r.player.team === teamA && r.player.pos === 'PG').length, 1);
});

const weights = {pts: 1, reb: 1.25, ast: 1.5, pm: 0.5, stl: 3, blk: 3, tov: -1};
const ids = Object.keys(data.teams);
const sum = line => +(line.pts + 1.25 * line.reb + 1.5 * line.ast + 0.5 * line.pm
  + 3 * line.stl + 3 * line.blk - line.tov).toFixed(9);
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y);

test('signed fantasy totals, ranks and tiers match the full 30-team distribution for each position', () => {
  const games = {[data.date]: ids.slice(0, 15).map((team, i) => [team, ids[i + 15], '20:00'])};
  const d = {...data, games};
  const plan = fantasy(d, E).plan(roster, data.date, 1, 'fp', {weights});
  const synthetic = structuredClone(d);
  for (const t of ids) for (const pos of roles) synthetic.dv[t][pos].pts = sum(data.dv[t][pos]);
  const reference = scout(synthetic);
  assert.equal(plan.rows.length, 150);
  for (const row of plan.rows) {
    const {pos, team} = row.player;
    assert.equal(row.countedGames.length, 1);
    assert.equal(row.best.counted, true);
    const fp = row.best.metric;
    const expected = reference.recommend(row.best.opp, team, 0, pos, 'pts')[0];
    assert.equal(fp, row.best.metrics.fp);
    assert.equal(fp.k, 'fp');
    for (const property of ['t', 'opp', 'p', 'rank', 'tier', 'offRank', 'w', 'small']) {
      assert.equal(fp[property], expected[property]);
    }
    for (const property of ['v', 'avg', 'delta', 'lift', 'score']) close(fp[property], expected[property]);
  }
});

test('turnovers only reduce scores, decimal ties share rank and small real differences survive display rounding', () => {
  const d = structuredClone(data);
  const team = ids[0], [a, b, c, other] = ids.slice(1, 5);
  for (const t of ids) Object.assign(d.dv[t].PG, {pts: 1, reb: 0, ast: 0, tov: 0});
  Object.assign(d.dv[a].PG, {pts: 10, reb: 1, ast: 2});
  Object.assign(d.dv[b].PG, {pts: 10, reb: 3, ast: 1});
  Object.assign(d.dv[c].PG, {pts: 10, reb: 3, ast: 1, tov: 0.1});
  Object.assign(d.dv[other].PG, {pts: 10, reb: 3, ast: 1, tov: 1});
  d.games = {
    '2026-12-19': [[team, a, '19:00']],
    '2026-12-20': [[team, b, '19:00']],
    '2026-12-21': [[team, c, '19:00']]
  };
  const {plan} = fantasy(d, scout(d));
  const list = [player(team, 'PG')];
  const w = {pts: 1, reb: 0.1, ast: 0.2, pm: 0, stl: 0, blk: 0, tov: -0.01};
  const full = plan(list, d.date, 3, 'fp', {weights: w}).rows[0];
  assert.deepEqual(Array.from(full.games, g => g.metric.rank), [1, 1, 3]);
  assert.deepEqual(Array.from(full.games, g => g.metric.v), [10.5, 10.5, 10.499]);
  const noPenalty = plan(list, d.date, 3, 'ast', {weights: {...w, tov: 0}}).rows[0];
  assert.equal(noPenalty.games[2].metrics.fp.v, 10.5);
  assert.equal(noPenalty.games[2].metric.k, 'ast');
  assert.equal(full.games[2].metric.v, 10.499);
  assert.equal('fp' in plan(list, d.date, 1, 'ast').rows[0].best.metrics, false);
});

test('missing league values, malformed weights and favorable turnovers never get a fantasy ranking', () => {
  const invalid = [null, {}, {...weights, stl: NaN}, {...weights, blk: Infinity}, {...weights, pm: '1'},
    {...weights, pts: -1}, {...weights, tov: 1}, Object.fromEntries(Object.keys(weights).map(k => [k, 0]))];
  const [a] = data.games[data.date][0];
  for (const w of invalid) {
    const plan = F.plan([player(a, 'PG')], data.date, 1, 'fp', {weights: w});
    assert.equal(plan.streamers.length, 0);
    assert.equal(plan.rows[0].games[0].metric, null);
    assert.equal(plan.rows[0].best, null);
  }
  const d = structuredClone(data);
  delete d.dv[a].PG.tov; // Missing even from a defense outside our opponent.
  const rows = fantasy(d, scout(d)).plan([player(a, 'PG'), player(a, 'PF')], d.date, 1, 'fp', {weights}).rows;
  const missed = rows.find(r => r.player.pos === 'PG');
  assert.equal(missed.games[0].metrics.fp, null);
  assert.equal(missed.unrated, 1);
  assert.ok(rows.find(r => r.player.pos === 'PF').best.metric);
});

test('full week includes Monday through Sunday around the selected Tuesday', () => {
  const week = F.plan(roster, '2026-12-22', 7, 'fp', {weekly: true, fullWeek: true, weights});
  assert.equal(week.weekStart, '2026-12-21');
  assert.equal(week.weekEnd, '2026-12-27');
  assert.equal(week.truncated, false);
  assert.deepEqual([...week.dates], [21, 22, 23, 24, 25, 26, 27].map(day => '2026-12-' + day));
  const slot = week.rows.find(r => r.player.id === 'BKN-PF');
  assert.equal(slot.best.date, '2026-12-26');
  assert.equal(slot.best.opp, 'NOP');
  assert.deepEqual([...slot.countedGames], [slot.best]);
});

test('the weekly planner distinguishes exact ties from input precision in Sleeper points', () => {
  const scoring = {pts:.5,reb:1,ast:1,pm:.5,stl:2,blk:2,tov:-1};
  const {rows} = F.plan(roster, '2026-12-22', 7, 'fp', {weekly:true, fullWeek:true, weights:scoring});
  assert.equal(rows.filter(row=>row.best.closeCall).length,42);
  assert.equal(rows.filter(row=>row.best.closeCall==='Tied').length,15);
  assert.equal(rows.find(row=>row.player.id==='DAL-PG').best.closeCall,'Close call');
  assert.equal(rows.find(row=>row.player.id==='BKN-PF').best.closeCall,undefined);
});

test('dual roles compare like-for-like and contribute one selected position to the weekly plan', () => {
  const slot={...player('TOR','SG'),positions:['SG','SF']};
  const opts={weekly:true,fullWeek:true,weights:{pts:.5,reb:1,ast:1,pm:.5,stl:2,blk:2,tov:-1}};
  for (const pos of slot.positions) {
    const plan=F.plan([{...slot,pos}], '2026-12-22', 7, 'fp', opts);
    assert.equal(plan.rows.length,1);
    const [row]=plan.rows;
    assert.deepEqual(Array.from(row.rolePicks, role=>[role.pos,role.best.opp,role.best.date]),
      [['SG','ORL','2026-12-26'],['SF','WAS','2026-12-22']]);
    assert.equal(row.countedGames.length,1);
    assert.equal(row.best,row.rolePicks.find(role=>role.pos===pos).best);
    assert.ok(row.games.every(game=>game.metric.p===pos));
    assert.equal(row.best.opp,pos==='SG'?'ORL':'WAS');
  }
  const [category]=F.plan([slot],'2026-12-22',1,'ast').rows;
  assert.ok(category.rolePicks.every(r=>r.best.opp==='WAS'&&r.best.metric.k==='ast'));
  assert.equal(slot.pos,'SG');
});

test('partial full week preserves calendar boundaries and flags missing coverage', () => {
  const week = F.plan(roster, '2026-12-19', 7, 'fp', {weekly: true, fullWeek: true, weights});
  assert.equal(week.weekStart, '2026-12-14');
  assert.equal(week.weekEnd, '2026-12-20');
  assert.equal(week.truncated, true);
  assert.deepEqual([...week.dates], Object.keys(data.games).filter(d => d >= week.weekStart && d <= week.weekEnd).sort());
});

test('weekly choices keep every scheduled game but count only the strongest game per Monday-Sunday week', () => {
  const d = structuredClone(data);
  const [team, easy, hard, next] = ids;
  for (const t of ids) Object.assign(d.dv[t].PG, {pts: 20, reb: 0, ast: 0, pm: 0, stl: 0, blk: 0, tov: 0});
  d.dv[easy].PG.pts = 40;
  d.dv[hard].PG.pts = 1;
  d.dv[next].PG.pts = 35;
  d.games = {
    '2026-12-18': [[team, hard, '18:00']],
    '2026-12-19': [[easy, team, '18:00']],
    '2026-12-20': [[team, easy, '18:00']],
    '2026-12-21': [[next, team, '18:00']],
    '2026-12-22': [[team, hard, '18:00']],
    '2026-12-23': [],
    '2026-12-24': []
  };
  const {plan} = fantasy(d, scout(d));
  const list = [player(team, 'PG')];
  const weekly = plan(list, '2026-12-18', 7, 'fp', {weights, weekly: true}).rows[0];
  const daily = plan(list, '2026-12-18', 7, 'fp', {weights}).rows[0];
  assert.equal(weekly.games.length, 5);
  assert.deepEqual(Array.from(weekly.games, g => g.counted), [false, true, false, true, false]);
  assert.deepEqual(Array.from(weekly.countedGames, g => g.date), ['2026-12-19', '2026-12-21']);
  assert.equal(weekly.best, weekly.games[1]);
  assert.equal(weekly.targets, 2);
  assert.equal(weekly.tough, 0);
  assert.equal(daily.countedGames.length, 5);
  assert.equal(daily.targets, 3);
  assert.equal(daily.tough, 2);
  const missing = plan(list, '2026-12-18', 7, 'fp', {weekly: true}).rows[0];
  assert.equal(missing.best, null);
  assert.equal(missing.countedGames.length, 0);
});

test('weekly ties prefer a better matchup to an extra neutral game', () => {
  const d = structuredClone(data);
  const [a, b, strong, medium, normal] = ids;
  for (const t of ids) d.dv[t].C.ast = 3;
  d.dv[strong].C.ast = 5;
  d.dv[medium].C.ast = 4;
  d.games = {
    '2026-12-19': [[a, strong, '18:00'], [b, medium, '20:00']],
    '2026-12-20': [],
    '2026-12-21': [[b, normal, '19:00']]
  };
  const {plan} = fantasy(d, scout(d));
  const list = [player(a, 'C'), player(b, 'C')];
  const weekly = plan(list, d.date, 3, 'ast', {weekly: true}).rows;
  assert.equal(weekly[0].player.team, a);
  assert.equal(weekly[1].neutral, 1);
  assert.equal(plan(list, d.date, 3, 'ast').rows[0].player.team, b);
});

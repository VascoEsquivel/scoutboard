import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {pageModel, rawAllowance, tenGames} from './synthetic-league.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const scout = vm.runInNewContext(read('./engine.js') + '\ncreateScoutEngine;');
const fantasy = vm.runInNewContext(read('./fantasy-engine.js') + '\ncreateFantasyEngine;');
const runtime = vm.runInNewContext(read('./model-runtime.js') + '\ncreateMatchupModel;');
const data = {...JSON.parse(read('./snapshot.json')), dv: JSON.parse(read('./position.json')).data};
const E = scout(data);
const F = fantasy(data, E);
const roles = ['PG', 'SG', 'SF', 'PF', 'C'], groups = ['G', 'F', 'C'];
const groupOf = {PG: 'G', SG: 'G', SF: 'F', PF: 'F', C: 'C'};
const keys = ['ast', 'stl', 'blk', 'reb', 'pm', 'pts'];
const player = (team, pos) => ({id: team + '-' + pos, name: 'My slot', team, pos});
const roster = Object.keys(data.teams).flatMap(t => roles.map(p => player(t, p)));

test('roster games face the correct defense and use the season totals for the position’s group', () => {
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
      const g = groupOf[player.pos], raw = rawAllowance(data.dv, best.opp, g, key);
      assert.equal(m.p, g);
      assert.equal(m.w, 0);
      assert.equal(m.sample, data.dv[best.opp].n);
      assert.equal(m.offRank, null);
      assert.deepEqual([m.v, m.avg, m.lift, m.rank], [raw.v, raw.avg, raw.lift, raw.rank]);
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
    // Waivers list each group once. Both of its positions carry the same numbers.
    const slots = rows.filter(row => row.targets || row.watches).map(({player}) => player.team + '-' + groupOf[player.pos]);
    assert.deepEqual(Array.from(streamers, row => row.player.id), [...new Set(slots)]);
    assert.ok(streamers.every(row => groups.includes(row.player.pos)));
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
  delete d.dv.ATL.G.stl;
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
  assert.ok(incomplete.streamers.length && incomplete.streamers.every(r => r.player.pos !== 'G'));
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
  assert.equal(streamers.filter(r => r.player.team === teamA && r.player.pos === 'G').length, 1);
});

const weights = {pts: 1, reb: 1.25, ast: 1.5, pm: 0.5, stl: 3, blk: 3, tov: -1};
const ids = Object.keys(data.teams);
const sum = line => +(line.pts + 1.25 * line.reb + 1.5 * line.ast + 0.5 * line.pm
  + 3 * line.stl + 3 * line.blk - line.tov).toFixed(9);
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y);

test('signed fantasy totals, ranks and tiers match the full 30-team distribution for each group', () => {
  const games = {[data.date]: ids.slice(0, 15).map((team, i) => [team, ids[i + 15], '20:00'])};
  const d = {...data, games};
  const plan = fantasy(d, E).plan(roster, data.date, 1, 'fp', {weights});
  const synthetic = structuredClone(d);
  for (const t of ids) for (const g of groups) synthetic.dv[t][g].pts = sum(data.dv[t][g]);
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
  const d = tenGames(data);
  const team = ids[0], [a, b, c, other] = ids.slice(1, 5);
  for (const t of ids) Object.assign(d.dv[t].G, {pts: 10, reb: 0, ast: 0, tov: 0});
  Object.assign(d.dv[a].G, {pts: 100, reb: 10, ast: 20});
  Object.assign(d.dv[b].G, {pts: 100, reb: 30, ast: 10});
  Object.assign(d.dv[c].G, {pts: 100, reb: 30, ast: 10, tov: 1});
  Object.assign(d.dv[other].G, {pts: 100, reb: 30, ast: 10, tov: 10});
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
  delete d.dv[a].G.tov; // Missing even from a defense outside our opponent.
  const {rows, unratedPositions} = fantasy(d, scout(d)).plan([player(a, 'PG'), player(a, 'PF')], d.date, 1, 'fp', {weights});
  assert.deepEqual([...unratedPositions], ['G']);
  const missed = rows.find(r => r.player.pos === 'PG');
  assert.equal(missed.games[0].metrics.fp, null);
  assert.equal(missed.unrated, 1);
  assert.ok(rows.find(r => r.player.pos === 'PF').best.metric);
});

test('without position numbers the calendar stays, and nothing is rated or suggested', () => {
  const d = {...data, dv: null}, {plan, previewWeek} = fantasy(d, scout(d)), week = {weekly: true, fullWeek: true, weights};
  for (const key of ['fp', 'ast']) {
    const {rows, streamers, unratedPositions, dates} = plan([...roster].reverse(), '2026-12-22', 7, key, week);
    assert.equal(dates.length, 7);
    assert.equal(rows.length, 150);
    assert.ok(rows.some(r => r.games.length));
    assert.ok(rows.every(r => r.best === null && r.games.every(g => g.metric === null)));
    assert.deepEqual(Array.from(rows).filter(r => r.player.team === 'TOR').map(r => r.player.pos), roles);
    assert.equal(streamers.length, 0);
    assert.deepEqual([...unratedPositions], groups);
  }
  const {checked, unrated, changes} = previewWeek(roster, '2026-12-22', week, {...week, weights: {...weights, ast: 3}});
  assert.deepEqual([checked, [...unrated].sort(), changes.length], [0, ['C', 'F', 'G'], 0]);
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

test('the weekly planner tells exact ties and close calls from clear picks in Sleeper points', () => {
  const scoring = {pts:.5,reb:1,ast:1,pm:.5,stl:2,blk:2,tov:-1}, seen = {};
  const {rows} = F.plan(roster, '2026-12-22', 7, 'fp', {weekly:true, fullWeek:true, weights:scoring});
  // A tenth in every stat is worth 0.8 points here.
  for (const {player, games, best} of rows) {
    const [first, second] = games.map(g => rawAllowance(data.dv, g.opp, groupOf[player.pos], scoring).v).sort((a, b) => b - a);
    const wanted = first === second ? 'Tied' : first - second <= .8 ? 'Close call' : undefined;
    assert.equal(best.closeCall, wanted, player.id);
    seen[wanted] = (seen[wanted] || 0) + 1;
  }
  assert.deepEqual(seen, {Tied:11, 'Close call':21, undefined:118});
  assert.equal(rows.find(row=>row.player.id==='LAL-PG').best.closeCall,'Close call');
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
      [['SG','WAS','2026-12-22'],['SF','ORL','2026-12-26']]);
    assert.equal(row.countedGames.length,1);
    assert.equal(row.best,row.rolePicks.find(role=>role.pos===pos).best);
    assert.ok(row.games.every(game=>game.metric.p===groupOf[pos]));
    assert.equal(row.best.opp,pos==='SG'?'WAS':'ORL');
  }
  const [category]=F.plan([slot],'2026-12-22',1,'ast').rows;
  assert.ok(category.rolePicks.every(r=>r.best.opp==='WAS'&&r.best.metric.k==='ast'));
  assert.equal(slot.pos,'SG');
  // Two players of one team and group always tie. Their positions put them in order.
  for (const list of [['SG','PG','G'],['G','PG','SG']]) {
    assert.deepEqual(Array.from(F.plan(list.map(pos=>player('TOR',pos)),'2026-12-22',7,'fp',opts).rows,row=>row.player.pos),['PG','SG','G']);
  }
  // Positions of one group share their numbers, so they count as one role, shown at the chosen position.
  const picks=(pos,positions)=>F.plan([{...slot,pos,positions}],'2026-12-22',7,'fp',opts).rows[0].rolePicks?.map(role=>[role.pos,[...role.positions]]);
  assert.equal(picks('SG',['PG','SG']),undefined);
  assert.equal(picks('PF',['SF','PF']),undefined);
  assert.deepEqual(Array.from(picks('SG',['PG','SG','SF'])),[['SG',['PG','SG']],['SF',['SF']]]);
  assert.deepEqual(Array.from(picks('F',['G','F'])),[['G',['G']],['F',['F']]]);
});

test('partial full week preserves calendar boundaries and flags missing coverage', () => {
  const week = F.plan(roster, '2026-12-19', 7, 'fp', {weekly: true, fullWeek: true, weights});
  assert.equal(week.weekStart, '2026-12-14');
  assert.equal(week.weekEnd, '2026-12-20');
  assert.equal(week.truncated, true);
  assert.deepEqual([...week.dates], Object.keys(data.games).filter(d => d >= week.weekStart && d <= week.weekEnd).sort());
});

test('weekly choices keep every scheduled game but count only the strongest game per Monday-Sunday week', () => {
  const d = tenGames(data);
  const [team, easy, hard, next] = ids;
  for (const t of ids) Object.assign(d.dv[t].G, {pts: 200, reb: 0, ast: 0, pm: 0, stl: 0, blk: 0, tov: 0});
  d.dv[easy].G.pts = 400;
  d.dv[hard].G.pts = 10;
  d.dv[next].G.pts = 350;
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
  const d = tenGames(data);
  const [a, b, strong, medium, normal] = ids;
  for (const t of ids) d.dv[t].C.ast = 30;
  d.dv[strong].C.ast = 50;
  d.dv[medium].C.ast = 40;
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

test('with a model on, picks follow the adjusted gap and say how often they beat the next best game', () => {
  const plain = x => JSON.parse(JSON.stringify(x)), codes = Object.keys(data.teams);
  const weights = {pts: .5, reb: 1, ast: 1, pm: .5, stl: 2, blk: 2, tov: -1}, week = {weekly: true, fullWeek: true, weights};
  const labels = new Set(), tiers = {raw: new Set(), strict: new Set()};
  const rate = (model, team, pos, what) => model.rate(team, groupOf[pos], what, rawAllowance(data.dv, team, groupOf[pos], what));
  // Both Target rules, for one stat and for fantasy points.
  for (const rule of ['raw', 'strict']) for (const key of ['fp', 'ast', 'blk']) for (const picks of [true, false]) {
    const model = runtime({...data, model: pageModel(codes, {picks}, {stats: rule, fp: rule})}), engine = fantasy(data, scout(data, model));
    const {rows, streamers} = engine.plan(roster, '2026-12-22', 7, key, week), tested = picks && key === 'fp', order = g => tested ? g.metric.adj.lift : g.metric.score;
    assert.equal(rows.length, 150);
    for (const {player, games, countedGames, best} of rows) {
      const what = key === 'fp' ? weights : key;
      for (const g of games) {
        assert.deepEqual(plain(g.metric.adj), plain(rate(model, g.opp, player.pos, what)));
        assert.equal(g.metric.tier, g.metric.adj.tier);
        tiers[rule].add(g.metric.tier);
        assert.equal(g.closeCall, undefined);
      }
      const [pick, ...more] = countedGames;
      assert.equal(more.length, 0);
      assert.equal(best, pick);
      const others = games.filter(g => g !== pick);
      assert.ok(others.every(g => order(pick) >= order(g)));
      if (!others.length) { assert.equal(pick.call, undefined); continue; }
      const {next, ...call} = pick.call;
      assert.equal(order(next), Math.max(...others.map(order)));
      assert.deepEqual(plain(call), plain(model.call(groupOf[player.pos], what, pick.opp, next.opp)));
      assert.ok(tested ? call.chance >= 50 && !call.note : call.chance === null && call.text === 'Toss-up' && call.note);
      labels.add(call.label);
    }
    // Waivers list the teams and groups whose counted game is a Target or Watch under the model's tiers.
    const wanted = rows.filter(r => ['Target', 'Watch'].includes(r.best.metric.adj.tier)).map(({player}) => player.team + '-' + groupOf[player.pos]);
    assert.deepEqual([...streamers].map(r => r.player.id).sort(), [...new Set(wanted)].sort());
  }
  for (const seen of Object.values(tiers)) assert.ok(seen.has('Watch') && seen.has('Neutral'), [...seen].join());
  assert.ok(labels.has('Lean') || labels.has('Edge'));
  // A changed weight explains a switched pick by the adjusted difference between the two games.
  const model = runtime({...data, model: pageModel(codes)}), engine = fantasy(data, scout(data, model));
  const {changes} = engine.previewWeek(roster, '2026-12-22', week, {...week, weights: {...weights, ast: 6}});
  assert.ok(changes.length);
  for (const {player, prior, next, driver, labels} of changes) {
    assert.equal(driver.k, 'ast');
    assert.ok(Math.abs(driver.shift - 5 * model.between(groupOf[player.pos], 'ast', next.opp, prior.opp)) < 1e-9);
    assert.equal(labels, undefined);
  }
  // Without tested chances, picks go by label first. A label that moved is then the reason given.
  const waiting = runtime({...data, model: pageModel(codes, {picks: false})}), careful = fantasy(data, scout(data, waiting)), kinds = [0, 0];
  for (const heavier of [{...weights, ast: 6}, {...weights, blk: 0, reb: 3}]) for (const {player, prior, next, driver, labels} of careful.previewWeek(roster, '2026-12-22', week, {...week, weights: heavier}).changes) {
    const [from, to] = [weights, heavier].map(w => [prior, next].map(g => rate(waiting, g.opp, player.pos, w).tier));
    const moved = [prior, next].flatMap((g, i) => from[i] === to[i] ? [] : [[g.opp, from[i], to[i]]]);
    kinds[+!!labels]++;
    if (labels) { assert.deepEqual(plain(labels), moved); assert.ok(moved.length); }
    // Otherwise both games carried one label throughout, and the size decided.
    else { assert.deepEqual([from[0], to[0]], [from[1], to[1]]); assert.ok(driver.shift > 0); }
  }
  assert.ok(kinds[0] && kinds[1], kinds.join(' '));
});

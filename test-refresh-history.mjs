import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { refreshHistory, validateHistory } from './refresh-history.mjs';
import { scheduleSource } from './refresh-schedule.mjs';

const json = async file => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const snapshot = await json('snapshot.json');
const history = await json('history.json');
const codes = Object.keys(snapshot.teams);
const opener = '2026-10-20';
const cut = through => ({ through, source: scheduleSource, games: history.games.filter(g => g.date <= through) });

test('the original 424 games match the December 18 opponent shooting snapshot through its cutoff', () => {
  validateHistory(history, codes);
  const initial = cut('2026-12-20');
  assert.equal(initial.games.length, 424);
  assert.ok(initial.games.every(g => g.id !== '401909456'));
  assert.equal(snapshot.boxDate, '2026-12-18');
  const { games } = cut(snapshot.boxDate);
  assert.equal(games.length, 410);
  for (const code of codes) {
    const opponents = games.filter(g => g.away === code || g.home === code)
      .map(g => g.away === code ? g.h : g.a);
    const expected = snapshot.box[code];
    assert.equal(opponents.length, expected.gp, code);
    for (const field of ['pm', 'pa']) {
      const mean = opponents.reduce((total, row) => total + row[field], 0) / opponents.length;
      assert.ok(Math.abs(mean - expected.windows[0][field]) <= 0.05 + 1e-10, `${code} ${field}`);
    }
  }
});

function scoreboard(date, days = [date]) {
  const league = {
    id: '46', slug: 'nba', calendarType: 'day', calendarIsWhitelist: true,
    calendarStartDate: '2026-09-30T07:00Z', calendarEndDate: '2027-06-26T06:59Z',
    calendar: [...new Set([opener, ...days])].map(day => `${day}T08:00Z`)
  };
  const id = date.replaceAll('-', '');
  const tip = `${date}T23:30Z`;
  const status = () => ({ type: { name: 'STATUS_FINAL', completed: true } });
  function competitor(homeAway, abbreviation, pts) {
    const values = {
      avgRebounds: '42.0', rebounds: 42, assists: 23, points: pts, fieldGoalsMade: 40,
      freeThrowsMade: pts - 90, fieldGoalsAttempted: 86, threePointFieldGoalsMade: 10,
      threePointFieldGoalsAttempted: 35
    };
    return {
      homeAway, team: { abbreviation }, score: String(pts),
      statistics: Object.entries(values).map(([name, value]) => ({ name, displayValue: String(value) }))
    };
  }
  const event = {
    id, date: tip, status: status(), season: { type: 2, year: 2027, slug: 'regular-season' },
    competitions: [{
      id, date: tip, startDate: tip, timeValid: true, status: status(), notes: [],
      competitors: [competitor('home', 'WSH', 105), competitor('away', 'GS', 99)]
    }]
  };
  return { leagues: [league], events: days.includes(date) ? [event] : [] };
}

async function tempHistory(t, through) {
  const dir = await mkdtemp(join(tmpdir(), 'scoutboard-history-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, 'history.json');
  if (through) await writeFile(output, JSON.stringify(cut(through)));
  return output;
}

test('only fetches completed ET days, starts at the opener, skips confirmed off days and resumes', async t => {
  const output = await tempHistory(t);
  const seen = [];
  const load = async day => {
    seen.push(day);
    return scoreboard(day, [opener, '2026-10-22', '2026-10-23']);
  };
  const run = timestamp => refreshHistory({ output, load, now: () => new Date(timestamp) });
  await assert.rejects(run('2026-10-21T03:59:59Z'), /has not started/);
  assert.deepEqual(seen, []);
  const before = await run('2026-10-23T03:59:59Z');
  assert.equal(before.through, '2026-10-21');
  assert.deepEqual(seen, [opener]);
  assert.deepEqual(before.games[0], {
    id: '20261020', date: opener, away: 'GSW', home: 'WAS',
    a: { pm: 10, pa: 35, pts: 99, ast: 23, reb: 42 },
    h: { pm: 10, pa: 35, pts: 105, ast: 23, reb: 42 }
  });
  const after = await run('2026-10-23T04:00:00Z');
  assert.equal(after.through, '2026-10-22');
  assert.equal(after.games.length, 2);
  assert.deepEqual(await run('2026-10-23T04:01:00Z'), after);
  await assert.rejects(run('2026-10-22T12:00:00Z'), /beyond/);
  assert.deepEqual(seen, [opener, '2026-10-22']);
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), after);
});

test('a verified off day advances the cutoff without adding a game', async t => {
  const output = await tempHistory(t, '2026-11-25');
  const after = await refreshHistory({
    output, now: () => new Date('2026-11-27T12:00Z'), load: day => scoreboard(day, [])
  });
  assert.equal(after.through, '2026-11-26');
  assert.deepEqual(after.games, cut('2026-11-25').games);
});

test('excludes the NBA Cup championship even though the provider calls it regular season', async t => {
  const output = await tempHistory(t, '2026-12-10');
  const load = day => {
    const body = scoreboard(day);
    const event = body.events[0];
    event.id = event.competitions[0].id = '401909456';
    event.competitions[0].notes.push({ headline: 'NBA Cup Championship' });
    return body;
  };
  const after = await refreshHistory({ output, load, now: () => new Date('2026-12-12T12:00Z') });
  assert.deepEqual(after, cut('2026-12-11'));
});

test('a partial refresh never damages the previous file', async t => {
  const output = await tempHistory(t, opener);
  const before = await readFile(output, 'utf8');
  for (const fail of [
    () => { throw new Error('disconnected'); },
    body => { body.events = []; },
    (_, event) => { event.status.type.completed = false; },
    (_, event, game) => { game.status.type.name = event.status.type.name = 'STATUS_IN_PROGRESS'; },
    (_, event) => { event.season.year = 2025; },
    (_, event) => { event.season.type = 1; },
    (_, event, game) => { event.id = game.id = '20261021'; },
    (_, event, game) => { game.competitors[0].statistics.pop(); },
    (_, event, game) => { game.competitors[0].score = '101'; }
  ]) {
    const load = day => {
      const body = scoreboard(day, ['2026-10-21', '2026-10-22']);
      if (day === '2026-10-22') fail(body, body.events[0], body.events[0].competitions[0]);
      return body;
    };
    await assert.rejects(refreshHistory({ output, load, now: () => new Date('2026-10-23T12:00Z') }),
      /2026-10-22/);
    assert.equal(await readFile(output, 'utf8'), before);
  }
  assert.deepEqual(await readdir(join(output, '..')), ['history.json']);
});

test('validates stored data without relying on the current date', () => {
  for (const change of [
    h => { h.source = 'https://example.org'; },
    h => { h.through = '2027-04-12'; },
    h => { h.through = '2026-02-30'; },
    h => { h.games.reverse(); },
    h => { h.games[0].id = h.games[1].id; },
    h => { h.games[0].id = '401909456'; },
    h => { h.games[0].away = 'ZZZ'; },
    h => { h.games[0].home = h.games[1].away; },
    h => { h.games[0].a.pa = -1; },
    h => { h.games[0].a.pm = 90; },
    h => { h.games[0].h.pts = h.games[0].a.pts; },
    h => { h.games[0].a.ast = 9.2; },
    h => { h.games.at(-1).date = '2026-10-24'; }
  ]) {
    const bad = structuredClone(cut('2026-10-22'));
    change(bad);
    assert.throws(() => validateHistory(bad, codes));
  }
});

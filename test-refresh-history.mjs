import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fromSummary, playerLines } from './final-box.mjs';
import { emptyLog, mergeLines, serializeLog, validatePlayerLog, writePlayerLog } from './player-log.mjs';
import { refreshHistory, serializeHistory, validateHistory, warning } from './refresh-history.mjs';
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

// ESPN summaries whose player lines rebuild the scoreboard fixture exactly:
// 40-86 shooting, 10-35 threes, 42 rebounds, 23 assists, 99 or 105 points.
// Rows: [pos, starter, min, fgm, fga, pm, pa, ftm, fta, reb, ast, tov, stl, blk].
const labels = ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK', 'OREB', 'DREB', 'PF', '+/-'];
const roster = ft => [
  ['G', true, 36, 9, 19, 3, 8, ft, ft + 1, 4, 8, 3, 2, 0], ['G', true, 34, 7, 15, 2, 7, 2, 2, 3, 5, 2, 1, 0],
  ['F', true, 33, 6, 13, 2, 6, 1, 2, 7, 3, 2, 1, 1], ['F', true, 32, 5, 11, 1, 4, 1, 1, 8, 2, 1, 0, 1],
  ['C', true, 30, 6, 9, 0, 0, 2, 4, 10, 2, 2, 1, 2], ['G', false, 27, 3, 9, 1, 5, 0, 0, 3, 2, 1, 1, 0],
  ['F', false, 26, 2, 6, 1, 4, 0, 0, 4, 1, 1, 0, 0], ['C', false, 22, 2, 4, 0, 1, 0, 1, 3, 0, 0, 0, 1]
];
const firstId = { GSW: 1000, WAS: 2000 };

// The leaders' free throws set the score: 3 makes give 99 points, 9 give 105.
function summary(g, [awayFt, homeFt] = [3, 9]) {
  const competitors = [], teams = [], players = [];
  for (const [side, ft] of [['away', awayFt], ['home', homeFt]]) {
    const code = g[side], team = { abbreviation: code }, specs = roster(ft);
    const sum = i => specs.reduce((n, s) => n + s[i], 0);
    const [fgm, fga, pm, pa, ftm, fta, reb, ast, tov, stl, blk] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(sum);
    competitors.push({ team, homeAway: side, score: String(2 * fgm + pm + ftm) });
    const totals = {
      'fieldGoalsMade-fieldGoalsAttempted': `${fgm}-${fga}`, 'freeThrowsMade-freeThrowsAttempted': `${ftm}-${fta}`,
      'threePointFieldGoalsMade-threePointFieldGoalsAttempted': `${pm}-${pa}`, offensiveRebounds: 9,
      defensiveRebounds: reb - 9, totalRebounds: reb, assists: ast, blocks: blk, steals: stl, turnovers: tov + 1
    };
    teams.push({ team, statistics: Object.entries(totals).map(([name, v]) => ({ name, displayValue: String(v) })) });
    const athletes = specs.map(([pos, starter, min, fgm, fga, pm, pa, ftm, fta, reb, ast, tov, stl, blk], i) => ({
      active: true, starter, didNotPlay: false, reason: "COACH'S DECISION", ejected: false,
      athlete: { id: String(firstId[code] + i + 1), displayName: `${code} Player ${i + 1}`, position: { abbreviation: pos } },
      stats: [min, 2 * fgm + pm + ftm, `${fgm}-${fga}`, `${pm}-${pa}`, `${ftm}-${fta}`, reb, ast, tov, stl, blk, 1, reb - 1,
        2, '+1'].map(String)
    }));
    athletes.push({
      active: false, starter: false, didNotPlay: true, reason: 'ILLNESS', ejected: false, stats: [],
      athlete: { id: String(firstId[code] + 9), displayName: `${code} Reserve`, position: { abbreviation: 'C' } }
    });
    players.push({ team, statistics: [{ labels: [...labels], athletes }] });
  }
  const status = { type: { name: 'STATUS_FINAL', completed: true } };
  return {
    header: { id: g.id, season: { type: 2, year: 2027 }, competitions: [{ status, date: `${g.date}T23:30Z`, competitors }] },
    boxscore: { teams, players }
  };
}

const linesFor = g => {
  const raw = summary(g);
  return playerLines(g, raw, fromSummary(g, raw));
};

// History through the opener, without a player log yet. Games fall on
// October 20, 22 and 24; the 21st and 23rd are verified off days.
async function lockstep(t) {
  const output = await tempHistory(t);
  const messages = [];
  const days = [opener, '2026-10-22', '2026-10-24'];
  const run = (timestamp, loadSummary = async g => summary(g)) => refreshHistory({
    output, now: () => new Date(timestamp), load: day => scoreboard(day, days), loadSummary,
    log: { log: message => messages.push(message) }
  });
  const first = await run('2026-10-21T12:00Z');
  return { output, playerLog: join(dirname(output), 'player-log.json'), messages, run, first };
}

test('a matching player log moves in lockstep with history, off days included', async t => {
  const { output, playerLog, messages, run, first } = await lockstep(t);
  const dir = dirname(output);
  assert.equal(first.through, opener);
  assert.equal(first.games[0].a.fga, 86);
  assert.deepEqual(messages, []);
  assert.deepEqual(await readdir(dir), ['history.json']);
  let expected = mergeLines(emptyLog(opener), '20261020', linesFor(first.games[0]));
  await writePlayerLog(playerLog, expected);
  const second = await run('2026-10-23T12:00Z');
  assert.deepEqual(second.games.map(g => g.id), ['20261020', '20261022']);
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), second);
  expected = { ...mergeLines(expected, '20261022', linesFor(second.games[1])), through: '2026-10-22' };
  const text = await readFile(playerLog, 'utf8');
  assert.equal(text, serializeLog(expected));
  assert.ok(validatePlayerLog(JSON.parse(text), second));
  assert.deepEqual(JSON.parse(text).games['20261022'].dnp, [[1009, 0, 1], [2009, 1, 1]]);
  // An off day moves only the cutoff.
  const third = await run('2026-10-24T12:00Z');
  assert.equal(third.through, '2026-10-23');
  assert.equal(third.games.length, 2);
  assert.equal(await readFile(playerLog, 'utf8'), serializeLog({ ...expected, through: '2026-10-23' }));
  assert.deepEqual(messages, [
    'Player log extended through 2026-10-22 with 1 new game.',
    'Player log extended through 2026-10-23 with 0 new games.'
  ]);
  // Up to date: only the saved games of the last three ET days are downloaded
  // again. Nothing changed, so nothing is written, not even history in another
  // layout, and nothing is reported. A failed refresh writes neither file.
  await writeFile(output, JSON.stringify(third));
  const files = () => Promise.all([readFile(output, 'utf8'), readFile(playerLog, 'utf8')]);
  const before = await files();
  const requested = [];
  assert.deepEqual(await run('2026-10-24T13:00Z', async g => {
    requested.push(g.id);
    return summary(g);
  }), third);
  assert.deepEqual(requested, ['20261022']);
  assert.deepEqual(await files(), before);
  await assert.rejects(refreshHistory({
    output, now: () => new Date('2026-10-25T12:00Z'), log: { log: message => messages.push(message) },
    load: () => {
      throw new Error('disconnected');
    }
  }), /2026-10-24: disconnected/);
  assert.deepEqual(await files(), before);
  assert.equal(messages.length, 2);
  assert.deepEqual((await readdir(dir)).sort(), ['history.json', 'player-log.json']);
});

test('history is written alone when the player log is missing, unreadable or out of step', async t => {
  for (const { write, reason } of [
    {},
    { write: file => writeFile(file, '{"season":2027,'), reason: /Player log is not valid JSON\. [^\n%]+/ },
    { write: file => writeFile(file, JSON.stringify({ ...emptyLog(opener), season: 2026 })),
      reason: /Player log season must be 2027/ },
    // The report card's coverage check: one game of one is needed.
    { write: file => writePlayerLog(file, emptyLog(opener)),
      reason: /Player log covers 0 of 1 games, fewer than the 1 \(98%25\) the report card needs/ },
    { write: file => writePlayerLog(file, emptyLog('2026-10-19')),
      reason: /Player log ends 2026-10-19 but history ends 2026-10-20/ },
    { write: mkdir, reason: /EISDIR: [^\n%]+/ }
  ]) {
    const { output, playerLog, messages, run } = await lockstep(t);
    await write?.(playerLog);
    const before = write && write !== mkdir ? await readFile(playerLog, 'utf8') : null;
    const second = await run('2026-10-23T12:00Z');
    assert.equal(second.through, '2026-10-22');
    assert.equal(second.games.length, 2);
    assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), second);
    if (!write) {
      // No log: no warning, and none is created.
      assert.deepEqual(messages, []);
      assert.deepEqual(await readdir(dirname(output)), ['history.json']);
      continue;
    }
    assert.equal(messages.length, 1);
    assert.match(messages[0],
      new RegExp(`^::warning::Player log not extended \\(${reason.source}\\); refresh-players will backfill\\.$`));
    if (before !== null) assert.equal(await readFile(playerLog, 'utf8'), before);
  }
});

test('a player line failure in a new game still writes history and leaves the log as it was', async t => {
  const { output, playerLog, messages, run, first } = await lockstep(t);
  await writePlayerLog(playerLog, mergeLines(emptyLog(opener), '20261020', linesFor(first.games[0])));
  const before = await readFile(playerLog, 'utf8');
  const requested = [];
  const second = await run('2026-10-23T12:00Z', async g => {
    requested.push(g.id);
    const raw = summary(g);
    raw.boxscore.players[0].statistics[0].athletes[0].athlete.position.abbreviation = 'PG';
    return raw;
  });
  // The new game, then the saved game of October 20, re-checked with the same fault.
  assert.deepEqual(requested, ['20261022', '20261020']);
  assert.deepEqual(second.games.map(g => [g.id, g.a.fga, g.h.fta]), [['20261020', 86, 20], ['20261022', 86, 20]]);
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), second);
  assert.equal(await readFile(playerLog, 'utf8'), before);
  assert.deepEqual(messages, [
    '1 recent game could not be re-checked and stays as saved. 20261020: GSW player row 1: Unknown position for player 1001',
    '::warning::Player log not extended (game 20261022 has no player lines: ' +
    'GSW player row 1: Unknown position for player 1001); refresh-players will backfill.'
  ]);
});

test('a player log that cannot be written never stops the history write', async t => {
  const output = await tempHistory(t);
  const dir = dirname(output);
  // Readable, but the name leaves no room for the temporary file of an atomic write.
  const playerLog = join(dir, `${'p'.repeat(230)}.json`);
  const messages = [];
  const days = [opener, '2026-10-22'];
  const run = timestamp => refreshHistory({
    output, playerLog, now: () => new Date(timestamp), load: day => scoreboard(day, days),
    loadSummary: async g => summary(g), log: { log: message => messages.push(message) }
  });
  const first = await run('2026-10-21T12:00Z');
  const before = serializeLog(mergeLines(emptyLog(opener), '20261020', linesFor(first.games[0])));
  await writeFile(playerLog, before);
  const second = await run('2026-10-23T12:00Z');
  assert.equal(second.through, '2026-10-22');
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), second);
  assert.equal(await readFile(playerLog, 'utf8'), before);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /^::warning::Player log not extended \(E[A-Z]+: .+\); refresh-players will backfill\.$/);
  assert.deepEqual((await readdir(dir)).sort(), ['history.json', `${'p'.repeat(230)}.json`]);
});

test('warnings stay on one line', () => {
  assert.equal(warning('50% done\r\nnext'), '::warning::50%25 done%0D%0Anext');
});

// A saved daily GSW at WAS game, as refresh-history stores it.
const shiftDay = (day, n) => new Date(Date.parse(`${day}T00:00Z`) + n * 864e5).toISOString().slice(0, 10);
function savedGame(day) {
  const line = pts => ({ pm: 10, pa: 35, pts, ast: 23, reb: 42 });
  const g = { id: day.replaceAll('-', ''), date: day, away: 'GSW', home: 'WAS', a: line(99), h: line(105) };
  return fromSummary(g, summary(g));
}
// ESPN's summary after it credits the first GSW player with one more defensive
// rebound, in its team box too.
function rebound(raw, team = true) {
  const player = raw.boxscore.players[0].statistics[0].athletes[0];
  for (const column of [5, 11]) player.stats[column] = String(+player.stats[column] + 1);
  for (const name of team ? ['totalRebounds', 'defensiveRebounds'] : []) {
    const stat = raw.boxscore.teams[0].statistics.find(s => s.name === name);
    stat.displayValue = String(+stat.displayValue + 1);
  }
  return raw;
}
// ESPN's team box alone gains an offensive rebound its players never had.
function teamOnly(raw) {
  for (const name of ['totalRebounds', 'offensiveRebounds']) {
    const stat = raw.boxscore.teams[0].statistics.find(s => s.name === name);
    stat.displayValue = String(+stat.displayValue + 1);
  }
  return raw;
}
// History through October 22 with a matching log, then the October 24 run, on
// which October 23 is an off day and only the October 22 game is re-checked.
async function corrected(t, change) {
  const setup = await lockstep(t);
  const { playerLog, messages, run, first } = setup;
  await writePlayerLog(playerLog, mergeLines(emptyLog(opener), '20261020', linesFor(first.games[0])));
  const second = await run('2026-10-23T12:00Z');
  messages.length = 0;
  const requested = [];
  const third = await run('2026-10-24T12:00Z', async g => {
    requested.push(g.id);
    return change(g, summary(g));
  });
  return { ...setup, second, third, requested };
}

test('each run re-checks the last three ET days and follows ESPN’s self-consistent correction', async t => {
  const { output, playerLog, messages, run, first, second, third, requested } =
    await corrected(t, (g, raw) => (g.id === '20261022' ? rebound(raw) : raw));
  assert.deepEqual(requested, ['20261022']);
  const [kept, fixed] = third.games;
  assert.deepEqual(kept, second.games[0]);
  assert.deepEqual(fixed, { ...second.games[1], a: { ...second.games[1].a, reb: 43, dr: 34 } });
  const saved = JSON.parse(await readFile(output, 'utf8'));
  assert.deepEqual(saved, third);
  assert.ok(validateHistory(saved, codes));
  // The log takes the corrected lines and still passes every check.
  const raw = rebound(summary(fixed));
  const expected = {
    ...mergeLines(mergeLines(emptyLog(opener), '20261020', linesFor(first.games[0])), '20261022',
      playerLines(fixed, raw, fromSummary(fixed, raw))),
    through: '2026-10-23'
  };
  const text = await readFile(playerLog, 'utf8');
  assert.equal(text, serializeLog(expected));
  assert.ok(validatePlayerLog(JSON.parse(text), saved));
  assert.equal(JSON.parse(text).games['20261022'].a[0][3], 5);
  assert.deepEqual(messages, [
    "History updated for game 20261022 from ESPN's corrected box score: GSW reb 42 to 43, GSW dr 33 to 34.",
    'Player log extended through 2026-10-23 with 0 new games and 1 re-checked game updated.'
  ]);
  // ESPN's corrected box now matches the saved one: nothing changes.
  const files = () => Promise.all([readFile(output, 'utf8'), readFile(playerLog, 'utf8')]);
  const before = await files();
  assert.deepEqual(await run('2026-10-24T13:00Z', async g => rebound(summary(g))), third);
  assert.deepEqual(await files(), before);
  assert.equal(messages.length, 2);
});

test('a team box that disagrees with its own players, which match history, changes nothing', async t => {
  const { output, playerLog, messages, second, third, requested } =
    await corrected(t, (g, raw) => (g.id === '20261022' ? teamOnly(raw) : raw));
  assert.deepEqual(requested, ['20261022']);
  assert.deepEqual(third.games, second.games);
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), third);
  assert.ok(validatePlayerLog(JSON.parse(await readFile(playerLog, 'utf8')), third));
  assert.deepEqual(messages, ['Player log extended through 2026-10-23 with 0 new games.']);
});

test('a summary that matches neither ESPN’s team box nor history leaves the game as saved', async t => {
  for (const [change, reason] of [
    [raw => rebound(raw, false), /Player totals disagree on reb/],
    [raw => Object.assign(raw, { header: { ...raw.header, id: '20261023' } }),
      /Game ID, season, date or final status mismatch/],
    // A tied score would break history, so ESPN's otherwise consistent box is refused.
    [(raw, g) => summary(g, [3, 3]), /Tied final score for game 20261022/]
  ]) {
    const { output, playerLog, messages, second, third, requested } =
      await corrected(t, (g, raw) => (g.id === '20261022' ? change(raw, g) : raw));
    assert.deepEqual(requested, ['20261022']);
    assert.deepEqual(third.games, second.games);
    assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), third);
    assert.ok(validatePlayerLog(JSON.parse(await readFile(playerLog, 'utf8')), third));
    assert.equal(messages.length, 2);
    assert.match(messages[0], new RegExp(
      `^1 recent game could not be re-checked and stays as saved\\. 20261022: ${reason.source}`));
    assert.doesNotMatch(messages[0], /[\r\n]/);
    assert.equal(messages[1], 'Player log extended through 2026-10-23 with 0 new games.');
  }
});

test('the re-check is bounded, skips what it cannot verify and never fails the history refresh', async t => {
  const output = await tempHistory(t);
  const messages = [];
  const days = [opener, '2026-10-21', '2026-10-22'];
  const run = (timestamp, loadSummary, options = {}) => refreshHistory({
    output, now: () => new Date(timestamp), load: day => scoreboard(day, days), loadSummary,
    log: { log: message => messages.push(message) }, ...options
  });
  const first = await run('2026-10-23T12:00Z', async g => summary(g));
  const ids = ['20261020', '20261021', '20261022'];
  assert.deepEqual(first.games.map(g => g.id), ids);
  const before = await readFile(output, 'utf8');
  const offline = () => {
    throw new TypeError('fetch failed');
  };
  const status = code => () => {
    throw Object.assign(new Error(`ESPN box response ${code}`), { status: code });
  };
  for (const [replies, requests, reason] of [
    // Two network failures in a row stop the re-check, and the game left stays as
    // saved too. A 4xx reply is a data failure for that game alone.
    [[offline, offline, offline], 2, 'fetch failed'],
    [[status(429), status(503), offline], 2, 'ESPN box response 429'],
    [[status(404), status(404), status(404)], 3, 'ESPN box response 404'],
    [[offline, status(404), offline], 3, 'fetch failed'],
    [[() => null, () => ({}), () => 'not a box score'], 3, '.+']
  ]) {
    messages.length = 0;
    const requested = [];
    // Not async: a loader that throws at once is caught too.
    const loader = g => replies[requested.push(g.id) - 1](g);
    assert.deepEqual(await run('2026-10-23T13:00Z', loader), first);
    assert.deepEqual(requested, ids.slice(0, requests));
    assert.equal(await readFile(output, 'utf8'), before);
    assert.equal(messages.length, 1);
    assert.match(messages[0], new RegExp(`^3 recent games could not be re-checked and stay as saved\\. 20261020: ${reason}$`));
  }
  // Two minutes after the re-check starts, the games left stay as saved. Each
  // reading of this clock is 61 seconds after the one before.
  messages.length = 0;
  let readings = 0;
  const clock = () => new Date(Date.parse('2026-10-23T13:00Z') + 61000 * readings++);
  const timed = [];
  assert.deepEqual(await run('2026-10-23T13:00Z', async g => {
    timed.push(g.id);
    return summary(g);
  }, { now: clock }), first);
  assert.deepEqual(timed, ['20261020']);
  assert.deepEqual(messages, ['2 recent games could not be re-checked and stay as saved. ' +
    '20261021: Re-check stopped after 120 seconds']);
  // At most recheckMax games, the latest first in line.
  for (const [recheckMax, expected] of [[0, []], [1, ['20261022']], [2, ['20261021', '20261022']]]) {
    const requested = [];
    await run('2026-10-23T13:00Z', async g => {
      requested.push(g.id);
      return summary(g);
    }, { recheckMax });
    assert.deepEqual(requested, expected);
  }
  for (const recheckMax of [-1, 1.5, NaN]) {
    await assert.rejects(run('2026-10-23T13:00Z', async g => summary(g), { recheckMax }), /Invalid re-check limit/);
  }
  assert.equal(await readFile(output, 'utf8'), before);
  // Two days later only October 22 is still among the last three ET days.
  const requested = [];
  const later = await run('2026-10-25T12:00Z', async g => {
    requested.push(g.id);
    return summary(g);
  });
  assert.deepEqual(requested, ['20261022']);
  assert.equal(later.through, '2026-10-24');
  assert.deepEqual(later.games, first.games);
});

test('the player log follows history at 98% coverage of its games, and not below', async t => {
  // Fifty saved daily games, then the run that adds a fifty-first.
  const days = Array.from({ length: 51 }, (_, i) => shiftDay(opener, i));
  const games = days.slice(0, 50).map(savedGame);
  for (const [gaps, message] of [
    [[days[10]], `Player log extended through ${days[50]} with 1 new game.`],
    // A gap among the last three ET days is filled by the re-check.
    [[days[48]], `Player log extended through ${days[50]} with 1 new game and 1 re-checked game updated.`],
    [[days[10], days[20]], '::warning::Player log not extended (Player log covers 48 of 50 games, fewer than the 49 ' +
      '(98%25) the report card needs); refresh-players will backfill.']
  ]) {
    const output = await tempHistory(t);
    const playerLog = join(dirname(output), 'player-log.json');
    await writeFile(output, serializeHistory({ through: days[49], games }));
    let log = emptyLog(days[49]);
    for (const g of games) if (!gaps.includes(g.date)) log = mergeLines(log, g.id, linesFor(g));
    await writePlayerLog(playerLog, log);
    const before = await readFile(playerLog, 'utf8');
    const messages = [];
    const history = await refreshHistory({
      output, now: () => new Date(`${shiftDay(opener, 51)}T12:00Z`), load: day => scoreboard(day, days),
      loadSummary: async g => summary(g), log: { log: message => messages.push(message) }
    });
    assert.equal(history.games.length, 51);
    assert.equal(await readFile(output, 'utf8'), serializeHistory(history));
    assert.deepEqual(messages, [message]);
    const saved = JSON.parse(await readFile(playerLog, 'utf8'));
    if (gaps.length > 1) {
      assert.equal(await readFile(playerLog, 'utf8'), before);
      continue;
    }
    assert.equal(saved.through, days[50]);
    assert.ok(validatePlayerLog(saved, history, { coverage: true }));
    assert.deepEqual(Object.keys(saved.games).length, gaps[0] === days[48] ? 51 : 50);
  }
});

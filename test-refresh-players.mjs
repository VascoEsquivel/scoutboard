import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fromSummary, playerLines } from './final-box.mjs';
import { emptyLog, mergeLines, pruneLog, serializeLog, validatePlayerLog, writePlayerLog } from './player-log.mjs';
import { serializeHistory, validateHistory } from './refresh-history.mjs';
import { checkPlayers, main, refreshPlayers } from './refresh-players.mjs';
import { scheduleSource } from './refresh-schedule.mjs';

// Offline only: synthetic games and summaries in temporary folders, never the
// real history.json or player-log.json.
const labels = ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK', 'OREB', 'DREB', 'PF', '+/-'];
// Eight players a side: [pos, starter, min, fgm, fga, pm, pa, ftm, fta, reb, ast, tov, stl, blk].
// The leader's free throws set the score: 3 makes give 99 points, 9 give 105.
const roster = ft => [
  ['G', true, 36, 9, 19, 3, 8, ft, ft + 1, 4, 8, 3, 2, 0], ['G', true, 34, 7, 15, 2, 7, 2, 2, 3, 5, 2, 1, 0],
  ['F', true, 33, 6, 13, 2, 6, 1, 2, 7, 3, 2, 1, 1], ['F', true, 32, 5, 11, 1, 4, 1, 1, 8, 2, 1, 0, 1],
  ['C', true, 30, 6, 9, 0, 0, 2, 4, 10, 2, 2, 1, 2], ['G', false, 27, 3, 9, 1, 5, 0, 0, 3, 2, 1, 1, 0],
  ['F', false, 26, 2, 6, 1, 4, 0, 0, 4, 1, 1, 0, 0], ['C', false, 22, 2, 4, 0, 1, 0, 1, 3, 0, 0, 0, 1]
];
const firstId = { GSW: 1000, WAS: 2000, BOS: 3000, NYK: 4000 };

// An ESPN summary for game g: the away side scores 99 and the home side 105,
// with one bench player out injured on each side.
function summary(g, [awayFt, homeFt] = [3, 9]) {
  const competitors = [], teams = [], players = [];
  for (const [side, ft] of [['away', awayFt], ['home', homeFt]]) {
    const code = g[side], team = { abbreviation: code }, specs = roster(ft);
    const sum = i => specs.reduce((n, s) => n + s[i], 0);
    const [fgm, fga, pm, pa, ftm, fta, reb, ast, tov, stl, blk] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(sum);
    competitors.push({ team, homeAway: side, score: String(2 * fgm + pm + ftm) });
    // ESPN's team turnovers include one that no player owns.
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
      active: false, starter: false, didNotPlay: true, reason: 'LEFT ANKLE SPRAIN', ejected: false, stats: [],
      athlete: { id: String(firstId[code] + 9), displayName: `${code} Reserve`, position: { abbreviation: 'F' } }
    });
    players.push({ team, statistics: [{ labels: [...labels], athletes }] });
  }
  const status = { type: { name: 'STATUS_FINAL', completed: true } };
  return {
    header: { id: g.id, season: { type: 2, year: 2027 }, competitions: [{ status, date: `${g.date}T23:30Z`, competitors }] },
    boxscore: { teams, players }
  };
}

// Two games a day, every team once a day, in a six-day cycle. Most tests use the first eight.
const cycle = [
  [['GSW', 'WAS'], ['BOS', 'NYK']], [['WAS', 'GSW'], ['NYK', 'BOS']], [['GSW', 'BOS'], ['WAS', 'NYK']],
  [['BOS', 'GSW'], ['NYK', 'WAS']], [['GSW', 'NYK'], ['WAS', 'BOS']], [['NYK', 'GSW'], ['BOS', 'WAS']]
];
const schedule = Array.from({ length: 60 }, (_, k) => {
  const day = k >> 1;
  const date = new Date(Date.parse('2026-10-20T00:00Z') + day * 864e5).toISOString().slice(0, 10);
  return [String(401800001 + k), date, ...cycle[day % 6][k % 2]];
});
const gameIds = schedule.slice(0, 8).map(([id]) => id);

// Scoreboard lines completed by fromSummary, as refresh-history saves them.
function makeHistory(count = 8) {
  const line = pts => ({ pm: 10, pa: 35, pts, ast: 23, reb: 42 });
  const games = schedule.slice(0, count).map(([id, date, away, home]) => {
    const g = { id, date, away, home, a: line(99), h: line(105) };
    return fromSummary(g, summary(g));
  });
  return { through: games.at(-1).date, source: scheduleSource, games };
}

// What one uninterrupted backfill must save.
function fullLog(history) {
  let log = emptyLog(history.through);
  for (const g of history.games) {
    const raw = summary(g);
    log = mergeLines(log, g.id, playerLines(g, raw, fromSummary(g, raw)));
  }
  return log;
}

async function setup(t, history = makeHistory()) {
  const dir = await mkdtemp(join(tmpdir(), 'scoutboard-players-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const historyFile = join(dir, 'history.json');
  const output = join(dir, 'player-log.json');
  await writeFile(historyFile, serializeHistory(history));
  const messages = [];
  const log = { log: message => messages.push(message), error: message => messages.push(`error: ${message}`) };
  return { dir, history, historyFile, messages, output, options: { historyFile, output, sleep: async () => {}, log } };
}

// Serves fixture summaries and records each request. change may edit the
// reply, or throw to fail the download itself.
function espn(calls, change = () => {}) {
  return async g => {
    calls.push(g.id);
    const raw = summary(g);
    return change(g, raw) ?? raw;
  };
}

const partialLog = (history, count) =>
  pruneLog(fullLog(history), { through: history.through, games: history.games.slice(0, count) });
// The result of a run, with the fields that rarely change filled in.
const result = (added, failed, missing, more = {}) => ({
  added, failed, missing, total: 8, complete: missing === 0 && !failed.length, covered: missing === 0,
  corrected: [], ...more
});
const httpError = status => Object.assign(new Error(`ESPN box response ${status}`), { status });
// ESPN edits to one side of a summary: index 0 is the away team.
const teamStat = (raw, side, name, delta) => {
  const stat = raw.boxscore.teams[side].statistics.find(s => s.name === name);
  stat.displayValue = name.includes('-') ? stat.displayValue.split('-').map((n, i) => +n + (delta[i] ?? 0)).join('-') :
    String(+stat.displayValue + delta);
};
const playerStat = (raw, side, index, column, value) => {
  raw.boxscore.players[side].statistics[0].athletes[index].stats[column] = String(value);
};

test('a backfill verifies and saves every game, and a rerun with nothing missing makes no requests', async t => {
  const { dir, history, historyFile, messages, output, options } = await setup(t);
  const before = await readFile(historyFile, 'utf8');
  const calls = [];
  assert.deepEqual(await refreshPlayers({ ...options, load: espn(calls) }), result(8, [], 0));
  assert.deepEqual(calls, gameIds);
  const text = await readFile(output, 'utf8');
  assert.equal(text, serializeLog(fullLog(history)));
  const log = JSON.parse(text);
  assert.ok(validatePlayerLog(log, history));
  assert.equal(log.through, '2026-10-23');
  assert.equal(Object.keys(log.players).length, 36);
  assert.deepEqual(log.games['401800001'].dnp, [[1009, 0, 1], [2009, 1, 1]]);
  assert.doesNotMatch(text, /ANKLE|DECISION/);
  const again = await refreshPlayers({ ...options, load: () => assert.fail('requested a saved game') });
  assert.deepEqual(again, result(0, [], 0));
  assert.equal(await readFile(output, 'utf8'), text);
  // Nothing was corrected, so history was never written.
  assert.equal(await readFile(historyFile, 'utf8'), before);
  assert.deepEqual(messages, []);
  assert.deepEqual((await readdir(dir)).sort(), ['history.json', 'player-log.json']);
});

test('the max cap holds and a stopped backfill resumes where it left off', async t => {
  const { history, messages, output, options } = await setup(t);
  const calls = [];
  assert.deepEqual(await refreshPlayers({ ...options, load: espn(calls), max: 3 }), result(3, [], 5));
  assert.deepEqual(calls, gameIds.slice(0, 3));
  const partial = JSON.parse(await readFile(output, 'utf8'));
  assert.deepEqual(Object.keys(partial.games), gameIds.slice(0, 3));
  assert.equal(partial.through, history.through);
  assert.ok(validatePlayerLog(partial, history, { partial: true }));
  assert.throws(() => validatePlayerLog(partial, history), /missing game 401800004/);
  // ESPN goes down after one more game. Three failures in a row stop the run.
  calls.length = 0;
  const down = espn(calls, g => {
    if (g.id > '401800004') throw new Error('ESPN box response 503');
  });
  assert.deepEqual(await refreshPlayers({ ...options, load: down, concurrency: 1 }),
    result(1, gameIds.slice(4, 7).map(id => ({ id, message: 'ESPN box response 503' })), 4));
  assert.deepEqual(calls, gameIds.slice(3, 7));
  assert.deepEqual(Object.keys(JSON.parse(await readFile(output, 'utf8')).games), gameIds.slice(0, 4));
  assert.deepEqual(messages, ['::warning::Box score downloads stopped after 3 network failures in a row. ' +
    'The next run continues from the last saved game.']);
  calls.length = 0;
  assert.deepEqual(await refreshPlayers({ ...options, load: espn(calls) }), result(4, [], 0));
  assert.deepEqual(calls, gameIds.slice(4));
  assert.equal(await readFile(output, 'utf8'), serializeLog(fullLog(history)));
});

test('three network failures in a row stop downloads, and a run that merges nothing leaves the file as it was',
  async t => {
    const { dir, history, output, options } = await setup(t);
    await writePlayerLog(output, partialLog(history, 2));
    const before = await readFile(output, 'utf8');
    // With three downloads at once, two more may already be under way.
    for (const [concurrency, requests] of [[1, 3], [3, 5]]) {
      const calls = [];
      const offline = espn(calls, () => {
        throw new TypeError('fetch failed');
      });
      assert.deepEqual(await refreshPlayers({ ...options, load: offline, concurrency }),
        result(0, gameIds.slice(2, 2 + requests).map(id => ({ id, message: 'fetch failed' })), 6));
      assert.deepEqual(calls, gameIds.slice(2, 2 + requests));
      assert.equal(await readFile(output, 'utf8'), before);
    }
    assert.deepEqual((await readdir(dir)).sort(), ['history.json', 'player-log.json']);
    // Failures separated by a success never stop the run, one download at a time or three.
    for (const concurrency of [1, 3]) {
      await writePlayerLog(output, partialLog(history, 2));
      const calls = [];
      const flaky = espn(calls, g => {
        if (!['401800005', '401800008'].includes(g.id)) throw new Error('The operation was aborted due to timeout');
      });
      const run = await refreshPlayers({ ...options, load: flaky, concurrency });
      assert.deepEqual(calls, gameIds.slice(2));
      assert.deepEqual([run.added, run.failed.length, run.missing, run.complete], [2, 4, 4, false]);
      assert.deepEqual(Object.keys(JSON.parse(await readFile(output, 'utf8')).games),
        ['401800001', '401800002', '401800005', '401800008']);
    }
  });

test('an HTTP 4xx reply is a data failure for that game; 408, 429, 5xx and network errors stop after three', async t => {
  const { history, messages, output, options } = await setup(t);
  const stop = '::warning::Box score downloads stopped after 3 network failures in a row. ' +
    'The next run continues from the last saved game.';
  for (const [replies, requested, stopped] of [
    // A 404 between network failures resets the count, so every missing game is asked for.
    [[404, 404, 'offline', 'offline', 404, 'offline'], 6, false],
    [[410, 400, 403, 404, 404, 404], 6, false],
    [[429, 429, 429, 404, 404, 404], 3, true],
    [[408, 500, 'offline', 404, 404, 404], 3, true]
  ]) {
    await writePlayerLog(output, partialLog(history, 2));
    messages.length = 0;
    const calls = [];
    const load = espn(calls, () => {
      const reply = replies[calls.length - 1];
      throw reply === 'offline' ? new TypeError('fetch failed') : httpError(reply);
    });
    const run = await refreshPlayers({ ...options, load, concurrency: 1 });
    assert.deepEqual(calls, gameIds.slice(2, 2 + requested));
    assert.deepEqual(run.failed.map(f => f.message), replies.slice(0, requested)
      .map(r => (r === 'offline' ? 'fetch failed' : `ESPN box response ${r}`)));
    assert.deepEqual(messages, stopped ? [stop] : []);
  }
});

test('data failures are recorded per game while the other games continue', async t => {
  const { history, messages, output, options } = await setup(t);
  const changes = {
    // The player rows no longer add up to the verified team box.
    '401800002': raw => {
      raw.boxscore.players[1].statistics[0].athletes[1].stats[2] = '7-16';
    },
    // ESPN changed the team box after history saved it, and its players agree with neither.
    '401800003': raw => {
      teamStat(raw, 0, 'turnovers', 2);
      playerStat(raw, 0, 1, 2, '7-16');
    },
    // A reply for another game.
    '401800004': raw => {
      raw.header.id = '401800099';
    }
  };
  const calls = [];
  const run = await refreshPlayers({ ...options, load: espn(calls, (g, raw) => changes[g.id]?.(raw)) });
  assert.deepEqual(calls, gameIds);
  assert.deepEqual(run, result(5, [
    { id: '401800002', message: 'NYK player totals disagree on fga' },
    { id: '401800003', message: "ESPN's box score no longer matches the saved team totals (tov)" },
    { id: '401800004', message: 'Game ID, season, date or final status mismatch' }
  ], 3));
  assert.deepEqual(messages, []);
  const saved = JSON.parse(await readFile(output, 'utf8'));
  assert.deepEqual(Object.keys(saved.games), gameIds.filter(id => !changes[id]));
  assert.ok(validatePlayerLog(saved, history, { partial: true }));
  // The next run asks only for the games that failed.
  calls.length = 0;
  assert.deepEqual(await refreshPlayers({ ...options, load: espn(calls) }), result(3, [], 0));
  assert.deepEqual(calls, Object.keys(changes));
  assert.equal(await readFile(output, 'utf8'), serializeLog(fullLog(history)));
});

test('ESPN’s self-consistent correction updates history first, then logs lines that pass every check', async t => {
  const { history, historyFile, messages, output, options } = await setup(t);
  const before = (await readFile(historyFile, 'utf8')).split('\n');
  // A Wizards rebound and two team turnovers, as in ESPN's player rows and team box.
  const correct = (g, raw) => {
    if (g.id !== '401800003') return;
    playerStat(raw, 0, 0, 5, 5);
    playerStat(raw, 0, 0, 11, 4);
    teamStat(raw, 0, 'totalRebounds', 1);
    teamStat(raw, 0, 'defensiveRebounds', 1);
    teamStat(raw, 0, 'turnovers', 2);
  };
  // One download at a time, so the files on disk can be read between saves.
  const disk = {};
  const load = async g => {
    if (['401800004', '401800005'].includes(g.id)) {
      disk[g.id] = (await Promise.all([readFile(historyFile, 'utf8'), readFile(output, 'utf8')])).map(t => JSON.parse(t));
    }
    const raw = summary(g);
    correct(g, raw);
    return raw;
  };
  const run = await refreshPlayers({ ...options, load, saveEvery: 2, concurrency: 1 });
  assert.deepEqual(run, result(8, [], 0, { corrected: ['401800003'] }));
  assert.deepEqual(messages, [
    'Player log saved with 2 of 8 games.',
    "History updated for game 401800003 from ESPN's corrected box score: WAS reb 42 to 43, WAS dr 33 to 34, " +
    'WAS tov 13 to 15.',
    'Player log saved with 4 of 8 games.', 'Player log saved with 6 of 8 games.', 'Player log saved with 8 of 8 games.'
  ]);
  // Before the next save, neither file has the correction. After it, both do, and they agree.
  const codes = Object.keys(firstId);
  const [history4, log4] = disk['401800004'];
  assert.deepEqual([history4.games[2].a.tov, Object.keys(log4.games)], [13, gameIds.slice(0, 2)]);
  const [history5, log5] = disk['401800005'];
  assert.deepEqual([history5.games[2].a.tov, Object.keys(log5.games)], [15, gameIds.slice(0, 4)]);
  assert.ok(validatePlayerLog(log5, validateHistory(history5, codes), { partial: true }));
  const text = await readFile(historyFile, 'utf8');
  const updated = validateHistory(JSON.parse(text), codes);
  const game = updated.games[2];
  assert.deepEqual(game, { ...history.games[2], a: { ...history.games[2].a, reb: 43, dr: 34, tov: 15 } });
  assert.equal(text, serializeHistory(updated));
  // Only that game's line changed.
  assert.deepEqual(text.split('\n').map((line, i) => line === before[i]),
    before.map((line, i) => i !== 3));
  const log = JSON.parse(await readFile(output, 'utf8'));
  assert.ok(validatePlayerLog(log, updated));
  assert.equal(log.games['401800003'].a[0][3], 5);
  // ESPN's box now matches the saved one: nothing to download or write.
  assert.deepEqual(await refreshPlayers({ ...options, load: () => assert.fail('requested a saved game') }), result(0, [], 0));
  assert.equal(await readFile(historyFile, 'utf8'), text);
  // A log that cannot be written leaves the corrected history in place, a step ahead.
  const fresh = await setup(t);
  const blocked = join(fresh.dir, `${'p'.repeat(230)}.json`);
  await writeFile(blocked, serializeLog(partialLog(fresh.history, 2)));
  await assert.rejects(refreshPlayers({ ...fresh.options, output: blocked, load: espn([], correct) }),
    { message: /^E[A-Z]+: / });
  assert.equal(JSON.parse(await readFile(fresh.historyFile, 'utf8')).games[2].a.tov, 15);
  assert.equal(await readFile(blocked, 'utf8'), serializeLog(partialLog(fresh.history, 2)));
});

test('a team box that disagrees with its own players keeps history and saves the lines, which match it', async t => {
  const { history, historyFile, messages, output, options } = await setup(t);
  const before = await readFile(historyFile, 'utf8');
  const load = espn([], (g, raw) => {
    if (g.id !== '401800006') return;
    teamStat(raw, 1, 'totalRebounds', 1);
    teamStat(raw, 1, 'offensiveRebounds', 1);
    teamStat(raw, 1, 'fieldGoalsMade-fieldGoalsAttempted', [0, 1]);
  });
  assert.deepEqual(await refreshPlayers({ ...options, load }), result(8, [], 0));
  assert.equal(await readFile(historyFile, 'utf8'), before);
  assert.equal(await readFile(output, 'utf8'), serializeLog(fullLog(history)));
  assert.deepEqual(messages, ["Game 401800006: ESPN's team box disagrees with its own player lines, which match " +
    "history's saved totals. Lines saved, history unchanged."]);
});

test('a corrected box that would break history, such as a tied score, is a data failure', async t => {
  const { history, historyFile, messages, output, options } = await setup(t);
  const before = await readFile(historyFile, 'utf8');
  // Six fewer home free throws: 99 to 99, consistent in every part of ESPN's box.
  const load = async g => (g.id === '401800005' ? summary(g, [3, 3]) : summary(g));
  assert.deepEqual(await refreshPlayers({ ...options, load }),
    result(7, [{ id: '401800005', message: 'Tied final score for game 401800005' }], 1));
  assert.equal(await readFile(historyFile, 'utf8'), before);
  assert.ok(validatePlayerLog(JSON.parse(await readFile(output, 'utf8')), history, { partial: true }));
  assert.deepEqual(messages, []);
});

test('saves every saveEvery merged games, always a prefix of history, and once more at the end', async t => {
  const { messages, output, options } = await setup(t);
  async function savedGames() {
    try {
      return Object.keys(JSON.parse(await readFile(output, 'utf8')).games);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [];
    }
  }
  for (const concurrency of [1, 3]) {
    await rm(output, { force: true });
    messages.length = 0;
    const seen = [];
    const load = async g => {
      seen.push(await savedGames());
      return summary(g);
    };
    assert.equal((await refreshPlayers({ ...options, load, concurrency, saveEvery: 3 })).added, 8);
    for (const ids of seen) assert.ok(ids.length % 3 === 0 && ids.join() === gameIds.slice(0, ids.length).join());
    if (concurrency === 1) assert.deepEqual(seen.map(ids => ids.length), [0, 0, 0, 3, 3, 3, 6, 6]);
    assert.deepEqual(await savedGames(), gameIds);
    assert.deepEqual(messages, ['Player log saved with 3 of 8 games.', 'Player log saved with 6 of 8 games.']);
  }
});

test('games not in history are pruned, and saved games that fail validation are downloaded again', async t => {
  const history = makeHistory(6);
  const { messages, output, options } = await setup(t, history);
  // A log from a longer history, with an unused player and one damaged game.
  // Only the damaged game names a two-way player, so he goes with it.
  const longer = fullLog(makeHistory());
  longer.players[9999] = ['Unused Player', 'G'];
  longer.players[7777] = ['Two-Way Guard', 'G'];
  longer.games['401800002'].a[0][2] += 1;
  longer.games['401800002'].dnp.push([7777, 0, 2]);
  await writeFile(output, JSON.stringify(longer));
  const calls = [];
  assert.deepEqual(await refreshPlayers({ ...options, load: espn(calls) }), result(1, [], 0, { total: 6 }));
  assert.deepEqual(calls, ['401800002']);
  const text = await readFile(output, 'utf8');
  assert.equal(text, serializeLog(fullLog(history)));
  assert.equal(JSON.parse(text).through, '2026-10-22');
  assert.ok(!text.includes('401800007') && !text.includes('9999') && !text.includes('7777'));
  assert.deepEqual(messages, ['::warning::1 saved game failed validation and will be downloaded again. ' +
    'Player log game 401800002: BOS player totals disagree on pts']);
});

test('a run that merges nothing leaves a log that is ahead of history byte-identical', async t => {
  const history = makeHistory(6);
  const { messages, output, options } = await setup(t, history);
  await writePlayerLog(output, fullLog(makeHistory()));
  const before = await readFile(output, 'utf8');
  assert.deepEqual(await refreshPlayers({ ...options, load: () => assert.fail('requested a saved game') }),
    result(0, [], 0, { total: 6, complete: false, covered: false }));
  assert.equal(await readFile(output, 'utf8'), before);
  assert.deepEqual(messages, ['::warning::The player log has every game but fails the full check. ' +
    'Player log ends 2026-10-23 but history ends 2026-10-22']);
});

test('a run that merges nothing still moves the log to history’s cutoff when nothing else differs', async t => {
  const { history, messages, output, options } = await setup(t);
  // Every game, one day behind.
  await writePlayerLog(output, { ...fullLog(history), through: '2026-10-22' });
  assert.deepEqual(await refreshPlayers({ ...options, load: () => assert.fail('requested a saved game') }),
    result(0, [], 0));
  assert.equal(await readFile(output, 'utf8'), serializeLog(fullLog(history)));
  // One game ESPN no longer serves: the cutoff still moves, the gap stays.
  const gap = { ...partialLog(history, 7), through: '2026-10-22' };
  await writePlayerLog(output, gap);
  const calls = [];
  assert.deepEqual(await refreshPlayers({ ...options, load: espn(calls, () => { throw httpError(404); }) }),
    result(0, [{ id: '401800008', message: 'ESPN box response 404' }], 1));
  assert.deepEqual(calls, ['401800008']);
  assert.equal(await readFile(output, 'utf8'), serializeLog({ ...gap, through: history.through }));
  // The same cutoff: nothing to write, even in another layout.
  const compact = JSON.stringify({ ...gap, through: history.through });
  await writeFile(output, compact);
  await refreshPlayers({ ...options, load: espn([], () => { throw httpError(404); }) });
  assert.equal(await readFile(output, 'utf8'), compact);
  assert.deepEqual(messages, []);
});

test('an unparsable or broken log starts over with a warning, and other read errors stop the run', async t => {
  for (const [text, expected] of [
    ['{"season":2027,', /^::warning::Player log is not valid JSON\. [^\n]+ Starting a new player log\.$/],
    [JSON.stringify({ ...emptyLog('2026-10-23'), season: 2026 }),
      /^::warning::Player log is damaged \(Player log season must be 2027\)\. Starting a new player log\.$/],
    ['[1,2]', /^::warning::Player log is damaged \(Player log must have exactly season, through, source, players/],
    [JSON.stringify({ ...emptyLog('2026-10-23'), games: [] }),
      /^::warning::Player log is damaged \(Player log players and games must be objects\)\. Starting a new player log\.$/],
    [JSON.stringify({ ...emptyLog('2026-10-23'), players: { 1001: ['<b>', 'G'] } }),
      /^::warning::Player log is damaged \(Invalid name or position for player 1001\)/]
  ]) {
    const { history, messages, output, options } = await setup(t);
    await writeFile(output, text);
    assert.deepEqual(await refreshPlayers({ ...options, load: espn([]) }), result(8, [], 0));
    assert.equal(await readFile(output, 'utf8'), serializeLog(fullLog(history)));
    assert.equal(messages.length, 1);
    assert.match(messages[0], expected);
  }
  // A folder where the log belongs: nothing is downloaded or replaced.
  const { output, options } = await setup(t);
  await mkdir(output);
  const calls = [];
  await assert.rejects(refreshPlayers({ ...options, load: espn(calls) }), { code: 'EISDIR' });
  assert.deepEqual(calls, []);
});

test('at most three downloads run at once, and each starts only after a full gap', async t => {
  const { options } = await setup(t);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const sleeps = [];
  const starts = [];
  let woken = 0;
  let active = 0;
  let peak = 0;
  const sleep = async ms => {
    sleeps.push(ms);
    await tick();
    woken++;
  };
  const load = async g => {
    starts.push(woken);
    peak = Math.max(peak, ++active);
    for (let i = 0; i < 5; i++) await tick();
    active--;
    return summary(g);
  };
  assert.equal((await refreshPlayers({ ...options, load, sleep, gapMs: 150 })).added, 8);
  assert.equal(peak, 3);
  assert.deepEqual(sleeps, Array(7).fill(150));
  // Download k starts only after the k-th gap has fully elapsed.
  assert.deepEqual(starts, [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('rejects bad options and histories without final box scores before any download', async t => {
  const { dir, history, options } = await setup(t);
  const load = () => assert.fail('downloaded');
  for (const bad of [{ max: -1 }, { max: 1.5 }, { concurrency: 0 }, { saveEvery: 0 }, { gapMs: -1 }, { gapMs: NaN }]) {
    await assert.rejects(refreshPlayers({ ...options, load, ...bad }), /Invalid player backfill options/);
  }
  const scoreboardOnly = join(dir, 'scoreboard-only.json');
  const pick = ({ pm, pa, pts, ast, reb }) => ({ pm, pa, pts, ast, reb });
  await writeFile(scoreboardOnly, JSON.stringify({ ...history, games: history.games.map(g => ({ ...g, a: pick(g.a), h: pick(g.h) })) }));
  await assert.rejects(refreshPlayers({ ...options, load, historyFile: scoreboardOnly }),
    /History has no verified final box scores/);
  await assert.rejects(refreshPlayers({ ...options, load, historyFile: join(dir, 'absent.json') }), { code: 'ENOENT' });
});

test('--check prints coverage and exits 1 for an invalid game, another cutoff or under 98% of games', async t => {
  const { history, messages, output, options } = await setup(t);
  async function check(extra = options) {
    messages.length = 0;
    const code = await main(['--check'], { ...extra, load: () => assert.fail('--check went online') }, options.log);
    assert.equal(messages.length, 1);
    return [code, messages[0]];
  }
  assert.deepEqual(await check(), [1, 'error: Player log check failed. No player log']);
  await writePlayerLog(output, partialLog(history, 2));
  assert.deepEqual(await check(), [1, 'error: Player log check failed. Player log covers 2 of 8 games, fewer than ' +
    'the 8 (98%) the report card needs (2 of 8 games logged)']);
  await writePlayerLog(output, { ...fullLog(history), through: '2026-10-22' });
  assert.deepEqual(await check(), [1, 'error: Player log check failed. ' +
    'Player log ends 2026-10-22 but history ends 2026-10-23 (8 of 8 games logged)']);
  const damaged = fullLog(history);
  damaged.games['401800005'].h[2][3] += 1;
  await writePlayerLog(output, damaged);
  assert.deepEqual(await check(), [1, 'error: Player log check failed. ' +
    'Player log game 401800005: BOS player totals disagree on reb (8 of 8 games logged)']);
  await writeFile(output, '{');
  assert.match((await check()).join(' '), /^1 error: Player log check failed\. Player log is not valid JSON\./);
  await writePlayerLog(output, fullLog(history));
  assert.deepEqual(await check(), [0, 'Player log verified through 2026-10-23: 8 of 8 games (100.0%) and 36 players.']);
  assert.deepEqual(await checkPlayers(options), { through: '2026-10-23', games: 8, logged: 8, players: 36 });
  // Fifty games: one may be missing, not two.
  const season = await setup(t, makeHistory(50));
  const lines = fullLog(season.history);
  await writePlayerLog(season.output, pruneLog(lines, { ...season.history, games: season.history.games.slice(1) }));
  assert.deepEqual(await check(season.options),
    [0, 'Player log verified through 2026-11-13: 49 of 50 games (98.0%) and 36 players.']);
  await writePlayerLog(season.output, pruneLog(lines, { ...season.history, games: season.history.games.slice(2) }));
  assert.deepEqual(await check(season.options), [1, 'error: Player log check failed. Player log covers 48 of 50 games, ' +
    'fewer than the 49 (98%) the report card needs (48 of 50 games logged)']);
});

test('--backfill always exits 0, reports each failure as a one-line warning and says when the card can use the log',
  async t => {
    const { dir, messages, options } = await setup(t);
    const load = espn([], (g, raw) => {
      if (g.id === '401800002') throw new Error('first line\nsecond line 100%');
      if (g.id === '401800003') {
        teamStat(raw, 0, 'turnovers', 2);
        playerStat(raw, 0, 1, 2, '7-16');
      }
    });
    assert.equal(await main(['--backfill'], { ...options, load }, options.log), 0);
    assert.deepEqual(messages, [
      '::warning::Player lines for game 401800002 not saved. first line%0Asecond line 100%25',
      "::warning::Player lines for game 401800003 not saved. ESPN's box score no longer matches the saved team totals (tov)",
      'Player log: 6 games added, 2 not saved, 2 missing. Not complete yet.'
    ]);
    messages.length = 0;
    assert.equal(await main(['--backfill'], { ...options, load: espn([]) }, options.log), 0);
    assert.deepEqual(messages, ['Player log: 2 games added, 0 not saved, 0 missing. Complete and verified.']);
    messages.length = 0;
    assert.equal(await main(['--backfill'], { ...options, historyFile: join(dir, 'absent.json') }, options.log), 0);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^::warning::Player log backfill failed\. ENOENT/);
    for (const args of [[], ['--backfill', '--check'], ['--max=5']]) {
      messages.length = 0;
      assert.equal(await main(args, options, options.log), 1);
      assert.deepEqual(messages, ['error: Usage: node refresh-players.mjs --backfill | --check']);
    }
    // Only ten failed games are named one by one.
    const many = await setup(t, makeHistory(12));
    const elsewhere = espn([], (g, raw) => {
      raw.header.id = '1';
    });
    assert.equal(await main(['--backfill'], { ...many.options, load: elsewhere }, many.options.log), 0);
    assert.deepEqual(many.messages, [
      ...schedule.slice(0, 10).map(([id]) =>
        `::warning::Player lines for game ${id} not saved. Game ID, season, date or final status mismatch`),
      '::warning::2 more games not saved.',
      'Player log: 0 games added, 12 not saved, 12 missing. Not complete yet.'
    ]);
    // Fifty games, one ESPN no longer serves: enough for the report card.
    const season = await setup(t, makeHistory(50));
    const gone = espn([], g => {
      if (g.id === '401800033') throw httpError(404);
    });
    assert.equal(await main(['--backfill'], { ...season.options, load: gone }, season.options.log), 0);
    assert.deepEqual(season.messages, ['::warning::Player lines for game 401800033 not saved. ESPN box response 404',
      'Player log: 49 games added, 1 not saved, 1 missing. Enough for the report card: 49 of 50 games.']);
  });

test('a save that cannot be written fails the run but leaves the saved file intact', async t => {
  const { dir, history, messages, options } = await setup(t);
  // Readable, but the name leaves no room for the temporary file of an atomic write.
  const output = join(dir, `${'p'.repeat(230)}.json`);
  const before = serializeLog(partialLog(history, 2));
  await writeFile(output, before);
  const calls = [];
  await assert.rejects(refreshPlayers({ ...options, output, load: espn(calls) }), { message: /^E[A-Z]+: / });
  assert.deepEqual(calls, gameIds.slice(2));
  assert.equal(await readFile(output, 'utf8'), before);
  assert.equal(await main(['--backfill'], { ...options, output, load: espn([]) }, options.log), 0);
  assert.match(messages.at(-1), /^::warning::Player log backfill failed\. E[A-Z]+: /);
  assert.equal(await readFile(output, 'utf8'), before);
  assert.deepEqual((await readdir(dir)).sort(), ['history.json', `${'p'.repeat(230)}.json`]);
});

test('the workflow caches the player files under a key unique to each run attempt, never hashing code', async () => {
  const workflow = await readFile(new URL('.github/workflows/scoutboard.yml', import.meta.url), 'utf8');
  const steps = workflow.split(/\n(?=      - )/);
  const cache = steps.filter(step => step.includes('player-log.json') && step.includes('actions/cache@'));
  assert.equal(cache.length, 1);
  const [step] = cache;
  for (const path of ['player-log.json', 'status-log.ndjson', 'archive/']) assert.match(step, new RegExp(`\\n {12}${path}\\n`));
  assert.match(step, /\n {10}key: nba-2027-players-v1-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}\n/);
  assert.match(step, /\n {10}restore-keys: \|\n {12}nba-2027-players-v1-\n?$/);
  assert.doesNotMatch(step, /hashFiles/);
  assert.ok(!workflow.includes('\r'));
});

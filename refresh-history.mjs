import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addFinals, extraStats, loadBox, validateFinal } from './final-box.mjs';
import {
  atomicWrite, easternTime, fetchScoreboard, matchup, scheduleSource, verifyScoreboard
} from './refresh-schedule.mjs';

// This edition's statistics and team identifiers belong to 2026–27.
const opener = '2026-10-20';
const finale = '2027-04-11';
const cupFinal = '401909456';
const historyFile = fileURLToPath(new URL('history.json', import.meta.url));

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function shift(day, delta) {
  const instant = new Date(`${day}T00:00:00Z`);
  check(Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === day, 'Invalid history date');
  instant.setUTCDate(instant.getUTCDate() + delta);
  return instant.toISOString().slice(0, 10);
}

export function validateHistory(payload, teamCodes) {
  const { through, source, games } = payload ?? {};
  check(source === scheduleSource, 'Unrecognized history source');
  check(shift(through, 0) >= opener && through <= finale, 'History outside the 2026–27 regular season');
  check(Array.isArray(games) && games[0]?.date === opener, 'Missing season opener');
  const ids = new Set();
  const teams = new Set(teamCodes);
  const played = new Set();
  let previous = opener;
  for (const { id, date, away, home, a, h } of games) {
    check(typeof id === 'string' && /^\d+$/.test(id) && id !== cupFinal && !ids.has(id),
      'Invalid or duplicate regular-season game ID');
    ids.add(id);
    check(shift(date, 0) >= previous && date <= through, `Out-of-order or future game ${id}`);
    if (date !== previous) played.clear();
    previous = date;
    for (const [team, line] of [[away, a], [home, h]]) {
      check(teams.has(team) && !played.has(team), `Unknown or duplicate team on ${date}`);
      played.add(team);
      check(line && ['pm', 'pa', 'pts', 'ast', 'reb'].every(k => Number.isSafeInteger(line[k]) && line[k] >= 0),
        `Missing or invalid final stats for game ${id}`);
      check(line.pm <= line.pa && line.pts > 0 && line.reb > 0 && line.pts >= 3 * line.pm &&
        2 * line.ast + line.pm <= line.pts, `Inconsistent box score for game ${id}`);
    }
    check(a.pts !== h.pts, `Tied final score for game ${id}`);
  }
  // Accept an older scoreboard-only file for migration. Never mix partial
  // summaries with complete ones or publish individual appearance records.
  check(!games.some(g => Object.hasOwn(g, 'players')), 'History must contain team totals only');
  if (games.some(g => extraStats.some(k => Object.hasOwn(g.a, k) || Object.hasOwn(g.h, k)))) {
    for (const game of games) validateFinal(game);
  }
  return { through, source, games };
}

function finalStats(game, side) {
  const competitor = game.competitors.find(c => c.homeAway === side);
  const stats = competitor.statistics;
  check(Array.isArray(stats), `Missing statistics for game ${game.id}`);
  // Use canonical names. ESPN repeats abbreviations for per-game averages.
  function stat(name) {
    const rows = stats.filter(s => s.name === name);
    check(rows.length === 1 && /^\d+$/.test(rows[0].displayValue), `Invalid ${name} for game ${game.id}`);
    return Number(rows[0].displayValue);
  }
  const pm = stat('threePointFieldGoalsMade');
  const pa = stat('threePointFieldGoalsAttempted');
  const pts = stat('points');
  const ast = stat('assists');
  const reb = stat('rebounds');
  const made = stat('fieldGoalsMade');
  check(String(pts) === competitor.score && pts === 2 * made + pm + stat('freeThrowsMade') &&
    ast <= made && pm <= made && pa <= stat('fieldGoalsAttempted'), `Inconsistent final totals for game ${game.id}`);
  return { pm, pa, pts, ast, reb };
}

function completedGames(events, date, ids) {
  const rows = [];
  for (const event of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    check(event.season?.year === 2027 && [1, 2, 3, 4].includes(event.season.type) &&
      (event.season.type === 2) === (event.season.slug === 'regular-season'), 'Invalid ESPN season');
    if (event.season.type !== 2) continue;
    const [away, home] = matchup(event, date, ids);
    const game = event.competitions[0];
    // ESPN labels the championship as a regular-season event. The NBA
    // excludes it from team records and statistics, unlike other Cup games.
    if (game.notes?.some(n => n.headline === 'NBA Cup Championship')) {
      check(event.id === cupFinal && date === '2026-12-11', 'Unexpected Cup championship');
      continue;
    }
    for (const { status } of [event, game]) {
      check(status.type.name === 'STATUS_FINAL' && status.type.completed === true,
        `Game ${event.id} is not final`);
    }
    rows.push({ id: event.id, date, away, home, a: finalStats(game, 'away'), h: finalStats(game, 'home') });
  }
  return rows;
}

async function existing(output, teamCodes) {
  try {
    return validateHistory(JSON.parse(await readFile(output, 'utf8')), teamCodes);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

export async function refreshHistory({
  now = () => new Date(), output = historyFile, load = fetchScoreboard,
  loadSummary = load === fetchScoreboard ? loadBox : undefined
} = {}) {
  const { teams } = JSON.parse(await readFile(new URL('snapshot.json', import.meta.url), 'utf8'));
  const codes = Object.keys(teams);
  const yesterday = shift(easternTime(now()).date, -1);
  check(yesterday >= opener, 'The regular season has not started');
  const through = yesterday > finale ? finale : yesterday;
  const previous = await existing(output, codes);
  if (previous) {
    check(previous.through <= through, 'Saved history extends beyond the previous ET day');
    if (previous.through === through && (!loadSummary || previous.games[0].a.or != null)) return previous;
  }
  const games = previous?.games ?? [];
  const ids = new Set(games.map(g => g.id));
  const days = [];
  const start = previous ? shift(previous.through, 1) : opener;
  for (let day = start; day <= through; day = shift(day, 1)) days.push(day);
  let active;
  for (const day of days) {
    // The first reply identifies the active dates for this entire interval.
    // Later replies must confirm the same calendar before we publish.
    if (active && !active.includes(day)) continue;
    try {
      const body = await load(day);
      const dates = verifyScoreboard(body, day, days);
      active ??= dates;
      check(dates.join() === active.join(), 'League calendar changed during refresh');
      games.push(...completedGames(body.events, day, ids));
    } catch (error) {
      throw new Error(`ESPN NBA history for ${day}: ${error.message}`, { cause: error });
    }
  }
  const finals = loadSummary ? await addFinals(games, loadSummary) : games;
  const history = validateHistory({ through, source: scheduleSource, games: finals }, codes);
  // One game per line keeps each daily diff small.
  const rows = history.games.map(g => JSON.stringify(g)).join(',\n');
  await atomicWrite(output, `{"through":"${through}","source":"${scheduleSource}","games":[\n${rows}\n]}\n`);
  return history;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    check(process.argv.length === 2, 'Usage: node refresh-history.mjs');
    const { through, games } = await refreshHistory();
    console.log(`ESPN regular-season history verified through ${through} ET. ${games.length} games.`);
  } catch (error) {
    console.error(`History refresh failed. ${error.message}`);
    process.exitCode = 1;
  }
}

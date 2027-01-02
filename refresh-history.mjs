import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addFinals, dataFailure, extraStats, loadBox, reconcile, validateFinal } from './final-box.mjs';
import { mergeLines, pruneLog, readPlayerLog, serializeLog, validatePlayerLog } from './player-log.mjs';
import {
  atomicWrite, easternTime, fetchScoreboard, matchup, scheduleSource, verifyScoreboard
} from './refresh-schedule.mjs';

// This edition's statistics and team identifiers belong to 2026–27.
const opener = '2026-10-20';
const finale = '2027-04-11';
const cupFinal = '401909456';
const historyFile = fileURLToPath(new URL('history.json', import.meta.url));
// ESPN corrects some box scores a day or two after a game. Every run re-checks
// the saved games of the last three ET days. It stops after two network
// failures in a row, or once two minutes have passed.
const recheckDays = 3;
const recheckNetworkLimit = 2;
const recheckMs = 120000;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

// GitHub reads ::warning:: lines as annotations. Escape the text so that no
// message can end the annotation and start another workflow command.
export function warning(message) {
  return '::warning::' + String(message).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}
// Plain log lines carry error text on one line, so it can never start a workflow command.
const oneLine = error => String(error?.message ?? error).replace(/\s*[\r\n]+\s*/g, ' ').trim();

// One game per line keeps each daily diff small.
export function serializeHistory({ through, games }) {
  return `{"through":"${through}","source":"${scheduleSource}","games":[\n${games.map(g => JSON.stringify(g)).join(',\n')}\n]}\n`;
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

export function finalStats(game, side) {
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

// ESPN may correct a box score after history saved it. Saved games of the last
// three ET days that this run did not download are fetched again and reconciled.
// A self-consistent correction replaces the game's team lines, and lines that
// verify go to the player log. Bounded, and never throws: any problem leaves
// that game as saved.
async function recheckRecent(history, downloaded, load, codes, max, now) {
  const result = { history, lines: new Map(), corrected: [], skipped: [] };
  try {
    const since = shift(history.through, 1 - recheckDays);
    const recent = history.games.filter(g => g.date >= since && !downloaded.has(g.id));
    const queue = recent.slice(Math.max(0, recent.length - max));
    const deadline = +now() + recheckMs;
    // The games a stop leaves unchecked stay as saved too.
    const stop = (from, message) => {
      const error = new Error(message);
      result.skipped.push(...queue.slice(from).map(g => ({ id: g.id, error })));
    };
    let streak = 0;
    for (const [index, g] of queue.entries()) {
      if (+now() > deadline) {
        stop(index, `Re-check stopped after ${recheckMs / 1000} seconds`);
        break;
      }
      let raw;
      try {
        raw = await load(g);
      } catch (error) {
        result.skipped.push({ id: g.id, error });
        streak = dataFailure(error) ? 0 : streak + 1;
        if (streak === recheckNetworkLimit) {
          stop(index + 1, `Re-check stopped after ${recheckNetworkLimit} network failures in a row`);
          break;
        }
        continue;
      }
      streak = 0;
      try {
        const { game, lines, changed } = reconcile(g, raw);
        if (changed.length) {
          const games = result.history.games.map(x => (x.id === g.id ? game : x));
          result.history = validateHistory({ ...result.history, games }, codes);
          result.corrected.push({ id: g.id, changed });
        }
        result.lines.set(g.id, lines);
      } catch (error) {
        result.skipped.push({ id: g.id, error });
      }
    }
    return result;
  } catch (error) {
    return { history, lines: new Map(), corrected: [], skipped: [{ id: 'recent games', error }] };
  }
}

// The player log follows history when it passes the report card's coverage
// check against the previous history and every new game has verified lines.
// Otherwise refresh-players fills the gap later. Re-checked games take their
// current lines, so ESPN's corrections reach the log too. Returns the new text,
// the reason, or nothing: no log, nothing changed, or an unchanged history that
// the log cannot follow anyway. Never throws, so it can never stop history from
// being written.
async function extendPlayerLog(file, previous, history, lines, rechecked, moved) {
  try {
    const saved = await readPlayerLog(file);
    if (saved === null) return {};
    check(previous, 'no earlier verified history');
    validatePlayerLog(saved, previous, { coverage: true });
    const known = new Set(previous.games.map(g => g.id));
    let next = saved;
    let added = 0;
    for (const { id } of history.games) {
      if (known.has(id)) {
        if (rechecked.has(id)) next = mergeLines(next, id, rechecked.get(id));
        continue;
      }
      const { value, error } = lines.get(id) ?? {};
      check(value, `game ${id} has no player lines${error ? `: ${error.message}` : ''}`);
      next = mergeLines(next, id, value);
      added++;
    }
    // Replaced lines can leave a player in no game.
    next = validatePlayerLog(pruneLog(next, history), history, { coverage: true });
    const text = serializeLog(next);
    if (text === serializeLog(saved)) return {};
    const same = id => JSON.stringify(next.games[id]) === JSON.stringify(saved.games[id]);
    return { text, added, updated: [...rechecked.keys()].filter(id => !same(id)).length };
  } catch (error) {
    return moved ? { reason: error?.message ?? String(error) } : {};
  }
}

export async function refreshHistory({
  now = () => new Date(), output = historyFile, load = fetchScoreboard,
  loadSummary = load === fetchScoreboard ? loadBox : undefined,
  playerLog = join(dirname(output), 'player-log.json'), log = console, recheckMax = 45
} = {}) {
  check(Number.isSafeInteger(recheckMax) && recheckMax >= 0, 'Invalid re-check limit');
  const { teams } = JSON.parse(await readFile(new URL('snapshot.json', import.meta.url), 'utf8'));
  const codes = Object.keys(teams);
  const yesterday = shift(easternTime(now()).date, -1);
  check(yesterday >= opener, 'The regular season has not started');
  const through = yesterday > finale ? finale : yesterday;
  const previous = await existing(output, codes);
  if (previous) {
    check(previous.through <= through, 'Saved history extends beyond the previous ET day');
    // Up to date. With box scores, recent games are still re-checked below.
    if (previous.through === through && !loadSummary) return previous;
  }
  // A copy: the player log is checked against the previous history as saved.
  const games = [...(previous?.games ?? [])];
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
  // Each downloaded box score also hands over its player lines, or the error.
  const lines = new Map();
  const sink = (id, value, error) => {
    lines.set(id, { value, error });
  };
  const finals = loadSummary ? await addFinals(games, loadSummary, sink) : games;
  const fresh = validateHistory({ through, source: scheduleSource, games: finals }, codes);
  const recheck = loadSummary ? await recheckRecent(fresh, lines, loadSummary, codes, recheckMax, now) : null;
  const history = recheck?.history ?? fresh;
  const text = serializeHistory(history);
  const moved = !previous || serializeHistory(previous) !== text;
  // The new log is complete and verified before any write. History is written
  // first, whatever happens to the log, so the log is never ahead of it. An
  // unchanged history is not written again.
  const players = await extendPlayerLog(playerLog, previous, history, lines, recheck?.lines ?? new Map(), moved);
  if (moved) await atomicWrite(output, text);
  for (const { id, changed } of recheck?.corrected ?? []) {
    log.log(`History updated for game ${id} from ESPN's corrected box score: ${changed.join(', ')}.`);
  }
  const skipped = recheck?.skipped ?? [];
  if (skipped.length) {
    log.log(`${skipped.length} recent game${skipped.length === 1 ? '' : 's'} could not be re-checked and ` +
      `stay${skipped.length === 1 ? 's' : ''} as saved. ${skipped[0].id}: ${oneLine(skipped[0].error)}`);
  }
  if (players.text !== undefined) {
    try {
      await atomicWrite(playerLog, players.text);
    } catch (error) {
      players.reason = error.message;
    }
  }
  if (players.reason !== undefined) {
    log.log(warning(`Player log not extended (${players.reason}); refresh-players will backfill.`));
  } else if (players.text !== undefined) {
    const { added, updated } = players;
    const rechecked = `${updated} re-checked game${updated === 1 ? '' : 's'}`;
    log.log(moved ? `Player log extended through ${through} with ${added} new game${added === 1 ? '' : 's'}` +
      `${updated ? ` and ${rechecked} updated` : ''}.` : `Player log updated with ${rechecked}.`);
  }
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

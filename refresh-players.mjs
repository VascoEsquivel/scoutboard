// Backfill the player log from ESPN box scores, a bounded number of games per
// run. History decides which games belong. A game's lines are kept only after
// its summary rebuilds the verified team box exactly, or after ESPN's corrected,
// self-consistent box replaces the saved one in history. A run that keeps
// nothing never touches the saved files, except to move the log's cutoff.
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dataFailure, extraStats, loadBox, reconcile } from './final-box.mjs';
import {
  emptyLog, logCoverage, mergeLines, playerLogFile, pruneLog, readPlayerLog, serializeLog, validatePlayerLog,
  writePlayerLog
} from './player-log.mjs';
import { serializeHistory, validateHistory, warning } from './refresh-history.mjs';
import { atomicWrite } from './refresh-schedule.mjs';

const defaultHistory = fileURLToPath(new URL('history.json', import.meta.url));
// Downloads stop after this many network failures in a row.
const networkLimit = 3;
// The job log names at most this many failed games.
const shownFailures = 10;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const messageOf = error => error?.message ?? String(error);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const percent = (part, total) => `${(100 * part / total).toFixed(1)}%`;

async function readHistory(file) {
  const { teams } = JSON.parse(await readFile(new URL('snapshot.json', import.meta.url), 'utf8'));
  const codes = Object.keys(teams);
  const history = validateHistory(JSON.parse(await readFile(file, 'utf8')), codes);
  check(history.games.every(g => extraStats.every(k => Object.hasOwn(g.a, k) && Object.hasOwn(g.h, k))),
    'History has no verified final box scores');
  return { history, codes };
}

// The saved log restricted to history. Saved games that no longer verify are
// dropped, so they are downloaded again. Unparsable text or a broken structure
// starts a new log. Any other read error stops the run.
async function savedLog(file, history, log) {
  let saved;
  try {
    saved = await readPlayerLog(file);
  } catch (error) {
    if (!(error?.cause instanceof SyntaxError)) throw error;
    log.log(warning(`${error.message} Starting a new player log.`));
    return { saved: null, current: emptyLog(history.through) };
  }
  if (saved === null) return { saved, current: emptyLog(history.through) };
  try {
    // The structure and players map now. Games are checked one by one below.
    validatePlayerLog({ ...saved, games: record(saved.games) ? {} : saved.games }, history, { partial: true });
  } catch (error) {
    log.log(warning(`Player log is damaged (${error.message}). Starting a new player log.`));
    return { saved, current: emptyLog(history.through) };
  }
  const current = pruneLog(saved, history);
  try {
    return { saved, current: validatePlayerLog(current, history, { partial: true }) };
  } catch (problem) {
    const games = {};
    const dropped = [];
    for (const [id, game] of Object.entries(current.games)) {
      try {
        validatePlayerLog({ ...current, games: { [id]: game } }, history, { partial: true });
        games[id] = game;
      } catch (error) {
        dropped.push(error.message);
      }
    }
    if (!dropped.length) throw problem;
    log.log(warning(`${dropped.length} saved game${dropped.length === 1 ? '' : 's'} failed validation and will ` +
      `be downloaded again. ${dropped[0]}`));
    return { saved, current: pruneLog({ ...current, games }, history) };
  }
}

// True when the saved log differs from the current one only in its cutoff.
function onlyThrough(saved, current) {
  try {
    return saved.through !== current.through &&
      serializeLog({ ...saved, through: current.through }) === serializeLog(current);
  } catch {
    return false;
  }
}

// One game. Only a failed download counts toward the network limit. An HTTP 4xx
// reply, or anything wrong with the reply, is a data failure for that game
// alone. Never throws.
async function download(g, load) {
  let raw;
  try {
    raw = await load(g);
  } catch (error) {
    return { id: g.id, error, network: !dataFailure(error) };
  }
  try {
    return { id: g.id, ...reconcile(g, raw) };
  } catch (error) {
    return { id: g.id, error };
  }
}

export async function refreshPlayers({
  historyFile = defaultHistory, output = playerLogFile, load = loadBox, max = 700, concurrency = 3, gapMs = 150,
  saveEvery = 50, sleep = pause, log = console
} = {}) {
  check([max, concurrency, saveEvery].every(Number.isSafeInteger) && max >= 0 && concurrency > 0 && saveEvery > 0 &&
    Number.isFinite(gapMs) && gapMs >= 0, 'Invalid player backfill options');
  const loaded = await readHistory(historyFile);
  const { codes } = loaded;
  let { history } = loaded;
  const { saved, current: start } = await savedLog(output, history, log);
  let current = start;
  const queue = history.games.filter(g => !Object.hasOwn(current.games, g.id)).slice(0, max);
  const failed = [];
  const corrected = [];
  let added = 0;
  let unsaved = 0;
  let wrote = false;
  let historyChanged = false;
  // Both files are checked before either is written. History goes first, so
  // the log is never ahead of it.
  async function save() {
    validatePlayerLog(current, history, { partial: true });
    if (historyChanged) {
      await atomicWrite(historyFile, serializeHistory(validateHistory(history, codes)));
      historyChanged = false;
    }
    await writePlayerLog(output, current);
    wrote = true;
    unsaved = 0;
  }
  // Up to `concurrency` downloads at once, each started at least gapMs after
  // the previous one. Results merge in history order, so the latest name and
  // position come from the latest game whatever order replies arrive in.
  const inflight = [];
  let started = 0;
  let streak = 0;
  let stopped = false;
  let gap = Promise.resolve();
  while (inflight.length || (!stopped && started < queue.length)) {
    while (!stopped && started < queue.length && inflight.length < concurrency) {
      await gap;
      inflight.push(download(queue[started++], load));
      if (started < queue.length) gap = sleep(gapMs);
    }
    const { id, game, lines, changed, kind, error, network } = await inflight.shift();
    streak = network ? streak + 1 : 0;
    if (lines) {
      try {
        // ESPN's corrected team lines replace the saved ones only if history still validates.
        const next = changed.length ?
          validateHistory({ ...history, games: history.games.map(g => (g.id === id ? game : g)) }, codes) : history;
        const merged = mergeLines(current, id, lines);
        validatePlayerLog({ ...merged, games: { [id]: merged.games[id] } }, next, { partial: true });
        if (changed.length) {
          history = next;
          historyChanged = true;
          corrected.push(id);
          log.log(`History updated for game ${id} from ESPN's corrected box score: ${changed.join(', ')}.`);
        } else if (kind === 'players') {
          log.log(`Game ${id}: ESPN's team box disagrees with its own player lines, which match history's ` +
            'saved totals. Lines saved, history unchanged.');
        }
        current = merged;
        added++;
        unsaved++;
      } catch (problem) {
        failed.push({ id, message: messageOf(problem) });
      }
    } else {
      failed.push({ id, message: messageOf(error) });
    }
    if (streak === networkLimit) {
      stopped = true;
      log.log(warning(`Box score downloads stopped after ${networkLimit} network failures in a row. ` +
        'The next run continues from the last saved game.'));
    }
    if (unsaved >= saveEvery) {
      await save();
      // Progress survives in the job log even if the run is cut short later.
      log.log(`Player log saved with ${Object.keys(current.games).length} of ${history.games.length} games.`);
    }
  }
  if (unsaved) {
    await save();
  } else if (onlyThrough(saved, current)) {
    // Nothing new, but the log follows history's cutoff.
    validatePlayerLog(current, history, { partial: true });
    await writePlayerLog(output, current);
    wrote = true;
  }
  const missing = history.games.filter(g => !Object.hasOwn(current.games, g.id)).length;
  // Without a write this run, the file on disk is what the build will read.
  const final = wrote ? current : saved;
  let covered = false;
  try {
    validatePlayerLog(final, history, { coverage: true });
    covered = true;
  } catch {
    // The build hides the report card and says why.
  }
  let complete = false;
  if (!missing) {
    try {
      validatePlayerLog(final, history);
      complete = true;
    } catch (error) {
      log.log(warning(`The player log has every game but fails the full check. ${error.message}`));
    }
  }
  return { added, failed, missing, total: history.games.length, complete, covered, corrected };
}

// Offline. The report card's check: history's cutoff, only history's games, at
// least 98% of them, and every logged game exact.
export async function checkPlayers({ historyFile = defaultHistory, output = playerLogFile } = {}) {
  const { history } = await readHistory(historyFile);
  const saved = await readPlayerLog(output);
  check(saved !== null, 'No player log');
  const [logged, total] = logCoverage(saved, history);
  try {
    validatePlayerLog(saved, history, { coverage: true });
  } catch (error) {
    throw new Error(`${error.message} (${logged} of ${total} games logged)`, { cause: error });
  }
  return { through: history.through, games: total, logged, players: Object.keys(saved.players).length };
}

// --check fails the command when the report card could not use the log.
// --backfill never does: the site is built either way, without the scorecard
// if need be.
export async function main(args = process.argv.slice(2), options = {}, log = console) {
  const mode = args.length === 1 ? args[0] : null;
  if (mode === '--check') {
    try {
      const { through, games, logged, players } = await checkPlayers(options);
      log.log(`Player log verified through ${through}: ${logged} of ${games} games (${percent(logged, games)}) ` +
        `and ${players} players.`);
      return 0;
    } catch (error) {
      log.error(`Player log check failed. ${messageOf(error)}`);
      return 1;
    }
  }
  if (mode !== '--backfill') {
    log.error('Usage: node refresh-players.mjs --backfill | --check');
    return 1;
  }
  try {
    const { added, failed, missing, total, complete, covered } = await refreshPlayers({ ...options, log });
    for (const { id, message } of failed.slice(0, shownFailures)) {
      log.log(warning(`Player lines for game ${id} not saved. ${message}`));
    }
    if (failed.length > shownFailures) log.log(warning(`${failed.length - shownFailures} more games not saved.`));
    log.log(`Player log: ${added} games added, ${failed.length} not saved, ${missing} missing. ` + (complete ?
      'Complete and verified.' : covered ? `Enough for the report card: ${total - missing} of ${total} games.` :
      'Not complete yet.'));
  } catch (error) {
    log.log(warning(`Player log backfill failed. ${messageOf(error)}`));
  }
  return 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) process.exitCode = await main();

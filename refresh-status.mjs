// Log ESPN's NBA injury report as compact snapshots. The report only shows the
// present, so its history cannot be rebuilt later. Keep ids, status codes and
// dates only, never names or comments, and add a line only when a row changes.
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { atomicWrite } from './refresh-schedule.mjs';

export const injurySource = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries';
export const statusLogFile = fileURLToPath(new URL('status-log.ndjson', import.meta.url));
// Any other report status, including a missing one, is stored as 9.
export const statusCodes = Object.freeze({ Out: 0, Doubtful: 1, Questionable: 2, 'Day-To-Day': 3, Probable: 4 });
const codes = new Map(Object.entries(statusCodes).map(([name, code]) => [name.toLowerCase(), code]));
const storedCodes = new Set([...codes.values(), 9]);
const playerLink = /\/nba\/player\/_\/id\/(\d+)/;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// GitHub turns these lines into annotations. Escape them so that no message
// text can end the annotation and start another workflow command.
const warning = message => '::warning::' +
  String(message).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

// Keep ESPN's text only when it names a real UTC instant. JavaScript would
// silently move February 30 or 24:00 to another day.
function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value.slice(0, -1)) ? time : null;
}

function calendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? value : null;
}

export function statusCode(status) {
  return typeof status === 'string' ? codes.get(status.trim().toLowerCase()) ?? 9 : 9;
}

// The report has no athlete id field. The id appears only in profile links,
// and every matching link must agree.
function playerId(athlete) {
  const ids = new Set();
  for (const link of Array.isArray(athlete?.links) ? athlete.links : []) {
    const match = typeof link?.href === 'string' && link.href.match(playerLink);
    if (match) ids.add(match[1]);
  }
  const [text] = ids;
  const id = Number(text);
  return ids.size === 1 && Number.isSafeInteger(id) && id > 0 && String(id) === text ? id : null;
}

// One row per player. The latest update wins. Equal times prefer a known, more
// serious status, then a later return date, then the later text, so the feed
// order never matters.
function replaces(row, old) {
  const [time, previous] = [row[2], old[2]].map(text => text === null ? -Infinity : Date.parse(text));
  if (time !== previous) return time > previous;
  if (row[1] !== old[1]) return row[1] < old[1];
  if (row[3] !== old[3]) return (row[3] ?? '') > (old[3] ?? '');
  return (row[2] ?? '') > (old[2] ?? '');
}

// Rows are [ESPN player id, status code, updated UTC or null, return date or null].
export function parseInjuries(feed) {
  check(record(feed) && Array.isArray(feed.injuries) && feed.injuries.length > 0, 'Unexpected ESPN injury feed');
  const players = new Map();
  let entries = 0;
  let skipped = 0;
  for (const team of feed.injuries) {
    check(record(team) && Array.isArray(team.injuries), 'Unexpected team in the ESPN injury feed');
    for (const entry of team.injuries) {
      check(record(entry), 'Unexpected entry in the ESPN injury feed');
      entries++;
      const id = playerId(entry.athlete);
      if (id === null) {
        skipped++;
        continue;
      }
      const row = [id, statusCode(entry.status), instant(entry.date) === null ? null : entry.date,
        calendarDay(entry.details?.returnDate)];
      const old = players.get(id);
      if (!old || replaces(row, old)) players.set(id, row);
    }
  }
  const rows = [...players.values()].sort((a, b) => a[0] - b[0]);
  // A report without usable ids or statuses means the format changed. Never
  // record that as every player becoming healthy or unknown.
  check(rows.length > 0, 'No ESPN player ids in the injury feed');
  check(rows.some(row => row[1] !== 9), 'No recognized statuses in the ESPN injury feed');
  return { rows, entries, skipped };
}

function validRow(row, index, rows) {
  return Array.isArray(row) && row.length === 4 && Number.isSafeInteger(row[0]) && row[0] > 0 &&
    (index === 0 || row[0] > rows[index - 1][0]) && storedCodes.has(row[1]) &&
    (row[2] === null || instant(row[2]) !== null) && (row[3] === null || calendarDay(row[3]) === row[3]);
}

// Every line must be a snapshot this module could have written. Blank lines
// are ignored.
export function parseStatusLog(text) {
  const snapshots = [];
  text.split('\n').forEach((line, index) => {
    if (!line.trim()) return;
    let snapshot;
    try {
      snapshot = JSON.parse(line);
    } catch {
      throw new Error(`Status log line ${index + 1} is not JSON`);
    }
    check(record(snapshot) && Object.keys(snapshot).join() === 'ts,rows' && typeof snapshot.ts === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(snapshot.ts) && instant(snapshot.ts) !== null &&
      Array.isArray(snapshot.rows) && snapshot.rows.every(validRow), `Invalid status log line ${index + 1}`);
    snapshots.push(snapshot);
  });
  return snapshots;
}

export async function fetchInjuries(fetchImpl = fetch) {
  const response = await fetchImpl(injurySource, {
    headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  check(response.status === 200, `ESPN returned HTTP ${response.status}`);
  check(/^application\/json(?:;|$)/i.test(response.headers.get('content-type')), 'Expected ESPN JSON');
  try {
    return await response.json();
  } catch (error) {
    // Report a fixed message instead of echoing the downloaded text.
    if (error instanceof SyntaxError) throw new Error('ESPN injury feed is not valid JSON');
    throw error;
  }
}

async function readLog(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

export async function refreshStatus({ fetchImpl = fetch, now = () => new Date(), output = statusLogFile } = {}) {
  // Check the saved log before downloading. Never add to a log with a line
  // this module could not have written.
  const before = await readLog(output);
  const last = parseStatusLog(before).at(-1);
  const { rows, entries, skipped } = parseInjuries(await fetchInjuries(fetchImpl));
  const time = now();
  check(time instanceof Date && Number.isFinite(+time), 'Invalid build time');
  const ts = time.toISOString().slice(0, 19) + 'Z';
  const appended = JSON.stringify(rows) !== JSON.stringify(last?.rows);
  if (appended) {
    const kept = before && !before.endsWith('\n') ? before + '\n' : before;
    await atomicWrite(output, kept + JSON.stringify({ ts, rows }) + '\n');
  }
  return { ts, appended, rows, entries, skipped };
}

// The build never depends on this log. Report every problem as a warning and
// leave the exit code at 0.
export async function main(args = process.argv.slice(2), options = {}, log = console) {
  try {
    check(args.length === 0, 'Usage: node refresh-status.mjs');
    const { appended, rows, skipped } = await refreshStatus(options);
    if (skipped) log.log(warning(`ESPN injury report entries skipped without a player id: ${skipped}.`));
    log.log(`ESPN injury report checked for ${rows.length} players. ` +
      (appended ? 'Added a snapshot to the status log.' : 'No change since the last snapshot.'));
  } catch (error) {
    log.log(warning(`Injury report not logged. ${error?.message ?? error}`));
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();

import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
export const scheduleSource = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard';
const aliases = new Map(Object.entries({
  GS: 'GSW', NO: 'NOP', NY: 'NYK', SA: 'SAS', UTAH: 'UTA', WSH: 'WAS'
}));
const statusNames = new Set([
  'STATUS_SCHEDULED', 'STATUS_IN_PROGRESS', 'STATUS_END_PERIOD', 'STATUS_HALFTIME', 'STATUS_FINAL'
]);
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
});

function check(valid, message) {
  if (!valid) throw new Error(message);
}

// ESPN normally sends UTC to the minute. Reject ambiguous local times and
// dates JavaScript would silently normalize, such as February 30.
function utc(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{3})?)?Z$/.test(value),
    'Expected a UTC timestamp');
  const instant = new Date(value);
  check(Number.isFinite(+instant) && instant.toISOString().startsWith(value.slice(0, -1)),
    'Invalid UTC timestamp');
  return instant;
}

export function easternTime(instant) {
  const { year, month, day, hour, minute } = Object.fromEntries(
    eastern.formatToParts(instant).map(p => [p.type, p.value]));
  return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
}

// Calendar arithmetic uses date labels, not 24-hour intervals in local time.
export function scheduleDays(date) {
  const day = utc(`${date}T00:00Z`);
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7 - 7);
  return Array.from({ length: 21 }, () => {
    const label = day.toISOString().slice(0, 10);
    day.setUTCDate(day.getUTCDate() + 1);
    return label;
  });
}

// Also called when building from an already downloaded schedule. Never
// require a network request or today's date to reproduce a previous build.
export function validateSchedule(payload, teamCodes) {
  const { date, fetchedAt, source, games } = payload ?? {};
  check(source === scheduleSource, 'Unrecognized schedule source');
  check(date === easternTime(utc(fetchedAt)).date, 'Schedule date does not match retrieval time in ET');
  const days = scheduleDays(date);
  check(games && typeof games === 'object' && !Array.isArray(games) &&
    Object.keys(games).length === days.length, 'Expected three complete weeks');
  const codes = new Set(teamCodes);
  let total = 0;
  for (const day of days) {
    check(Object.hasOwn(games, day) && Array.isArray(games[day]), `Missing slate for ${day}`);
    const seen = new Set();
    for (const row of games[day]) {
      check(Array.isArray(row) && row.length === 3, `Malformed game for ${day}`);
      const [away, home, time] = row;
      for (const code of [away, home]) {
        check(codes.has(code), `Unknown NBA team for ${day}`);
        check(!seen.has(code), `${code} plays twice on ${day}`);
        seen.add(code);
      }
      check(typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time), `Invalid tip time for ${day}`);
      total++;
    }
  }
  check(total > 0, 'No games in the schedule window');
  return { date, games, fetchedAt, source };
}

export function matchup(event, day, ids) {
  const { id, competitions, status } = event;
  check(typeof id === 'string' && /^\d+$/.test(id) && !ids.has(id), 'Missing or duplicate game ID');
  ids.add(id);
  check(Array.isArray(competitions) && competitions.length === 1 && competitions[0]?.id === id,
    `Invalid competition for game ${id}`);
  const game = competitions[0];
  const name = status?.type?.name;
  check(statusNames.has(name) && game.status?.type?.name === name,
    `Postponed, unconfirmed or unknown status for game ${id}`);
  for (const type of [status.type, game.status.type]) {
    check(!/\b(?:TBD|TBA|PPD|postponed|cancell?ed|delayed|suspended|if necessary|to be (?:determined|announced))\b/i
      .test([type.description, type.detail, type.shortDetail].join(' ')), `Unconfirmed game ${id}`);
  }
  check(game.timeValid === true && game.date === event.date && game.startDate === event.date,
    `Unconfirmed tip time for game ${id}`);
  const tip = utc(event.date);
  const local = easternTime(tip);
  check(local.date === day && tip.getUTCSeconds() === 0 && tip.getUTCMilliseconds() === 0,
    `Unexpected tip date or precision for game ${id}`);
  check(Array.isArray(game.competitors) && game.competitors.length === 2, `Invalid teams for game ${id}`);
  function team(side) {
    const code = game.competitors.find(c => c.homeAway === side)?.team?.abbreviation;
    check(typeof code === 'string', `Missing ${side} team for game ${id}`);
    return aliases.get(code) ?? code;
  }
  return [team('away'), team('home'), local.time];
}

export async function fetchScoreboard(day, fetchImpl = fetch) {
  const url = `${scheduleSource}?dates=${day.replaceAll('-', '')}`;
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  check(response.status === 200, `ESPN returned HTTP ${response.status}`);
  check(/^application\/json(?:;|$)/i.test(response.headers.get('content-type')), 'Expected ESPN JSON');
  return response.json();
}

export function verifyScoreboard({ leagues, events }, day, days) {
  const league = leagues?.[0];
  check(Array.isArray(leagues) && leagues.length === 1 && league?.slug === 'nba' && league.id === '46' &&
    league.calendarType === 'day' && league.calendarIsWhitelist === true && Array.isArray(league.calendar),
    'Unverified NBA calendar');
  check(league.calendar.length > 0, 'No games in ESPN season calendar');
  // Each reply carries a whitelist of scheduled dates. Require every reply
  // to agree on the active days before accepting any empty event list.
  check(utc(league.calendarStartDate).toISOString().slice(0, 10) <= days[0] &&
    utc(league.calendarEndDate).toISOString().slice(0, 10) > days.at(-1), 'Window outside NBA calendar');
  const dates = new Set(league.calendar.map(value => utc(value).toISOString().slice(0, 10)));
  check(Array.isArray(events) && dates.has(day) === (events.length > 0), 'Missing events or inconsistent off day');
  return days.filter(d => dates.has(d));
}

export async function atomicWrite(output, text) {
  const pending = `${output}.${randomUUID()}.tmp`;
  try {
    await writeFile(pending, text, { flag: 'wx' });
    await rename(pending, output);
  } finally {
    await rm(pending, { force: true });
  }
}

export async function refreshSchedule({
  fetchImpl = fetch, now = () => new Date(), output = join(root, 'schedule.json')
} = {}) {
  const { teams } = JSON.parse(await readFile(join(root, 'snapshot.json'), 'utf8'));
  const date = easternTime(now()).date;
  const days = scheduleDays(date);
  const games = {};
  const ids = new Set();
  let calendar;
  for (const day of days) {
    try {
      const body = await fetchScoreboard(day, fetchImpl);
      const activeDays = verifyScoreboard(body, day, days).join(',');
      calendar ??= activeDays;
      check(calendar === activeDays, 'League calendar changed during refresh');
      games[day] = body.events.map(e => matchup(e, day, ids))
        .sort((a, b) => a[2].localeCompare(b[2]) || a[0].localeCompare(b[0]));
    } catch (error) {
      throw new Error(`ESPN NBA schedule for ${day}: ${error.message}`, { cause: error });
    }
  }
  const schedule = validateSchedule({
    date, games, fetchedAt: now().toISOString(), source: scheduleSource
  }, Object.keys(teams));
  if (output !== null) await atomicWrite(output, JSON.stringify(schedule, null, 2) + '\n');
  return schedule;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    check(!args.length || (args.length === 1 && args[0] === '--check'),
      'Usage: node refresh-schedule.mjs [--check]');
    const { date, games } = await refreshSchedule(args.length ? { output: null } : {});
    const days = Object.keys(games);
    console.log(`${args.length ? 'Checked' : 'Saved'} ESPN NBA schedule for ${date} ET. ` +
      `${Object.values(games).flat().length} games from ${days[0]} through ${days.at(-1)}.`);
  } catch (error) {
    console.error(`Schedule refresh failed. ${error.message}`);
    process.exitCode = 1;
  }
}

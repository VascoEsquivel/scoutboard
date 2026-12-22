import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { refreshSchedule, scheduleDays, scheduleSource, validateSchedule } from './refresh-schedule.mjs';

const now = () => new Date('2026-12-21T05:30:00.000Z');
const codes = ['GSW', 'WAS', 'NYK', 'SAS', 'UTA', 'NOP'];
const slate = {
  '2026-12-20': [event('10', '2026-12-21T00:30Z', 'GS', 'WSH')],
  '2026-12-21': [
    event('11', '2026-12-22T03:00Z', 'UTAH', 'NO'),
    event('12', '2026-12-22T00:00Z', 'NY', 'SA')
  ]
};

function event(id, date, away, home) {
  const status = () => ({ type: { name: 'STATUS_SCHEDULED', detail: 'Scheduled' } });
  return {
    id, date, status: status(),
    competitions: [{
      id, date, startDate: date, status: status(), timeValid: true,
      competitors: [
        { homeAway: 'home', team: { abbreviation: home } },
        { homeAway: 'away', team: { abbreviation: away } }
      ]
    }]
  };
}

// Keep every test offline, including write-failure and rollover cases.
function fixture(games = slate, change = () => {}) {
  return async (url, options) => {
    const day = new URL(url).searchParams.get('dates').replace(/^(....)(..)(..)$/, '$1-$2-$3');
    assert.equal(url, `${scheduleSource}?dates=${day.replaceAll('-', '')}`);
    assert.equal(options.redirect, 'error');
    const payload = {
      leagues: [{
        id: '46', slug: 'nba', calendarType: 'day', calendarIsWhitelist: true,
        calendarStartDate: '2025-10-01T07:00Z', calendarEndDate: '2027-06-26T06:59Z',
        calendar: Object.keys(games).map(d => `${d}T08:00Z`)
      }],
      events: structuredClone(games[day] ?? [])
    };
    return change(payload, day) ?? Response.json(payload);
  };
}

function download(fetchImpl = fixture(), options = {}) {
  return refreshSchedule({ now, output: null, fetchImpl, ...options });
}

test('covers three Monday–Sunday weeks, including yesterday and verified off days', async () => {
  const requested = [];
  const payload = await download(fixture(slate, (_, day) => { requested.push(day); }));
  assert.equal(payload.date, '2026-12-21');
  assert.equal(payload.source, scheduleSource);
  assert.equal(payload.fetchedAt, now().toISOString());
  assert.equal(requested.length, 21);
  assert.equal(requested[0], '2026-12-14');
  assert.equal(requested.at(-1), '2027-01-03');
  assert.deepEqual(Object.keys(payload.games), requested);
  assert.deepEqual(payload.games['2026-12-24'], []);
  assert.deepEqual(payload.games['2026-12-20'], [['GSW', 'WAS', '19:30']]);
  assert.deepEqual(payload.games['2026-12-21'], [['NYK', 'SAS', '19:00'], ['UTA', 'NOP', '22:00']]);
  assert.deepEqual(validateSchedule(payload, codes), payload);
});

test('the ET date rolls over at local midnight, even on a Monday', async () => {
  const sunday = await download(fixture(), { now: () => new Date('2026-12-21T04:59:59Z') });
  assert.equal(sunday.date, '2026-12-20');
  assert.equal(Object.keys(sunday.games)[0], '2026-12-07');
  assert.equal(Object.keys(sunday.games).at(-1), '2026-12-27');
  assert.equal(scheduleDays('2026-12-21')[0], '2026-12-14');
  let count = 0;
  await assert.rejects(download(fixture(), {
    now: () => count++ ? now() : new Date('2026-12-21T04:59:59Z')
  }), /retrieval time/);
});

test('uses the real UTC offset on both sides of spring and fall DST changes', async () => {
  for (const [before, after, firstTime, secondTime] of [
    ['2026-03-07', '2026-03-08', '18:00', '19:00'],
    ['2026-10-31', '2026-11-01', '19:00', '18:00']
  ]) {
    const feed = fixture({
      [before]: [event('1', `${before}T23:00Z`, 'GS', 'WSH')],
      [after]: [event('2', `${after}T23:00Z`, 'GS', 'WSH')]
    });
    const { games } = await download(feed, { now: () => new Date(`${after}T14:00Z`) });
    assert.equal(games[before][0][2], firstTime);
    assert.equal(games[after][0][2], secondTime);
    assert.equal(Object.keys(games).length, 21);
  }
});

test('rejects unverified calendars, calendar disagreement, missing dates and false off days', async () => {
  for (const [mutate, error] of [
    [body => { body.leagues[0].slug = 'wnba'; }, /Unverified/],
    [body => { body.leagues[0].calendarIsWhitelist = false; }, /Unverified/],
    [body => { body.leagues[0].calendarEndDate = '2026-12-20T08:00Z'; }, /outside/],
    [body => { body.leagues[0].calendar.pop(); }, /calendar changed/],
    [body => { delete body.events; }, /Missing events/],
    [body => { body.events = []; }, /Missing events/]
  ]) {
    await assert.rejects(download(fixture(slate, (body, day) => {
      if (day === '2026-12-20') mutate(body);
    })), error);
  }
  await assert.rejects(download(fixture({})), /No games/);
});

test('rejects postponed, uncertain, duplicate and malformed games', async () => {
  for (const [mutate, error] of [
    [e => { e.status.type.name = 'STATUS_POSTPONED'; }, /Postponed/],
    [e => { e.competitions[0].status.type.detail = 'Time TBD'; }, /Unconfirmed game/],
    [e => { e.competitions[0].timeValid = false; }, /Unconfirmed tip/],
    [e => { delete e.competitions[0].startDate; }, /Unconfirmed tip/],
    [e => { e.competitions[0].competitors[0].homeAway = 'away'; }, /Missing home/],
    [e => { e.competitions[0].competitors[0].team.abbreviation = 'TBD'; }, /Unknown NBA team/],
    [e => { e.competitions[0].competitors[0].team.abbreviation = 'SA'; }, /plays twice/],
    [e => { e.id = '10'; }, /duplicate game ID/],
    [e => { e.date = e.competitions[0].date = e.competitions[0].startDate = '2026-12-21T00:30Z'; }, /tip date/],
    [e => { e.date = e.competitions[0].date = e.competitions[0].startDate = '2026-12-21T12:00'; }, /UTC/]
  ]) {
    const games = structuredClone(slate);
    mutate(games['2026-12-21'][0]);
    await assert.rejects(download(fixture(games)), error);
  }
});

test('build validation checks the saved window, edition, teams, source and clock', async () => {
  const good = await download();
  for (const mutate of [
    p => { p.source = 'https://example.org'; },
    p => { p.fetchedAt = '2026-12-22T07:00:00Z'; },
    p => { p.fetchedAt = '2026-02-30T15:00:00Z'; },
    p => { delete p.games['2026-12-24']; },
    p => { p.games['2026-12-13'] = []; },
    p => { p.games['2026-12-24'] = [['GSW', 'GSW', '10:00']]; },
    p => { p.games[p.date][0][2] = '24:00'; },
    p => { p.games[p.date][0].push('extra'); }
  ]) {
    const copy = structuredClone(good);
    mutate(copy);
    assert.throws(() => validateSchedule(copy, codes));
  }
});

test('only a complete successful refresh replaces the previous file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'scoutboard-refresh-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, 'schedule.json');
  await writeFile(output, 'previous edition');
  for (const fail of [
    () => { throw new Error('connection lost'); },
    () => new Response('blocked', { status: 403 }),
    () => new Response('<html>not JSON</html>'),
    () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    body => { delete body.events; }
  ]) {
    const feed = fixture(slate, (body, day) => day === '2027-01-03' ? fail(body) : undefined);
    await assert.rejects(download(feed, { output }), /2027-01-03/);
    assert.equal(await readFile(output, 'utf8'), 'previous edition');
  }
  const schedule = await download(fixture(), { output });
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), schedule);
  assert.deepEqual(await readdir(dir), ['schedule.json']);
});

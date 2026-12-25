import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  injurySource, main, parseInjuries, parseStatusLog, refreshStatus, statusCode
} from './refresh-status.mjs';

// Shaped like the live report on 2026-12-24: one block per team, the ESPN id
// only inside profile links, and free text that must never be stored.
function entry(id, status, date, returnDate) {
  const slug = `player-${id}`;
  const profile = `https://www.espn.com/nba/player/_/id/${id}/${slug}`;
  return {
    id: String(500000 + id % 1000), longComment: `${slug} long comment`, shortComment: `${slug} short comment`,
    status, date,
    athlete: {
      displayName: `Name ${id}`, firstName: 'Name', lastName: String(id), shortName: `N. ${id}`,
      headshot: { href: `https://a.espncdn.com/i/headshots/nba/players/full/${id}.png`, alt: `Name ${id}` },
      position: { name: 'Guard', displayName: 'Guard', abbreviation: 'G' },
      team: { id: '1', displayName: 'Atlanta Hawks', abbreviation: 'ATL' },
      status: { id: '1', name: 'Active', type: 'active', abbreviation: 'Active' }, notes: [],
      links: [
        { rel: ['playercard', 'desktop', 'athlete'], href: profile },
        { rel: ['stats', 'desktop', 'athlete'], href: `https://www.espn.com/nba/player/stats/_/id/${id}/${slug}` },
        { rel: ['stats', 'sportscenter', 'app', 'athlete'],
          href: `sportscenter://x-callback-url/showClubhouse?uid=s:40~l:46~a:${id}&section=stats` },
        { rel: ['overview', 'desktop', 'athlete'], href: profile }
      ]
    },
    source: { id: '1', description: 'basic/manual', state: 'basic' },
    type: { id: '1', name: 'INJURY_STATUS_OUT', description: 'out', abbreviation: 'O' },
    details: {
      fantasyStatus: { description: 'OUT', abbreviation: 'OUT' }, type: 'Ankle', location: 'Leg', detail: 'Sprain',
      side: 'Left', ...(returnDate === undefined ? {} : { returnDate })
    }
  };
}

function feed() {
  return {
    timestamp: '2026-12-24T22:45:09Z', status: 'success',
    season: { year: 2027, type: 2, name: 'Regular Season', displayName: '2026-27' },
    injuries: [
      { id: '1', displayName: 'Atlanta Hawks', injuries: [
        entry(4397183, 'Day-To-Day', '2026-12-21T18:05:30Z', '2026-12-26'),
        entry(987654, 'Out', '2026-12-19T21:43Z', '2027-01-10'),
        entry(3136195, 'Questionable', '2026-12-24T16:00Z')
      ] },
      { id: '2', displayName: 'Boston Celtics', injuries: [
        // Same player, earlier in the same minute: the later update above wins.
        entry(4397183, 'Out', '2026-12-21T18:05Z', '2027-01-02'),
        entry(5104157, 'Doubtful', '2026-02-30T10:00Z', '2027-02-29'),
        entry(4594268, 'Probable', '2026-12-24T16:00:59Z', '2028-02-29'),
        entry(4066457, 'Suspension', '2026-12-22 10:00', 'TBD'),
        entry(1966, 'Out', '2026-12-23T01:15Z', '2026-12-27')
      ] }
    ]
  };
}

// Numeric id order, the latest update per player, and null for impossible dates.
const expected = [
  [1966, 0, '2026-12-23T01:15Z', '2026-12-27'],
  [987654, 0, '2026-12-19T21:43Z', '2027-01-10'],
  [3136195, 2, '2026-12-24T16:00Z', null],
  [4066457, 9, null, null],
  [4397183, 3, '2026-12-21T18:05:30Z', '2026-12-26'],
  [4594268, 4, '2026-12-24T16:00:59Z', '2028-02-29'],
  [5104157, 1, null, null]
];
const freeText = /Name|comment|Ankle|Sprain|Guard|Hawks|Celtics|headshot/;
const at = iso => () => new Date(iso);

function serve(payload) {
  return async (url, options) => {
    assert.equal(url, injurySource);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json(structuredClone(payload));
  };
}

async function tempLog(t) {
  const dir = await mkdtemp(join(tmpdir(), 'scoutboard-status-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, output: join(dir, 'status-log.ndjson') };
}

function collect() {
  const lines = [];
  return { lines, log: { log: line => lines.push(line) } };
}

test('a report shaped like the live feed becomes sorted id, status, update and return rows', () => {
  const { rows, entries, skipped } = parseInjuries(feed());
  assert.deepEqual(rows, expected);
  assert.equal(entries, 8);
  assert.equal(skipped, 0);
  assert.doesNotMatch(JSON.stringify(rows), freeText);
});

test('report statuses map to fixed codes and anything else is 9', () => {
  for (const [status, code] of [
    ['Out', 0], ['Doubtful', 1], ['Questionable', 2], ['Day-To-Day', 3], ['Probable', 4], ['out', 0],
    [' Day-To-Day ', 3], ['Suspension', 9], ['Day To Day', 9], ['GTD', 9], ['', 9], [null, 9], [undefined, 9],
    [0, 9], [{ description: 'Out' }, 9], ['constructor', 9]
  ]) assert.equal(statusCode(status), code, String(status));
});

test('entries without exactly one ESPN player id are skipped and counted', () => {
  const report = feed();
  const strays = [
    e => { delete e.athlete; },
    e => { delete e.athlete.links; },
    e => { e.athlete.links = e.athlete.links[0].href; },
    e => { e.athlete.links = e.athlete.links.slice(1, 3); },
    e => { e.athlete.links[3].href = e.athlete.links[3].href.replace('4000001', '4000002'); },
    e => { for (const link of e.athlete.links) link.href = link.href.replace('4000001', '0'); },
    e => { for (const link of e.athlete.links) link.href = link.href.replace('4000001', '04000001'); },
    e => { for (const link of e.athlete.links) link.href = link.href.replace('4000001', '99999999999999999999'); },
    e => { for (const link of e.athlete.links) link.href = 4000001; }
  ];
  for (const change of strays) {
    const stray = entry(4000001, 'Out', '2026-12-24T16:00Z', '2027-01-02');
    change(stray);
    report.injuries[1].injuries.push(stray);
  }
  const { rows, entries, skipped } = parseInjuries(report);
  assert.deepEqual(rows, expected);
  assert.equal(entries, 8 + strays.length);
  assert.equal(skipped, strays.length);
});

test('duplicate entries for one player resolve the same way in any feed order', () => {
  const variants = [
    entry(4000001, 'Day-To-Day', '2026-12-24T16:00Z', '2027-01-05'),
    entry(4000001, 'Out', '2026-12-24T16:00Z'),
    entry(4000001, 'Out', '2026-12-24T16:00:00Z', '2027-01-02'),
    entry(4000001, 'Out', '2026-12-24T16:00Z', '2027-01-02'),
    entry(4000001, 'Out', '2026-12-23T09:00Z', '2027-02-01'),
    entry(4000001, 'Probable', 'not a date', '2027-03-01')
  ];
  for (let shift = 0; shift < variants.length; shift++) {
    const order = [...variants.slice(shift), ...variants.slice(0, shift)];
    for (const injuries of [order, [...order].reverse()]) {
      const { rows } = parseInjuries({ injuries: [{ id: '1', injuries: structuredClone(injuries) }] });
      assert.deepEqual(rows, [[4000001, 0, '2026-12-24T16:00Z', '2027-01-02']]);
    }
  }
});

test('adds one line when the report changes and nothing when it repeats', async t => {
  const { dir, output } = await tempLog(t);
  const first = await refreshStatus({ output, fetchImpl: serve(feed()), now: at('2026-12-24T17:23:45.678Z') });
  assert.deepEqual(first, { ts: '2026-12-24T17:23:45Z', appended: true, rows: expected, entries: 8, skipped: 0 });
  const saved = await readFile(output, 'utf8');
  assert.equal(saved, `{"ts":"2026-12-24T17:23:45Z","rows":${JSON.stringify(expected)}}\n`);
  assert.doesNotMatch(saved, freeText);

  // A later build sees the same report in another order and adds nothing.
  const shuffled = feed();
  shuffled.injuries.reverse();
  for (const team of shuffled.injuries) team.injuries.reverse();
  const same = await refreshStatus({ output, fetchImpl: serve(shuffled), now: at('2026-12-24T22:23:00Z') });
  assert.equal(same.appended, false);
  assert.equal(await readFile(output, 'utf8'), saved);

  // One changed status adds exactly one line and keeps the first one byte for byte.
  const changed = feed();
  changed.injuries[0].injuries[2].status = 'Out';
  const next = await refreshStatus({ output, fetchImpl: serve(changed), now: at('2026-12-25T12:23:00Z') });
  assert.equal(next.appended, true);
  const lines = (await readFile(output, 'utf8')).split('\n');
  assert.equal(lines.length, 3);
  assert.equal(`${lines[0]}\n`, saved);
  assert.deepEqual(JSON.parse(lines[1]), {
    ts: '2026-12-25T12:23:00Z', rows: expected.map(row => row[0] === 3136195 ? [3136195, 0, row[2], row[3]] : row)
  });
  assert.equal(lines[2], '');
  assert.equal(parseStatusLog(lines.join('\n')).length, 2);
  assert.deepEqual(await readdir(dir), ['status-log.ndjson']);
});

test('a log saved without a final newline still gets one line per snapshot', async t => {
  const { output } = await tempLog(t);
  const old = JSON.stringify({ ts: '2026-12-23T12:23:00Z', rows: [[1966, 3, '2026-12-22T20:00Z', null]] });
  await writeFile(output, old);
  assert.equal((await refreshStatus({ output, fetchImpl: serve(feed()), now: at('2026-12-24T12:23:00Z') })).appended, true);
  assert.equal(await readFile(output, 'utf8'),
    `${old}\n{"ts":"2026-12-24T12:23:00Z","rows":${JSON.stringify(expected)}}\n`);
});

test('the saved log must hold only snapshots this module could write', () => {
  const good = { ts: '2026-12-24T17:23:45Z', rows: expected };
  assert.deepEqual(parseStatusLog(''), []);
  assert.deepEqual(parseStatusLog(`\n${JSON.stringify(good)}\n\n`), [good]);
  assert.deepEqual(parseStatusLog(JSON.stringify({ ts: good.ts, rows: [] })), [{ ts: good.ts, rows: [] }]);
  for (const change of [
    s => { s.ts = '2026-12-24T17:23:45.678Z'; },
    s => { s.ts = '2026-12-24T17:23Z'; },
    s => { s.ts = '2026-02-30T17:23:45Z'; },
    s => { s.ts = ['2026-12-24T17:23:45Z']; },
    s => { s.extra = 1; },
    s => { const { ts } = s; delete s.ts; s.ts = ts; },
    s => { delete s.rows; },
    s => { s.rows = {}; },
    s => { s.rows.reverse(); },
    s => { s.rows[1][0] = s.rows[0][0]; },
    s => { s.rows[0][0] = '1966'; },
    s => { s.rows[0][0] = 1966.5; },
    s => { s.rows[0][0] = 0; },
    s => { s.rows[0][1] = 5; },
    s => { s.rows[0][1] = '0'; },
    s => { s.rows[0][2] = '2026-12-23 01:15'; },
    s => { s.rows[0][2] = '2026-12-23T24:00Z'; },
    s => { s.rows[0][3] = '2027-02-29'; },
    s => { s.rows[0].push('Name 1966'); },
    s => { s.rows[0].pop(); }
  ]) {
    const bad = structuredClone(good);
    change(bad);
    assert.throws(() => parseStatusLog(`${JSON.stringify(good)}\n${JSON.stringify(bad)}\n`), /line 2/);
  }
  assert.throws(() => parseStatusLog('{"ts":\n'), /line 1 is not JSON/);
  assert.throws(() => parseStatusLog('[]\n'), /line 1/);
});

test('a malformed or unavailable report only warns and leaves the log untouched', async t => {
  const { dir, output } = await tempLog(t);
  await refreshStatus({ output, fetchImpl: serve(feed()), now: at('2026-12-24T17:23:45Z') });
  const before = await readFile(output, 'utf8');
  const text = (body, type) => new Response(body, { headers: { 'Content-Type': type } });
  const each = change => {
    const body = feed();
    for (const team of body.injuries) for (const item of team.injuries) change(item);
    return Response.json(body);
  };
  const exitCode = process.exitCode;
  for (const [respond, reason] of [
    [() => { throw new TypeError('fetch failed'); }, /fetch failed/],
    [() => new Response('busy', { status: 503 }), /HTTP 503/],
    [() => text('<html>maintenance</html>', 'text/html'), /Expected ESPN JSON/],
    [() => text('{"injuries":[', 'application/json;charset=UTF-8'), /not valid JSON/],
    [() => Response.json([]), /Unexpected ESPN injury feed/],
    [() => Response.json({ status: 'success' }), /Unexpected ESPN injury feed/],
    [() => Response.json({ injuries: [] }), /Unexpected ESPN injury feed/],
    [() => Response.json({ injuries: [{ id: '1', displayName: 'Atlanta Hawks' }] }), /Unexpected team/],
    [() => Response.json({ injuries: [{ id: '1', injuries: ['Out'] }] }), /Unexpected entry/],
    [() => each(item => { delete item.athlete.links; }), /No ESPN player ids/],
    [() => each(item => { item.status = { abbreviation: 'O' }; }), /No recognized statuses/]
  ]) {
    const { lines, log } = collect();
    await main([], { output, fetchImpl: async () => respond(), now: at('2026-12-25T12:00:00Z') }, log);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^::warning::Injury report not logged\. /);
    assert.match(lines[0], reason);
    assert.equal(await readFile(output, 'utf8'), before);
  }
  assert.equal(process.exitCode, exitCode);
  assert.deepEqual(await readdir(dir), ['status-log.ndjson']);
});

test('a damaged log is left alone and the report is not downloaded', async t => {
  const { output } = await tempLog(t);
  const damaged = '{"ts":"2026-12-24T17:23:45Z","rows":[[1966,0,null,null]]}\n<<<<<<< HEAD\n';
  await writeFile(output, damaged);
  const { lines, log } = collect();
  await main([], { output, fetchImpl: () => assert.fail('Downloaded with a damaged log') }, log);
  assert.deepEqual(lines, ['::warning::Injury report not logged. Status log line 2 is not JSON']);
  assert.equal(await readFile(output, 'utf8'), damaged);
});

test('the command reports results on one line each and never fails the job', async t => {
  const { output } = await tempLog(t);
  const report = feed();
  const stray = entry(4000001, 'Out', '2026-12-24T16:00Z');
  delete stray.athlete.links;
  report.injuries[0].injuries.push(stray);
  const { lines, log } = collect();
  await main([], { output, fetchImpl: serve(report), now: at('2026-12-24T17:23:45Z') }, log);
  await main([], { output, fetchImpl: serve(report), now: at('2026-12-24T22:23:45Z') }, log);
  // Message text cannot end the annotation or start another workflow command.
  await main([], { output, fetchImpl: async () => { throw new Error('down 100%\r\n::error::injected'); } }, log);
  assert.deepEqual(lines, [
    '::warning::ESPN injury report entries skipped without a player id: 1.',
    'ESPN injury report checked for 7 players. Added a snapshot to the status log.',
    '::warning::ESPN injury report entries skipped without a player id: 1.',
    'ESPN injury report checked for 7 players. No change since the last snapshot.',
    '::warning::Injury report not logged. down 100%25%0D%0A::error::injected'
  ]);
  // The real entry point, offline: an unexpected argument stops before any
  // download or file access and still exits with 0.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('refresh-status.mjs', import.meta.url)), '--check'],
    { encoding: 'utf8', env, timeout: 30000 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, '::warning::Injury report not logged. Usage: node refresh-status.mjs\n');
});

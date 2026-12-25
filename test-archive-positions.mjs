import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { archivePositions, main } from './archive-positions.mjs';
import { positionSource } from './refresh-positions.mjs';

const { teams } = JSON.parse(await readFile(new URL('snapshot.json', import.meta.url), 'utf8'));
// Noon in New York on December 24.
const now = () => new Date('2026-12-24T17:00:00Z');

// A complete table built from the static team list, independent of the live
// positions file that the workflow refreshes.
function table(asOf, pts = 20) {
  const line = { pm: 2.5, ast: 5, blk: 0.5, pts, reb: 5, stl: 1, tov: 2 };
  const data = Object.fromEntries(Object.keys(teams).map(code =>
    [code, Object.fromEntries(['PG', 'SG', 'SF', 'PF', 'C'].map(role => [role, { ...line }]))]));
  return { asOf, source: positionSource, data };
}

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'scoutboard-archive-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = join(dir, 'positions-current.json');
  const archive = join(dir, 'archive');
  return {
    source, archive,
    save: payload => writeFile(source, JSON.stringify(payload, null, 1) + '\n'),
    run: () => archivePositions({ source, dir: archive, now }),
    files: async () => (await readdir(archive)).sort()
  };
}

test('copies each dated table once and never replaces the archived copy', async t => {
  const { source, archive, save, run, files } = await setup(t);
  await save(table('2026-12-22'));
  const file = join(archive, 'positions-2026-12-22.json');
  assert.deepEqual(await run(), { asOf: '2026-12-22', file, copied: true });
  const original = await readFile(source);
  assert.deepEqual(await readFile(file), original);
  assert.deepEqual(await run(), { asOf: '2026-12-22', file, copied: false });
  // A corrected table under the same source date keeps the first copy.
  await save(table('2026-12-22', 21));
  assert.equal((await run()).copied, false);
  assert.deepEqual(await readFile(file), original);
  // The next source date gets its own file.
  await save(table('2026-12-23'));
  assert.equal((await run()).copied, true);
  assert.deepEqual(await files(), ['positions-2026-12-22.json', 'positions-2026-12-23.json']);
});

test('an existing file is never overwritten and concurrent runs publish one complete copy', async t => {
  const { source, archive, save, run, files } = await setup(t);
  await mkdir(archive);
  await writeFile(join(archive, 'positions-2026-12-22.json'), 'kept');
  await save(table('2026-12-22'));
  assert.equal((await run()).copied, false);
  assert.equal(await readFile(join(archive, 'positions-2026-12-22.json'), 'utf8'), 'kept');
  await save(table('2026-12-23'));
  const results = await Promise.all(Array.from({ length: 4 }, run));
  assert.equal(results.filter(result => result.copied).length, 1);
  assert.deepEqual(await files(), ['positions-2026-12-22.json', 'positions-2026-12-23.json']);
  assert.deepEqual(await readFile(join(archive, 'positions-2026-12-23.json')), await readFile(source));
});

test('rejects a missing or malformed date and unverified tables without writing anything', async t => {
  const { source, archive, save, run } = await setup(t);
  // The date becomes a file name, so its form is checked before the table.
  for (const asOf of ['2026-12-22T00:00Z', '../2026-12-22', '2026/12/22', '2026-12-2', ' 2026-12-22', '', 20261222, null]) {
    await save(table(asOf));
    await assert.rejects(run(), /no YYYY-MM-DD date/, String(asOf));
  }
  // Impossible, future and out-of-season dates fail the table check.
  for (const asOf of ['2026-11-31', '2026-13-01', '2026-12-25', '2026-10-19']) {
    await save(table(asOf));
    await assert.rejects(run(), /Invalid position date/, asOf);
  }
  for (const change of [
    p => { delete p.asOf; },
    p => { p.source = 'https://example.org'; },
    p => { delete p.data.ATL.C.blk; },
    p => { delete p.data.WAS; },
    p => { p.data.BOS.PG.pts = -1; }
  ]) {
    const payload = table('2026-12-22');
    change(payload);
    await save(payload);
    await assert.rejects(run());
  }
  await writeFile(source, '{"asOf":"2026-12-22"');
  await assert.rejects(run(), /not valid JSON/);
  await rm(source);
  await assert.rejects(run(), { code: 'ENOENT' });
  await assert.rejects(readdir(archive), { code: 'ENOENT' });
});

test('the command reports problems as warnings and never fails the job', async t => {
  const { source, archive, save } = await setup(t);
  const lines = [];
  const log = { log: line => lines.push(line) };
  await main([], { source, dir: archive, now }, log);
  await save(table('2026-12-22'));
  await main([], { source, dir: archive, now }, log);
  await main([], { source, dir: archive, now }, log);
  await save({ ...table('2026-12-22'), source: 'https://example.org' });
  await main([], { source, dir: archive, now }, log);
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^::warning::Position table not archived\. ENOENT/);
  assert.deepEqual(lines.slice(1, 3), [
    'Archived the position table updated 2026-12-22.',
    'The position table updated 2026-12-22 is already archived.'
  ]);
  // Multi-line assertion messages stay inside one annotation.
  assert.match(lines[3], /^::warning::Position table not archived\. [^\n]*%0A[^\n]*example\.org/);
  // The real entry point, offline: an unexpected argument stops before any
  // file access and still exits with 0.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('archive-positions.mjs', import.meta.url)), '--force'],
    { encoding: 'utf8', env, timeout: 30000 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, '::warning::Position table not archived. Usage: node archive-positions.mjs\n');
});

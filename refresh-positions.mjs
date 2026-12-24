import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { atomicWrite, easternTime } from './refresh-schedule.mjs';

export const positionSource = 'https://archivepicks.com/research/nba/defense-vs-position';
const file = fileURLToPath(new URL('positions-current.json', import.meta.url));
const roles = { PG:'Point guards', SG:'Shooting guards', SF:'Small forwards', PF:'Power forwards', C:'Centers' };
const fields = { pm:'3-Pointers Made', ast:'Assists', blk:'Blocks', pts:'Points', reb:'Rebounds', stl:'Steals', tov:'Turnovers' };
const exactKeys = (row, expected) => assert.deepEqual(Object.keys(row).sort(), [...expected].sort());

export function validatePositions(payload, teams, today) {
  const { asOf, source, data } = payload;
  assert.equal(source, positionSource);
  assert.ok(/^\d{4}-\d\d-\d\d$/.test(asOf) && asOf >= '2026-10-20' && asOf <= today &&
    asOf <= '2027-04-11' && new Date(asOf+'T12:00:00Z').toISOString().startsWith(asOf), 'Invalid position date');
  assert.equal(Object.keys(teams).length, 30);
  exactKeys(data, Object.keys(teams));
  for (const positions of Object.values(data)) {
    exactKeys(positions, Object.keys(roles));
    for (const line of Object.values(positions)) {
      exactKeys(line, Object.keys(fields));
      assert.ok(Object.values(line).every(v => Number.isFinite(v) && v >= 0) &&
        line.pts > 0 && line.reb > 0 && 3 * line.pm <= line.pts + .2, 'Invalid position totals');
    }
  }
  return { asOf, source, data };
}

// Require the visible season, labels and complete tables. The site displays
// rank (mean). Only the parenthesized averages belong in Scoutboard.
export function parsePositions(html, teams, today) {
  const meta = html.match(/Season 2026-2027 [^<]*Last updated (\d{4}-\d\d-\d\d)\s*<\/p>/);
  assert.ok(meta, 'Missing ArchivePicks season or update date');
  const codes = new Map(Object.entries(teams).map(([code,[name]]) => [name,code]));
  const data = Object.fromEntries(Object.keys(teams).map(t => [t, {}]));
  const tables = [...html.matchAll(/<h2 id="(pg|sg|sf|pf|c)">([^<]+)<\/h2>([\s\S]*?)<\/table>/g)];
  assert.equal(tables.length, 5, 'Expected one table per position');
  for (const [,id,label,table] of tables) {
    const role = id.toUpperCase();
    assert.equal(label, roles[role]);
    const cols = [...table.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(m=>m[1]);
    assert.deepEqual(cols, ['Team',...Object.values(fields)], 'Unexpected ArchivePicks columns');
    const rows = [...table.matchAll(/<tr>\s*<th scope="row">([^<]+)<\/th>([\s\S]*?)<\/tr>/g)];
    assert.equal(rows.length, 30, 'Incomplete '+role+' position table');
    for (const [,name,raw] of rows) {
      const team = codes.get(name);
      assert.ok(team && !data[team][role], 'Unknown or duplicate team in '+role);
      const cells = [...raw.matchAll(/<td>([\s\S]*?)<\/td>/g)];
      assert.equal(cells.length, 7, 'Invalid position row');
      data[team][role] = Object.fromEntries(Object.keys(fields).map((key, i) => {
        const match = cells[i][1].trim().match(/^(?:[1-9]|[12]\d|30)\s*<small>\((\d+\.\d+)\)<\/small>$/);
        assert.ok(match, 'Missing or malformed '+team+' '+role+' '+key);
        return [key, Number(match[1])];
      }));
    }
  }
  return validatePositions({ asOf:meta[1], source:positionSource, data }, teams, today);
}

export async function refreshPositions({ output=file, fetchImpl=fetch, now=()=>new Date() }={}) {
  const { teams } = JSON.parse(await readFile(new URL('snapshot.json', import.meta.url), 'utf8'));
  const today = easternTime(now()).date;
  const response = await fetchImpl(positionSource, { redirect:'error', signal:AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, 'Position feed unavailable (HTTP '+response.status+')');
  const next = parsePositions(await response.text(), teams, today);
  try {
    const old = validatePositions(JSON.parse(await readFile(output,'utf8')), teams, today);
    assert.ok(next.asOf >= old.asOf, 'Position source is older than the last verified table');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await atomicWrite(output, JSON.stringify(next, null, 1)+'\n');
  return next;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const { asOf } = await refreshPositions();
    console.log('ArchivePicks verified for all five positions and 30 teams. Source updated '+asOf+'.');
  } catch (error) {
    console.error('Position refresh failed. '+error.message);
    process.exitCode = 1;
  }
}

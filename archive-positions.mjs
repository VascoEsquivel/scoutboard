// Keep each verified position table under its source date. Each refresh
// replaces positions-current.json, so later analysis needs these dated copies.
import { randomUUID } from 'node:crypto';
import { access, link, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validatePositions } from './refresh-positions.mjs';
import { easternTime } from './refresh-schedule.mjs';

export const positionsFile = fileURLToPath(new URL('positions-current.json', import.meta.url));
export const archiveDir = fileURLToPath(new URL('archive', import.meta.url));

function check(ok, message) {
  if (!ok) throw new Error(message);
}

// GitHub turns these lines into annotations. Escape them so that no message
// text can end the annotation and start another workflow command.
const warning = message => '::warning::' +
  String(message).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function archivePositions({ source = positionsFile, dir = archiveDir, now = () => new Date() } = {}) {
  const bytes = await readFile(source);
  let payload;
  try {
    payload = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('The position table is not valid JSON');
  }
  // The date becomes part of a file name. Check its form before anything else.
  const asOf = payload?.asOf;
  check(typeof asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asOf), 'The position table has no YYYY-MM-DD date');
  const { teams } = JSON.parse(await readFile(new URL('snapshot.json', import.meta.url), 'utf8'));
  validatePositions(payload, teams, easternTime(now()).date);
  const file = join(dir, `positions-${asOf}.json`);
  if (await exists(file)) return { asOf, file, copied: false };
  await mkdir(dir, { recursive: true });
  const pending = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(pending, bytes, { flag: 'wx' });
    // A hard link publishes the complete copy at once and, unlike rename,
    // refuses to replace a file that appeared in the meantime.
    await link(pending, file);
    return { asOf, file, copied: true };
  } catch (error) {
    if (error.code === 'EEXIST') return { asOf, file, copied: false };
    throw error;
  } finally {
    await rm(pending, { force: true });
  }
}

// The build never depends on the archive. Report every problem as a warning
// and leave the exit code at 0.
export async function main(args = process.argv.slice(2), options = {}, log = console) {
  try {
    check(args.length === 0, 'Usage: node archive-positions.mjs');
    const { asOf, copied } = await archivePositions(options);
    log.log(copied ? `Archived the position table updated ${asOf}.`
      : `The position table updated ${asOf} is already archived.`);
  } catch (error) {
    log.log(warning(`Position table not archived. ${error?.message ?? error}`));
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();

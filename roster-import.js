// Pure, local parser. Callers decide whether to save the valid rows.
function parseRosterInput(text, teams) {
  const result = {players: [], errors: []};
  const problem = (line, message) => result.errors.push({line, message});
  const layout = 'Use one player per line in the order Name, Team, Position.';
  if (typeof text !== 'string') {
    problem(1, layout);
    return result;
  }
  if (text.length > 32000) {
    problem(1, 'Paste a smaller selection of up to 100 players.');
    return result;
  }
  const clean = s => s.normalize('NFC').trim().replace(/\s+/gu, ' ');
  const key = s => clean(s).replace(/[.\s-]+/g, '').toUpperCase();
  const aliases = {
    BKN: ['BRK', 'BKL'], CHA: ['CHO'], CLE: ['Cavs'], DAL: ['Mavs'],
    GSW: ['GS'], LAC: ['Los Angeles Clippers', 'Los Angeles'],
    LAL: ['LA Lakers', 'LA'], MIN: ['Wolves', 'T-Wolves'], NOP: ['NO', 'NOLA'],
    NYK: ['NY'], PHI: ['Sixers', 'Philadelphia Sixers'], PHX: ['PHO'],
    POR: ['Blazers'], SAS: ['SA'], WAS: ['WSH']
  };
  const teamsByKey = new Map();
  for (const [code, [full, nick]] of Object.entries(teams)) {
    const city = full.slice(0, full.length - nick.length).trim();
    const shorthand = [code, ...(aliases[code] || []).filter(x => x.length <= 3)];
    for (const token of [code, city, nick, full, ...(aliases[code] || []), ...shorthand.map(s => s + ' ' + nick)]) {
      const id = key(token);
      if (id) teamsByKey.set(id, teamsByKey.has(id) && teamsByKey.get(id) !== code ? null : code);
    }
  }
  const specific = new Map([
    ['POINTGUARD', 'PG'], ['SHOOTINGGUARD', 'SG'], ['SMALLFORWARD', 'SF'],
    ['POWERFORWARD', 'PF'], ['CENTER', 'C'], ['CENTRE', 'C'],
    ...['PG', 'SG', 'SF', 'PF', 'C'].map(p => [p, p])
  ]);
  const generic = new Set(['G', 'F', 'GUARD', 'FORWARD', 'UTIL', 'UT', 'FLEX']);
  function positions(value) {
    const parts = value.split(/[/,\-]+/).map(key);
    if (parts.some(p => !specific.has(p) && !generic.has(p))) return [];
    return [...new Set(parts.map(p => specific.get(p)).filter(Boolean))];
  }

  // Match the longest known team at the right edge, keeping multiword names intact.
  function fromSpaces(row) {
    const words = clean(row).replace(/\s*([/-])\s*/g, '$1').split(' ');
    const last = words.slice(-2).join(' ');
    const pos = specific.has(key(last)) ? words.splice(-2).join(' ') : words.pop();
    for (let n = Math.min(4, words.length - 1); n > 0; --n) {
      const label = words.slice(-n).join(' ');
      if (teamsByKey.has(key(label))) return [words.slice(0, -n).join(' '), label, pos];
    }
    return words.length > 1 ? [words.slice(0, -1).join(' '), words.at(-1), pos] : [];
  }
  // Spreadsheet CSV may contain a comma in a quoted name or position list.
  function splitRow(row, sep) {
    const fields = [];
    let part = '', quoted = false, closed = false;
    for (let i = 0; i < row.length; ++i) {
      const c = row[i];
      if (quoted) {
        if (c !== '"') part += c;
        else if (row[i + 1] === '"') { part += c; ++i; }
        else { quoted = false; closed = true; }
      } else if (c === sep) {
        fields.push(clean(part));
        part = '';
        closed = false;
      } else if (c === '"' && !part.trim() && !closed) quoted = true;
      else if (c === '"' || (closed && c.trim())) return null;
      else part += c;
    }
    return quoted ? null : [...fields, clean(part)];
  }
  const headers = [['NAME', 'PLAYER', 'PLAYERNAME', 'FULLNAME'], ['TEAM', 'NBATEAM', 'TM'], ['POSITION', 'POSITIONS', 'POS', 'ELIGIBILITY']];
  const seen = new Set();
  let columns = null, width = 0, rows = 0;
  const lines = text.split(/\r\n?|\n/);
  for (let index = 0; index < lines.length; ++index) {
    const raw = lines[index], line = index + 1;
    if (!raw.trim()) continue;
    if (raw.length > 512) { problem(line, 'Shorten this row to the name, team and position.'); continue; }
    const sep = ['\t', '|', ','].find(delimiter => raw.includes(delimiter));
    let cells = sep ? splitRow(raw, sep) : fromSpaces(raw);
    if (!cells) { problem(line, 'Check the quotation marks around each field.'); continue; }
    const header = headers.map(names => cells.findIndex(v => names.includes(key(v))));
    if (header.every(i => i !== -1)) { columns = header; width = cells.length; continue; }
    if (++rows > 100) { problem(line, 'Import up to 100 players at a time. Remaining rows were skipped.'); break; }
    // The last field sometimes contains an unquoted eligibility list in CSV.
    const posIndex = columns ? columns[2] : 2;
    if (sep === ',' && posIndex === (width || 3) - 1 && cells.length > posIndex + 1) {
      cells = [...cells.slice(0, posIndex), cells.slice(posIndex).join(',')];
    }
    if (sep && columns) cells = columns.map(i => cells[i]);
    if (cells.length !== 3 || cells.some(v => !v)) { problem(line, layout); continue; }
    const [name, teamText, posText] = cells;
    if (name.length > 64 || !/^\p{L}[\p{L}\p{M}\d .,'’ʻʼ\-‐‑]*$/u.test(name)) {
      problem(line, 'Use a name of up to 64 characters starting with a letter.');
      continue;
    }
    const team = teamsByKey.get(key(teamText)), roles = positions(posText);
    if (team === null) { problem(line, 'Specify LAL for the Lakers or LAC for the Clippers.'); continue; }
    if (!team) { problem(line, 'Use a current NBA team code or team name.'); continue; }
    if (!roles.length) { problem(line, 'Specify PG, SG, SF, PF or C. A generic G or F is ambiguous.'); continue; }
    const id = name.replace(/[’ʻʼ]/g, "'").toLowerCase() + '/' + team;
    if (seen.has(id)) { problem(line, 'Duplicate name and team. The first entry was kept.'); continue; }
    seen.add(id);
    result.players.push({name, team, pos: roles[0], ...(roles.length > 1 ? {positions: roles} : {})});
  }
  if (!result.players.length && !result.errors.length) problem(1, layout);
  return result;
}

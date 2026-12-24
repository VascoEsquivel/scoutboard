import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const {teams} = JSON.parse(read('./snapshot.json'));
const parse = vm.runInNewContext(read('./roster-import.js') + '\nparseRosterInput');
const paste = text => JSON.parse(JSON.stringify(parse(text, teams)));

test('canonical codes, team names and nicknames map to all 30 teams', () => {
  for (const [code, [full, nick]] of Object.entries(teams)) {
    for (const team of [code, full, nick]) {
      const roster = paste('Player Example ' + team.toLowerCase() + ' pF');
      assert.deepEqual(roster, {players:[{name:'Player Example', team:code, pos:'PF'}], errors:[]});
    }
  }
});

test('paste handles quotes, headers, line endings, aliases and multi-position eligibility', () => {
  const result = paste('\uFEFFPlayer name, NBA Team, Position\r\n"Example, Á.", N.O., "G, SG, SF"\r\n' +
    'B. Demo Jr.\tLos Angeles Clippers\tPF/C\n\nTest O’Sample | Sixers | SG/SF\r' +
    'Mock Name Golden State Point Guard\nSample Name LA Lakers C\nAlias Name UTAH SG');
  assert.deepEqual(result, {
    players: [
      {name:'Example, Á.', team:'NOP', pos:'SG', positions:['SG','SF']},
      {name:'B. Demo Jr.', team:'LAC', pos:'PF', positions:['PF','C']},
      {name:'Test O’Sample', team:'PHI', pos:'SG', positions:['SG','SF']},
      {name:'Mock Name', team:'GSW', pos:'PG'},
      {name:'Sample Name', team:'LAL', pos:'C'},
      {name:'Alias Name', team:'UTA', pos:'SG'}
    ],
    errors: []
  });
});

test('unambiguous spreadsheet headers allow alternate column orders', () => {
  const {players, errors} = paste('Pos\tPlayer\tTM\tUnused\nC/PF\tMock Center\tPHO\t42');
  assert.deepEqual(players, [{name: 'Mock Center', team: 'PHX', pos: 'C', positions:['C','PF']}]);
  assert.deepEqual(errors, []);
});

test('unquoted trailing eligibility lists and short franchise names', () => {
  const {players, errors} = paste('Player, Team, Position\nDemo One, OKC Thunder, G, PG, SG\nDemo Two, GS Warriors, C, PF\nDemo Three, NY Knicks, G, F');
  assert.deepEqual(players, [{name:'Demo One',team:'OKC',pos:'PG',positions:['PG','SG']},
    {name:'Demo Two',team:'GSW',pos:'C',positions:['C','PF']}]);
  assert.deepEqual(errors.map(e => e.line), [4]);
});

test('bad rows do not overwrite good rows or conceal line numbers', () => {
  const r = paste('\nTest One,GS,PG\n\ntest  ONE, GSW,SG\nTest Two,LA,PF\nTest Three Los Angeles C\n' +
    'Test Four,XYZ,C\nTest Five,Heat,G/F\nTest Six,NY,SG,BAD\n"broken,BRK,SF\n' +
    '<img src=x>,BOS,SF\n,NY,PG\nTest Seven\tNY\tPG / SG');
  assert.deepEqual(r.players,[{name:'Test One', team:'GSW', pos:'PG'},
    {name:'Test Seven', team:'NYK', pos:'PG', positions:['PG','SG']}]);
  assert.deepEqual(r.errors.map(e => e.line),[4,5,6,7,8,9,10,11,12]);
  assert.match(r.errors[0].message, /Duplicate/);
  assert.match(r.errors[1].message, /LAL/);
  assert.match(r.errors[2].message, /LAC/);
  assert.ok(!JSON.stringify(r).includes('<img'));
});

test('role lists retain each distinct specific position without assigning a fantasy slot', () => {
  const result = paste('Wing, TOR, UTIL / SF-SG / SF / PG / F\nBig, DEN, C / Centre\nSlot, TOR, FLEX/G');
  assert.deepEqual(result.players, [
    {name:'Wing', team:'TOR', pos:'SF', positions:['SF','SG','PG']},
    {name:'Big', team:'DEN', pos:'C'}
  ]);
  assert.deepEqual(result.errors.map(e=>e.line), [3]);
});

test('limits and missing values fail safely without a browser', () => {
  for (const raw of [null, undefined, '  ', 'Player,Team,Pos', 'a'.repeat(65)+',UTA,PG', '"'.repeat(513), 'a'.repeat(32001)]) {
    const {players, errors} = paste(raw);
    assert.equal(players.length, 0);
    assert.equal(errors.length, 1);
  }
  const tooMany = paste(Array.from({length:102},(_,i) => 'Sample ' + i + ',NY,PG').join('\n'));
  assert.equal(tooMany.players.length, 100);
  assert.equal(tooMany.errors[0].line, 101);
});

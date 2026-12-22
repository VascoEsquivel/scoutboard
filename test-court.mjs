import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const source = ['engine.js', 'fantasy-engine.js', 'court.js'].map(read).join('\n');
const make = vm.runInNewContext(`${source}
  (host, data, options) => createCourtBoard(host, data, createScoutEngine(data), options)`);
// Fixed fixture. Calendar refreshes must not move these December examples.
const D = {...JSON.parse(read('snapshot.json')), dv: JSON.parse(read('position.json')).data};
const points = {name: 'Sleeper', weights: {pts: .5, ast: 1, reb: 1, pm: .5, stl: 2, blk: 2, tov: -1}};
const categories = {name: 'Categories', weights: null};
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

function mount(data = D) {
  const listeners = {}, calls = [];
  let focused, format;
  const host = {
    innerHTML: '',
    addEventListener(event, fn) {
      assert.ok(!listeners[event], 'one delegated handler per event');
      listeners[event] = fn;
    },
    querySelector(selector) {
      const control = selector.slice(1, -1);
      if (this.innerHTML.includes(control)) return {focus() { focused = control }};
    }
  };
  const board = make(host, data, {
    onDate(iso) { calls.push(iso); board.render(iso, format) },
    logos: {CHA: 'data:image/svg+xml;base64,PHN2Zy8+'}
  });
  assert.equal(host.innerHTML, '', 'lazy until first render');
  const button = id => {
    const found = [...host.innerHTML.matchAll(/<button [^>]+>/g)].find(([s]) => s.includes(`data-court="${id}"`));
    assert.ok(found, `missing ${id}`);
    return found[0];
  };
  return {
    calls, button,
    render(date, scoring = points) {format = scoring; board.render(date, scoring)},
    get html() { return host.innerHTML },
    get text() { return text(host.innerHTML) },
    choose(value) {
      listeners.change({target: {dataset: {court: 'team'}, value}});
      assert.equal(focused, 'data-court="team"');
    },
    click(id) {
      const disabled = button(id).includes(' disabled');
      focused = undefined;
      listeners.click({target: {closest: () => ({disabled, dataset: {court: id}})}});
      if (!disabled) assert.equal(focused, `data-court="${id}"`);
    }
  };
}

test('every team faces the other defense and switching sides reverses the comparison', () => {
  const ui = mount(), date = '2026-12-23';
  ui.render(date, categories);
  assert.equal(ui.html.match(/<option /g).length, 30);
  assert.equal(ui.html.match(/data-court="role-/g).length, 5);
  assert.equal(ui.html.match(/data-court="metric-/g).length, 7);
  assert.match(ui.html, /data:image\/svg\+xml;base64,/);
  ui.click('role-PG');
  for (const [away, home] of D.games[date]) {
    ui.choose(away);
    for (const [team, opp, site] of [[away, home, '@'], [home, away, 'vs']]) {
      if (site === 'vs') ui.click('flip');
      assert.ok(ui.text.includes(`${team} point guards ${site} ${opp}`));
      const v = D.dv[opp].PG.ast;
      const values = Object.values(D.dv).map(team => team.PG.ast);
      const avg = values.reduce((sum, x) => sum + x, 0) / 30;
      const rank = values.filter(x => x > v).length + 1;
      assert.ok(ui.text.includes(`${v.toFixed(1)} AST vs ${opp} ${avg.toFixed(2)} NBA average #${rank} `));
      assert.match(ui.button('role-PG'), /aria-pressed="true"/);
      assert.match(ui.button('date-' + date), /aria-pressed="true"/);
    }
  }
  assert.deepEqual(ui.calls, []);
});

test('TOR changes leaders across positions and stats, preserving the chosen date', () => {
  const ui = mount();
  ui.render('2026-12-22');
  ui.choose('TOR');
  ui.click('role-SF');
  assert.match(ui.text, /Most FP allowed · Tue @ WAS Small forwards average 3.55 more FP against WAS than against ORL/);
  assert.match(ui.text, /More rebounds add 2.90 FP/);
  assert.match(ui.text, /7 of 7 days covered · 3 games/);
  ui.click('date-2026-12-23');
  assert.deepEqual(ui.calls, ['2026-12-23']);
  assert.match(ui.text, /12.85 more FP against WAS than against MEM/);
  ui.click('role-SG');
  assert.match(ui.text, /Most FP allowed · Sat @ ORL/);
  ui.click('metric-ast');
  assert.match(ui.text, /Most AST allowed · Tue @ WAS/);
  assert.match(ui.button('date-2026-12-23'), /aria-pressed="true"/);
  for (const k of ['pts', 'reb', 'pm', 'stl', 'blk', 'ast']) {
    ui.click('metric-' + k);
    assert.match(ui.button('metric-' + k), /aria-pressed="true"/);
    assert.ok(ui.text.includes(`${D.dv.MEM.SG[k].toFixed(1)} ${k === 'pm' ? '3PM' : k.toUpperCase()} vs MEM`));
  }
  ui.click('date-2026-12-22');
  assert.match(ui.text, /Their FP total is 2.8% below average/);
});

test('partial weeks label unknown vs confirmed off-days, and an adjacent fixture stays explicit', () => {
  const ui = mount();
  ui.render('2026-12-19');
  assert.match(ui.text, /Partial week · 2 of 7 days covered · 1 game/);
  assert.equal(ui.html.match(/class="ct-unknown"/g).length, 5);
  assert.equal(ui.html.match(/class="ct-off"/g).length, 1);
  ui.choose('TOR');
  assert.match(ui.text, /TOR is off Dec 19. Showing Sun, Dec 20/);
  ui.click('flip');
  assert.match(ui.text, /HOU [\w ]+ @ TOR/);
  assert.deepEqual(ui.calls, ['2026-12-20']);
  ui.choose('NYK');
  assert.match(ui.text, /No NYK games on the covered days/);
  ui.click('date-2026-12-21');
  assert.match(ui.text, /NYK [\w ]+ @ CLE/);
  ui.render('2026-12-27');
  ui.choose('BOS');
  assert.match(ui.text, /BOS is off Dec 27. Showing Fri, Dec 25/);
  assert.match(ui.text, /Thu 24 Off/);
});

test('a signed turnover adjustment changes FP and the gap explanation, while categories disable FP', () => {
  const data = structuredClone(D);
  data.games = {
    '2026-12-28': [['BOS', 'NYK', '19:00']],
    '2027-01-01': [['ATL', 'BOS', '13:30']],
    '2027-01-03': [],
    '2027-01-04': [['BOS', 'WAS', '17:00']]
  };
  for (const row of Object.values(data.dv)) Object.assign(row.PG, {ast: 8, tov: 3});
  data.dv.ATL.PG.tov = 1;
  const ui = mount(data);
  const weights = {...points.weights, pts: 0, reb: 0, pm: 0, stl: 0, blk: 0, tov: -2};
  ui.render('2027-01-01', {name: '<b>Custom</b>', weights});
  ui.choose('BOS');
  ui.click('role-PG');
  assert.match(ui.text, /Fri, Jan 1 · 1:30 PM ET/);
  assert.match(ui.text, /Dec 28 – Jan 3 ET Partial week · 3 of 7 days covered · 2 games/);
  assert.match(ui.text, /6.00 FP vs ATL/);
  assert.match(ui.text, /4.00 more FP against ATL than against NYK.*Fewer turnovers add 4.00 FP/);
  assert.match(ui.html, /&lt;b&gt;Custom&lt;\/b&gt;/);
  ui.render('2027-01-01', categories);
  assert.match(ui.button('metric-fp'), /disabled/);
  ui.click('metric-fp');
  assert.match(ui.button('metric-ast'), /aria-pressed="true"/);
  assert.match(ui.text, /Tied for most AST allowed Mon @ NYK · Fri vs ATL at 8.0 AST per game/);
  ui.render('2027-01-01', {...points, weights: {...weights, tov: 0}});
  assert.match(ui.text, /Tied for most FP allowed/);
  assert.match(ui.text, /8.00 FP vs ATL/);
});

test('missing league data never becomes a zero or a projected player score', () => {
  const data = structuredClone(D);
  delete data.dv.BOS.PF.pts;
  const ui = mount(data);
  ui.render('2026-12-23');
  ui.choose('TOR');
  ui.click('role-PF');
  assert.match(ui.text, /A rating needs all 30 defenses/);
  assert.match(ui.button('role-PF'), /unrated/);
  assert.match(ui.text, /No FP ratings for the games shown/);
  ui.click('metric-pts');
  assert.match(ui.text, /No PTS ratings for the games shown/);
  ui.click('metric-ast');
  assert.match(ui.text, /Most AST allowed|Tied for most AST/);
  assert.doesNotMatch(ui.html, /NaN|Infinity|undefined/);
});

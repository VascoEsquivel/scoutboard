import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {pageModel, rawAllowance, tenGames} from './synthetic-league.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const source = ['model-runtime.js', 'engine.js', 'fantasy-engine.js', 'court.js'].map(read).join('\n');
const make = vm.runInNewContext(`${source}
  (host, data, options) => createCourtBoard(host, data, createScoutEngine(data, createMatchupModel(data)), options)`);
const runtime = vm.runInNewContext(read('model-runtime.js') + '\ncreateMatchupModel');
// Fixed fixture. Calendar refreshes must not move these December examples.
const {data: dv, through: positionDate} = JSON.parse(read('position.json')), groups = ['G', 'F', 'C'];
const D = {...JSON.parse(read('snapshot.json')), dv, positionDate};
const points = {name: 'Sleeper', weights: {pts: .5, ast: 1, reb: 1, pm: .5, stl: 2, blk: 2, tov: -1}};
const categories = {name: 'Categories', weights: null};
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const raw = (team, g, what) => rawAllowance(dv, team, g, what);

function mount(data = D, onScoring) {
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
    onScoring,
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
      if (!disabled && id!=='scoring') assert.equal(focused, `data-court="${id}"`);
    }
  };
}

test('every team faces the other defense and switching sides reverses the comparison', () => {
  const ui = mount(), date = '2026-12-23';
  ui.render(date, categories);
  assert.equal(ui.html.match(/<option /g).length, 30);
  assert.equal(ui.html.match(/data-court="role-/g).length, 3);
  assert.equal(ui.html.match(/data-court="metric-/g).length, 7);
  assert.match(ui.html, /data:image\/svg\+xml;base64,/);
  ui.click('role-G');
  for (const [away, home] of D.games[date]) {
    ui.choose(away);
    for (const [team, opp, site] of [[away, home, '@'], [home, away, 'vs']]) {
      if (site === 'vs') ui.click('flip');
      assert.ok(ui.text.includes(`${team} guards ${site} ${opp}`));
      const {v, avg, rank, tied} = raw(opp, 'G', 'ast');
      const suffix = (rank >= 11 && rank <= 13) ? 'th' : ['th','st','nd','rd'][rank%10] || 'th';
      const position = tied>1 ? `Tied ${rank}${suffix} Places ${rank}–${rank+tied-1} of 30` : `#${rank} ${opp} rank of 30`;
      assert.ok(ui.text.includes(`${v.toFixed(1)} AST vs ${opp} ${avg.toFixed(2)} NBA average ${position}`), `${opp} rank`);
      assert.match(ui.button('role-G'), /aria-pressed="true"/);
      assert.match(ui.button('role-F'), /aria-pressed="false"/);
      assert.match(ui.button('date-' + date), /aria-pressed="true"/);
    }
  }
  assert.deepEqual(ui.calls, []);
});

test('Court shows guards, forwards and centers, and says where their numbers come from', () => {
  const ui = mount(), names = {G: 'Guards', F: 'Forwards', C: 'Centers'};
  ui.render('2026-12-22');
  ui.choose('TOR');
  for (const g of groups) {
    const {lift} = raw('WAS', g, points.weights), said = (lift > 0 ? '+' : '−') + Math.abs(lift).toFixed(1) + '%';
    assert.ok(ui.button('role-' + g).includes(`aria-label="${names[g]} · FP · ${said} vs. position average"`), g);
    assert.ok(ui.html.includes(`<span>${names[g]}</span><b>${said}</b>`));
    ui.click('role-' + g);
    assert.ok(ui.text.includes(`TOR ${names[g].toLowerCase()} @ WAS`));
    ui.click('share-' + groups.find(x => x !== g));
    ui.click('share-' + g);
    assert.match(ui.button('role-' + g), /aria-pressed="true"/);
  }
  assert.match(ui.html, /<span>vs\. each position’s NBA average<\/span>/);
  assert.match(ui.text, /add up ESPN’s lines for all opposing guards, forwards or centers through Dec 18\./);
});

test('TOR changes leaders across positions and stats, preserving the chosen date', () => {
  const ui = mount();
  ui.render('2026-12-22');
  ui.choose('TOR');
  const more = (g, first, second) => (raw(first, g, points.weights).v - raw(second, g, points.weights).v).toFixed(2);
  ui.click('role-F');
  assert.match(ui.text, /TOR forwards @ WAS/);
  assert.ok(ui.text.includes(`Most FP allowed · Sat @ ORL Forwards average ${more('F', 'ORL', 'WAS')} more FP against ORL than against WAS (Tue)`));
  assert.match(ui.text, /More assists add 1\.39 FP\. All rated games are at or below average\./);
  assert.match(ui.text, /7 of 7 days covered · 3 games/);
  ui.click('date-2026-12-23');
  assert.deepEqual(ui.calls, ['2026-12-23']);
  assert.ok(ui.text.includes(`Close call Sat @ ORL and Wed @ MEM differ by ${more('F', 'ORL', 'MEM')} FP per game.`));
  ui.click('metric-reb');
  assert.match(ui.text, /Most REB allowed · Wed @ MEM/);
  ui.click('role-G');
  assert.match(ui.text, /Most REB allowed · Tue @ WAS/);
  assert.match(ui.button('date-2026-12-23'), /aria-pressed="true"/);
  for (const k of ['pts', 'reb', 'pm', 'stl', 'ast', 'blk']) {
    ui.click('metric-' + k);
    assert.match(ui.button('metric-' + k), /aria-pressed="true"/);
    assert.ok(ui.text.includes(`${raw('MEM', 'G', k).v.toFixed(1)} ${k === 'pm' ? '3PM' : k.toUpperCase()} vs MEM`));
  }
  ui.click('date-2026-12-22');
  assert.match(ui.text, /Opposite directions Sleeper BLK −33\.4% FP \+6\.2% View FP/);
  ui.click('compare');
  assert.match(ui.button('metric-fp'), /aria-pressed="true"/);
  assert.match(ui.text, /BLK −33\.4% FP \+6\.2% View BLK/);
  ui.click('compare');
  assert.match(ui.button('metric-blk'), /aria-pressed="true"/);
});

test('share chart uses the three group rows of one defense and holds its category on role changes', () => {
  const data = tenGames(D, (dv, data) => {
    // Guard assists are unusually low but overall FP is high. Forwards have the reverse
    // combination in another category, so an auto-select would switch stats.
    for (const row of Object.values(dv)) {
      for (const g of ['G','F','C']) Object.assign(row[g], {ast:50, pts:200, stl:20, reb:60, pm:10, blk:10, tov:20});
    }
    Object.assign(dv.WAS.G, {ast:20,pts:400});
    Object.assign(dv.WAS.F, {pts:40,blk:30});
    data.box.WAS.windows[0].ast = 999;
  });
  let jumped = 0;
  const ui = mount(data, () => jumped++);
  ui.render('2026-12-22');
  ui.choose('TOR');
  ui.click('role-G');
  assert.match(ui.text,/AST share vs WAS Guards 2\.0 of 12\.0 per game/);
  assert.match(ui.button('share-G'), /aria-pressed="true"[^>]*Show guards, 16\.7% of AST against WAS/);
  ui.click('share-F');
  assert.match(ui.text,/AST share vs WAS Forwards 5\.0 of 12\.0 per game/);
  assert.match(ui.button('share-F'), /aria-pressed="true"[^>]*41\.7% of AST/);
  assert.match(ui.button('role-F'), /aria-pressed="true"/);
  assert.match(ui.button('metric-fp'), /aria-pressed="true"/);
  ui.click('scoring');
  assert.equal(jumped,1);
});

test('a missing position or zero denominator suppresses shares while preserving other metrics', () => {
  for (const missing of [true,false]) {
    const data=structuredClone(D);
    if(missing) delete data.dv.WAS.F.ast;
    else for(const g of ['G','F','C']) data.dv.WAS[g].ast=0;
    const ui=mount(data);
    ui.render('2026-12-22', categories);
    ui.choose('TOR');
    ui.click('role-G');
    ui.click('metric-ast');
    assert.match(ui.text,/Share unavailable\. AST needs guards, forwards and centers and a positive total against WAS/);
    assert.doesNotMatch(ui.html,/data-court="share-|NaN|Infinity|undefined/);
    ui.click('metric-reb');
    assert.match(ui.text,/REB share vs WAS Guards/);
  }
});

test('small FP gaps do not claim a decisive winner or opposite directions', () => {
  const data=tenGames(D,dv=>{
    for(const row of Object.values(dv)) Object.assign(row.G,{ast:50,pts:250,reb:60,pm:20,stl:10,blk:10,tov:20});
    Object.assign(dv.WAS.G,{ast:51,pts:246});
    dv.MEM.G.pts=254;
  });
  const ui=mount(data);
  ui.render('2026-12-22');
  ui.choose('TOR');
  ui.click('role-G');
  assert.match(ui.text,/Close call.+0\.30 FP/);
  ui.click('metric-ast');
  assert.match(ui.text,/AST and FP about average/);
  assert.doesNotMatch(ui.text,/Opposite directions/);
});

test('about average never sits beside a gap large enough for a label', () => {
  // A tenth of a steal is 10% of what these guards get, and a tenth of an assist is 2%.
  const say = change => {
    const ui=mount(tenGames(D,dv=>{
      for(const row of Object.values(dv)) Object.assign(row.G,{ast:50,pts:250,reb:60,pm:20,stl:10,blk:10,tov:20});
      Object.assign(dv.WAS.G,change);
    }));
    ui.render('2026-12-22');
    ui.choose('TOR');
    ui.click('role-G');
    ui.click('metric-'+Object.keys(change)[0]);
    return ui.text.match(/(?:Category vs\. FP|Opposite directions).*? Per game/)[0];
  };
  assert.match(say({stl:11}),/STL \+9\.6%.* FP about average\./);
  assert.doesNotMatch(say({stl:11}),/STL (?:and FP )?about average/);
  assert.match(say({stl:9}),/STL −9\.7%.* FP about average\./);
  assert.match(say({ast:51}),/AST \+1\.9%.* AST and FP about average\./);
  // Clear gaps on both sides are opposite directions, however few steals they are.
  assert.match(say({stl:11,pts:200}),/^Opposite directions.*STL \+9\.6% FP −\d/);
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
  const data = tenGames(D);
  data.games = {
    '2026-12-28': [['BOS', 'NYK', '19:00']],
    '2027-01-01': [['ATL', 'BOS', '13:30']],
    '2027-01-03': [],
    '2027-01-04': [['BOS', 'WAS', '17:00']]
  };
  for (const row of Object.values(data.dv)) Object.assign(row.G, {ast: 80, tov: 30});
  data.dv.ATL.G.tov = 10;
  const ui = mount(data);
  const weights = {...points.weights, pts: 0, reb: 0, pm: 0, stl: 0, blk: 0, tov: -2};
  ui.render('2027-01-01', {name: '<b>Custom</b>', weights});
  ui.choose('BOS');
  ui.click('role-G');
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
  delete data.dv.BOS.F.pts;
  const ui = mount(data);
  ui.render('2026-12-23');
  ui.choose('TOR');
  ui.click('role-F');
  assert.match(ui.text, /A rating needs all 30 defenses/);
  assert.match(ui.button('role-F'), /unrated/);
  assert.match(ui.text, /No FP ratings for the games shown/);
  ui.click('metric-pts');
  assert.match(ui.text, /No PTS ratings for the games shown/);
  ui.click('metric-ast');
  assert.match(ui.text, /Most AST allowed|Tied for most AST/);
  assert.doesNotMatch(ui.html, /NaN|Infinity|undefined/);
});

test('without position numbers Court keeps the schedule and rates nothing', () => {
  const ui = mount({...D, dv: null, positionDate: null});
  ui.render('2026-12-22');
  ui.choose('TOR');
  for (const g of groups) {
    ui.click('role-' + g);
    assert.match(ui.button('role-' + g), /unrated/);
    assert.match(ui.text, /TOR \w+ @ WAS/);
  }
  assert.match(ui.text, /No FP ratings for the games shown/);
  assert.match(ui.text, /No position numbers in this edition\./);
  assert.match(ui.text, /7 of 7 days covered · 3 games/);
  ui.click('metric-ast');
  assert.match(ui.text, /Share unavailable\./);
  assert.doesNotMatch(ui.html, /data-court="share-|NaN|Infinity|undefined|null/);
});

test('with a model on, Court shows adjusted gaps beside raw allowances and labels the week’s pick', () => {
  const codes = Object.keys(D.teams), date = '2026-12-22';
  const names = {ast: 'Assists', pts: 'Points', reb: 'Rebounds', pm: 'Made threes', stl: 'Steals', blk: 'Blocks', tov: 'Turnovers'};
  const calls = new Set(), tiers = ['Target', 'Watch', 'Neutral', 'Tough'];
  let led = 0, costs = 0;
  for (const picks of [true, false]) {
    const data = {...D, model: pageModel(codes, {picks})}, model = runtime(data), ui = mount(data);
    const rate = (team, g, what) => model.rate(team, g, what, raw(team, g, what));
    ui.render(date);
    for (const team of ['TOR', 'BOS', 'SAC']) for (const g of groups) for (const key of ['fp', 'ast', 'blk']) {
      ui.choose(team);
      ui.click('role-' + g);
      if (/aria-pressed="false"/.test(ui.button('metric-' + key))) ui.click('metric-' + key);
      assert.doesNotMatch(ui.html, /NaN|Infinity|undefined|null/, [team, g, key].join(' '));
      const [, opp] = ui.text.match(new RegExp(team + ' [a-z ]+ (?:vs|@) ([A-Z]{3})')), what = key === 'fp' ? points.weights : key;
      const shown = rate(opp, g, what);
      // The headline number, every position on the floor and the seven table rows are adjusted gaps.
      assert.ok(ui.html.includes(`<strong>${shown.text}</strong>`), `${team} ${g} ${key}: ${shown.text}`);
      assert.ok(ui.text.includes(shown.likely));
      for (const p of groups) assert.ok(ui.button('role-' + p).includes(`${rate(opp, p, what).text} adjusted, ${rate(opp, p, what).likely}`));
      const rows = [...ui.html.matchAll(/<th scope="row">([^<]+)<\/th>([\s\S]*?)<\/tr>/g)].map(([, name, cells]) => [name, text(cells)]);
      assert.deepEqual(rows.map(([name]) => name), Object.values(names));
      Object.keys(names).forEach((k, i) => assert.ok(rows[i][1].includes(model.rate(opp, g, k).text), k + ': ' + rows[i][1]));
      assert.match(ui.text, /Raw (FP|AST|BLK) vs [A-Z]{3}/);
      // One sentence names the stat that moves the fantasy rating most its own way, and the largest one against it.
      const parts = (...teams) => model.parts(g, points.weights, ...teams).sort((x, y) => Math.abs(y.points) - Math.abs(x.points));
      const say = ({k, points}) => `${names[k]} ${points > 0 ? 'add' : 'cost'} ${model.signed(Math.abs(points)).slice(1)}%`;
      const own = parts(opp), {lift} = model.rate(opp, g, points.weights), main = own.find(x => x.points * lift > 0) ?? own[0], against = own.find(x => x.points * main.points < 0);
      const said = say(main) + (against ? ' while ' + say(against).replace(/^./, c => c.toLowerCase()) : '') + ' vs. the NBA average, adjusted for opponents.';
      assert.ok(ui.text.includes(said), said);
      costs += said.includes(' cost ');
      // The strip compares the week's games.
      const game = [...ui.html.matchAll(/data-court="date-([\d-]+)"[^>]*aria-label="([^"]+)"/g)].filter(([, , label]) => / adjusted/.test(label));
      if (game.length > 1) {
        const line = ui.text.match(/(Edge|Lean|Toss-up)(?: (\d+)%)? · (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/);
        if (!line) { assert.match(ui.text, /Same rating/); continue; }
        calls.add(line[1]);
        // Only fantasy points have a chance to show.
        assert.equal(line[2] !== undefined, picks && key === 'fp');
        assert.equal(ui.text.includes('Pick chances are still under review.'), !picks && key === 'fp');
        assert.equal(ui.text.includes('Pick chances cover fantasy points only.'), key !== 'fp');
        assert.equal(game.filter(([, , label]) => label.includes('Best rating shown')).length, 1);
        // Either the pick has the larger gap, or the line says that its label put it first.
        const [, first, second] = ui.text.match(/rate \S+ against ([A-Z]{3}) \([^)]+\) and \S+ against ([A-Z]{3}) on/), [a, b] = [first, second].map(t => rate(t, g, what));
        // The chance belongs to the group on screen.
        assert.ok(ui.text.includes(model.call(g, what, first, second).text + ' · '), [team, g, key].join(' '));
        const why = `Picks go by label before size: ${a.tier} against ${first}, ${b.tier} against ${second}.`;
        assert.equal(ui.text.includes(why), a.lift < b.lift, [team, g, key].join(' '));
        // No game of the week rates better than the pick. Labels go first, except for tested fantasy picks.
        for (const [, , label] of game) {
          const x = rate(label.match(/ (?:vs|@) ([A-Z]{3}) ·/)[1], g, what), tier = picks && key === 'fp' ? 0 : tiers.indexOf(x.tier) - tiers.indexOf(a.tier);
          assert.ok(tier > 0 || tier === 0 && x.lift <= a.lift, [team, g, key, label].join(' '));
        }
        // The largest stat in the pick's favor explains a fantasy pick.
        const top = key === 'fp' && a.lift >= b.lift && parts(first, second).find(x => x.points > 0);
        if (top) assert.ok(ui.text.includes(`. ${say(top)}.`), say(top));
        led += a.lift < b.lift;
      }
    }
    assert.match(ui.html, /<span>Adjusted for opponents<\/span>/);
  }
  assert.ok(calls.has('Toss-up') && calls.size > 1 && led && costs);
});

test('Court opens on the group with the best rating', () => {
  const model = pageModel(Object.keys(D.teams)), {rate} = runtime({...D, model}), opened = new Set();
  for (const adjusted of [true, false]) for (const [date, games] of Object.entries(D.games)) if (games.length) {
    const ui = mount({...D, ...(adjusted ? {model} : {})});
    ui.render(date);
    const [shown] = groups.filter(g => /aria-pressed="true"/.test(ui.button('role-' + g))), [, opp] = ui.text.match(/[A-Z]{3} [a-z ]+ (?:vs|@) ([A-Z]{3})/);
    const lift = g => (adjusted ? rate : raw)(opp, g, points.weights).lift, best = Math.max(...groups.map(lift));
    assert.equal(shown, groups.find(g => lift(g) === best), date);
    opened.add(shown);
  }
  assert.equal(opened.size, 3);
});

test('a position the model cannot rate keeps its raw numbers under raw headings', () => {
  const model = pageModel(Object.keys(D.teams)), was = mount(), ui = mount({...D, model});
  // So many guard turnovers that their fantasy average is negative, which leaves no rating for guards.
  model.groups.G.mean[model.stats.indexOf('tov')] = 1000;
  for (const page of [was, ui]) { page.render('2026-12-22'); page.choose('TOR'); page.click('role-G'); }
  const strong = page => page.html.match(/<strong>([^<]+)<\/strong>/)[1], label = page => page.button('role-G').match(/aria-label="([^"]+)"/)[1];
  assert.equal(strong(ui), strong(was));
  assert.equal(label(ui), label(was));
  assert.match(ui.button('role-C'), / adjusted, /);
  assert.match(ui.text, /Adjusted for opponents, except the raw gap for guards /);
  assert.doesNotMatch(ui.html, /NaN|Infinity|undefined|null/);
  // With no rating at all, the floor reads as it does without a model.
  for (const g of ['F', 'C']) model.groups[g].mean[model.stats.indexOf('tov')] = 1000;
  const none = mount({...D, model});
  none.render('2026-12-22');
  assert.match(none.text, /− Less allowed vs\. each position’s NBA average/);
  assert.doesNotMatch(none.text, /adjusted for opponents/i);
});

test('a gap that reads 0.0% points in no direction', () => {
  const model = pageModel(Object.keys(D.teams)), date = '2026-12-22', at = model.stats.indexOf.bind(model.stats), was = model.teams.indexOf('WAS');
  // One more assist and one fewer rebound cancel out in Sleeper points.
  model.stats.forEach((_, k) => { model.groups.G.effect[k][was] = 0; });
  model.groups.G.effect[at('ast')][was] = 1;
  model.groups.G.effect[at('reb')][was] = -1.001;
  const ui = mount({...D, model});
  ui.render(date);
  ui.choose('TOR');
  ui.click('role-G');
  assert.match(ui.html, /<div class="ct-gap "><strong>0\.0%<\/strong>/);
  assert.match(ui.text, /Category vs\. FP .*FP 0\.0%.* FP about average\./);
  assert.doesNotMatch(ui.text, /Opposite directions/);
  // A real gap the other way still shows as opposite.
  model.groups.G.effect[at('reb')][was] = -3;
  const other = mount({...D, model});
  other.render(date);
  other.choose('TOR');
  other.click('role-G');
  other.click('metric-ast');
  assert.match(other.text, /Opposite directions .*AST \+.* FP −/);
});

// The page's half of the adjusted ratings: same answers as the build, careful wording,
// and nothing at all from a model it cannot trust.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {allowance, calls, combine, matchupModel, normal, pickChance, rateMatchups, rawTier, sleeper, strictTier} from './ratings.mjs';
import {walkForward} from './model.mjs';
import {keys, league, starters, teams} from './synthetic-league.mjs';

const {createMatchupModel} = vm.runInNewContext(readFileSync(new URL('model-runtime.js', import.meta.url), 'utf8')+'\n;({createMatchupModel})');
const near = (x, y, tolerance, why = '') => assert.ok(Math.abs(x - y) <= tolerance, why+' '+x+' vs '+y);
const plain = x => JSON.parse(JSON.stringify(x));
const rows = league({seed:4, days:48}), rated = rateMatchups(rows, starters(rows), walkForward(rows)), built = matchupModel(rated);
const names = Object.fromEntries(teams.map(t => [t, [t]])), weights = Object.fromEntries(keys.map((k, i) => [k, sleeper[i]]));
const all = {stats:[true,true,true,true], fp:[true,true,true,true], picks:true, targets:{stats:true, fp:true}};
// A page with this model, after an optional change.
const page = (change = () => {}) => {
  const data = {teams:names, model:plain(built)};
  data.model.on = plain(all);
  change(data.model, data);
  return createMatchupModel(data);
};
// One defense whose guard rating reads exactly as asked: lift in percent and z for points.
// raw = where its unadjusted allowance stands. First of 30 and far above average unless told otherwise.
const most = {rank:1, lift:50};
const reads = (lift, z, change = () => {}, raw = most) => page(m => {
  const g = m.groups.G;
  g.mean[0] = 100;
  g.effect[0][0] = lift;
  g.error[0][0] = z ? Math.abs(lift / z) : 0;
  change(m);
}).rate('T00', 'G', 'pts', raw);

test('every rating on the page equals the build’s, under either rule', () => {
  for (const rule of ['raw', 'strict']) {
    const model = page(m => { m.rule = {stats:rule, fp:rule}; }), seen = new Set();
    for (const [g, code] of ['G','F','C'].entries()) for (const [k, w] of calls) {
      const raw = allowance(rated.allowed, g, w), what = k === 'fp' ? weights : k;
      teams.forEach((team, d) => {
        const wanted = combine(rated.ratings[g], w, d), found = model.rate(team, code, what, raw[d]), why = [rule, team, code, k].join(' ');
        assert.equal(found.tier, rule === 'raw' ? rawTier(raw[d], wanted.lift) : strictTier(wanted), why);
        // No label contradicts the number beside it.
        assert.equal({'+':1, '−':-1}[found.text[0]] ?? 0, {Target:1, Watch:1, Tough:-1}[found.tier] ?? ({'+':1, '−':-1}[found.text[0]] ?? 0), why);
        assert.equal(found.label, found.tier);
        // Without the raw allowance the size stays and the label goes.
        const {tier, label, ...size} = plain(found);
        assert.deepEqual(plain(model.rate(team, code, what)), size, why);
        near(found.lift, 100 * wanted.lift, .02 + Math.abs(wanted.lift) / 10, why); // Four digits are stored.
        near(found.sure, 100 * normal(Math.abs(wanted.z)), 1.1, why);
        assert.equal(found.who, ['guards','forwards','centers'][g]);
        seen.add(found.tier);
      });
    }
    assert.deepEqual([...seen].sort(), ['Neutral','Target','Tough','Watch']);
  }
  // Weekly chances too.
  const model = page();
  for (const [g, code] of ['G','F','C'].entries()) for (let a = 0; a < 30; a += 3) for (let b = 1; b < 30; b += 4)
    near(model.chance(code, weights, teams[a], teams[b]), pickChance(rated.ratings[g], rated.typical[g], sleeper, a, b), .002, code);
});

test('sizes and certainty are cut, never rounded up, and nothing is ever 100% sure', () => {
  const show = (lift, z) => { const {text, sure, likely} = reads(lift, z); return [text, sure, likely]; };
  assert.deepEqual(show(4.99, 1.28), ['+4.9%', 89, '89% likely real']);
  assert.deepEqual(show(5, 1.2816), ['+5.0%', 90, '90% likely real']);
  assert.deepEqual(show(-4.99, -1.28), ['−4.9%', 89, '89% likely real']);
  assert.deepEqual(show(30, 9), ['+30.0%', 99, '99% likely real']);
  assert.deepEqual(show(.04, .01), ['0.0%', 50, '50% likely real']);
  assert.deepEqual(show(0, 0), ['0.0%', null, 'no detectable effect']);
  assert.equal(page().signed(-.09), '0.0');
});

test('a label on raw allowances needs an adjusted gap that reads the same way', () => {
  const named = (raw, ...lifts) => lifts.map(lift => { const {tier, text} = reads(lift, 1, undefined, raw); return tier + ' ' + text; });
  assert.deepEqual(named(most, 9, .1, .09, 0, -.1), ['Target +9.0%', 'Target +0.1%', 'Neutral 0.0%', 'Neutral 0.0%', 'Neutral −0.1%']);
  assert.deepEqual(named({rank:30, lift:-50}, -9, -.1, -.09, 0, .1), ['Tough −9.0%', 'Tough −0.1%', 'Neutral 0.0%', 'Neutral 0.0%', 'Neutral +0.1%']);
  // The rank and the raw gap both have to reach the mark.
  const tier = (rank, lift) => reads(Math.sign(lift), 1, undefined, {rank, lift}).tier;
  assert.deepEqual([tier(5, 5), tier(6, 5), tier(5, 4.99), tier(10, 2), tier(11, 2), tier(10, 1.99)], ['Target', 'Watch', 'Watch', 'Watch', 'Neutral', 'Neutral']);
  assert.deepEqual([tier(21, -5), tier(20, -5), tier(21, -4.99)], ['Tough', 'Neutral', 'Neutral']);
});

test('a claim that misses its check is dropped, and only that one', () => {
  assert.deepEqual([reads(9, 3).tier, reads(9, 3).label], ['Target', 'Target']);
  // Targets under review: the rating stays, one step down.
  const early = m => { m.on.targets.stats = false; };
  assert.deepEqual([reads(9, 3, early).tier, reads(9, 3, early).label, reads(9, 3, early).text], ['Watch', 'Watch (under review)', '+9.0%']);
  // Sizes under review: today's rule still names the tier, but the strict rule cannot.
  const unsized = m => { m.on.stats[0] = false; };
  assert.deepEqual([reads(9, 3, unsized).label, reads(9, 3, unsized).likely, reads(9, 3, unsized).sized], ['Target', 'size under review', false]);
  const strict = m => { unsized(m); m.rule.stats = 'strict'; };
  assert.deepEqual([reads(9, 3, strict).tier, reads(9, 3, strict).label], ['Neutral', 'Under review']);
  // Fantasy points and the other groups are not affected.
  const other = page(unsized);
  assert.deepEqual([other.rate('T00', 'G', weights).sized, other.rate('T00', 'F', 'pts').sized, other.rate('T00', 'G', 'pts').sized], [true, true, false]);
  // Pick chances under review: every pick is a toss-up without a number.
  const quiet = page(m => { m.on.picks = false; });
  assert.deepEqual(plain(quiet.call('C', weights, 'T00', 'T01')), {label:'Toss-up', chance:null, text:'Toss-up', note:'Pick chances are still under review.'});
  assert.equal(quiet.picks, false);
});

test('weekly picks read Edge from 60%, Lean from 55% and Toss-up below', () => {
  // Points alone count, one typical swing: the chance depends on the gap alone.
  const only = {pts:1}, call = percent => {
    let low = 0, high = 100;
    const model = lift => page(m => {
      const g = m.groups.C;
      g.mean[0] = 100;
      g.effect[0][0] = lift; g.effect[0][1] = 0;
      g.error[0][0] = g.error[0][1] = 0;
    });
    for (let i = 0; i < 40; i++) { const mid = (low + high) / 2; if (100 * model(mid).chance('C', only, 'T00', 'T01') < percent) low = mid; else high = mid; }
    const {label, chance, text, note} = model(high).call('C', only, 'T00', 'T01');
    assert.equal(note, undefined);
    // The check covers fantasy points, so a pick for one stat never shows a chance.
    assert.deepEqual(plain(model(high).call('C', 'pts', 'T00', 'T01')), {label:'Toss-up', chance:null, text:'Toss-up', note:'Pick chances cover fantasy points only.'});
    return [label, chance, text];
  };
  assert.deepEqual(call(60.001), ['Edge', 60, 'Edge 60%']);
  assert.deepEqual(call(59.99), ['Lean', 59, 'Lean 59%']);
  assert.deepEqual(call(55.001), ['Lean', 55, 'Lean 55%']);
  assert.deepEqual(call(54.99), ['Toss-up', 54, 'Toss-up 54%']);
  assert.deepEqual(plain(page().call('C', only, 'T03', 'T03')), {label:'Toss-up', chance:50, text:'Toss-up 50%'});
});

test('the parts of a fantasy rating add up to it, and to the gap between two defenses', () => {
  const model = page();
  for (const g of ['G', 'F', 'C']) for (const team of ['T00', 'T11', 'T29']) {
    const {lift} = model.rate(team, g, weights), parts = model.parts(g, weights, team);
    near(parts.reduce((sum, x) => sum + x.points, 0), lift, .1 * keys.length, g+' '+team);
    assert.ok(parts.every((x, i) => model.signed(x.points) !== '0.0' && (!i || x.points <= parts[i - 1].points)));
    const gap = lift - model.rate('T05', g, weights).lift;
    near(model.parts(g, weights, team, 'T05').reduce((sum, x) => sum + x.points, 0), gap, .1 * keys.length);
  }
  // A part that would read 0.0% is left out.
  const small = size => page(m => { const g = m.groups.G; g.mean = [100,0,0,0,0,0,0]; g.effect[0][0] = 5; g.effect[1][0] = size; }).parts('G', {pts:1, reb:1}, 'T00').map(x => x.k);
  assert.deepEqual([small(.0999), small(.1), small(-.0999), small(-.1)].map(list => list.length), [1, 2, 1, 2]);
  near(model.between('F', 'reb', 'T02', 'T03'), rated.ratings[1].effect[1][2] - rated.ratings[1].effect[1][3], .001);
  assert.deepEqual(plain(model.parts('G', weights, 'XXX')), []);
});

test('the note about claims under review names each one', () => {
  const says = change => page(m => change(m.on)).waiting;
  assert.equal(says(() => {}), '');
  assert.equal(says(on => { on.picks = false; }), 'weekly pick chances');
  assert.equal(says(on => { on.fp[1] = on.picks = false; }), 'fantasy-point sizes for forwards and weekly pick chances');
  assert.equal(says(on => { on.stats = [false,false,false,true]; on.targets.fp = false; }), 'single-stat sizes for guards, forwards and centers and fantasy-point Targets');
  assert.equal(says(on => { on.targets.stats = false; }), 'single-stat Targets');
  assert.equal(says(on => { on.targets = {stats:false, fp:false}; }), 'the Target label');
  assert.equal(says(on => { on.stats[3] = on.fp[3] = false; }), '', 'whole-team ratings appear only on the report card');
});

test('a missing or damaged model gives null, so the page keeps its earlier rules', () => {
  assert.equal(createMatchupModel(undefined), null);
  assert.equal(createMatchupModel({teams:names}), null);
  assert.equal(createMatchupModel({teams:names, model:null}), null);
  assert.equal(createMatchupModel({model:plain(built)}), null);
  assert.notEqual(page(), null);
  const damage = {
    version:m => { m.v = 2; }, 'no last day':m => { delete m.through; }, 'a day that does not exist':m => { m.through = '2026-02-30'; },
    'another stat':m => { m.stats[0] = 'min'; }, 'a stat twice':m => { m.stats[0] = 'reb'; }, 'stats as text':m => { m.stats = 'ptsreba'; }, 'a team short':m => { m.teams.pop(); }, 'a team twice':m => { m.teams[1] = m.teams[0]; },
    'an unknown team':m => { m.teams[4] = 'XXX'; }, 'a stat short':m => { m.stats.pop(); }, 'no centers':m => { delete m.groups.C; },
    'a null effect':m => { m.groups.F.effect[2][7] = null; }, 'a text mean':m => { m.groups.G.mean[1] = '12'; },
    'a negative error':m => { m.groups.G.error[0][0] = -.1; }, 'a short table':m => { m.groups.C.error[6].pop(); },
    'a lost correlation':m => { m.groups.C.together.pop(); }, 'a lost line':m => { m.groups.F.line = null; }, 'a lost swing':m => { m.groups.F.spread.push(1); },
    'an unknown rule':m => { m.rule.fp = 'loose'; }, 'no rule':m => { delete m.rule; },
    'a flag short':m => { m.on.fp.pop(); }, 'a flag as text':m => { m.on.stats[2] = 'true'; }, 'no flags':m => { delete m.on; }
  };
  for (const [name, change] of Object.entries(damage)) assert.equal(page(change), null, name);
  // Questions it cannot answer.
  const model = page();
  assert.deepEqual([model.rate('XXX', 'G', 'pts', most), model.rate('T00', 'QB', 'pts', most), model.rate('T00', 'G', 'steals', most), model.rate('T00', 'G', {tov:-1}, most)], [null, null, null, null]);
  assert.deepEqual([model.chance('G', 'pts', 'T00', 'XXX'), model.call('QB', 'pts', 'T00', 'T01')], [null, null]);
});

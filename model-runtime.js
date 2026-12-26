// The page's half of the opponent-adjusted ratings. The build (ratings.mjs) stores one
// set each for guards (G), forwards (F) and centers (C) in DATA.model. When that is missing
// or damaged this returns null, and every view follows the rank and gap rules in engine.js.
// A rating or pick chance that has missed its check keeps its number and drops the claim.
function createMatchupModel(data) {
  const who = {G: 'guards', F: 'forwards', C: 'centers'}, order = Object.keys(who);
  const model = data?.model, teamCount = 30;
  const numbers = (list, n) => Array.isArray(list) && list.length === n && list.every(Number.isFinite);
  const isDay = d => /^\d{4}-\d\d-\d\d$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);
  const flags = (list, n) => Array.isArray(list) && list.length === n && list.every(x => typeof x === 'boolean');
  const table = (rows, n) => Array.isArray(rows) && rows.length === n && rows.every(row => numbers(row, teamCount));
  function readable() {
    const {stats, teams, groups, rule, on} = model, n = stats.length;
    return model.v === 1 && isDay(model.through) && Array.isArray(stats) && n === 7 && teams.length === teamCount &&
      ['pts', 'reb', 'ast', 'pm', 'stl', 'blk', 'tov'].every(k => stats.includes(k)) &&
      new Set(teams).size === teamCount && teams.every(t => Object.hasOwn(data.teams, t)) &&
      [rule.stats, rule.fp].every(x => x === 'raw' || x === 'strict') &&
      flags(on.stats, 4) && flags(on.fp, 4) && flags([on.picks, on.targets.stats, on.targets.fp], 3) &&
      order.map(g => groups[g]).every(g => numbers(g.mean, n) && table(g.effect, n) && table(g.error, n) &&
        g.error.flat().every(x => x >= 0) && numbers(g.together, n * (n - 1) / 2) &&
        numbers(g.line, n) && numbers(g.spread, n * (n + 1) / 2));
  }
  try { if (!readable()) return null; } catch { return null; }

  const {stats, teams, rule, on} = model, n = stats.length, index = new Map(teams.map((t, i) => [t, i]));
  // Symmetric tables arrive as one half, row by row.
  const whole = (half, from) => {
    const full = stats.map(() => stats.map(() => 1)), next = half.values();
    for (let k = 0; k < n; k++) for (let l = k + from; l < n; l++) full[k][l] = full[l][k] = next.next().value;
    return full;
  };
  const groups = Object.fromEntries(order.map(g => [g, {...model.groups[g],
    together: whole(model.groups[g].together, 1), spread: whole(model.groups[g].spread, 0)}]));
  const add = f => stats.reduce((sum, _, k) => sum + f(k), 0);
  // what = one stat's key, or fantasy weights by stat.
  const weigh = what => stats.map(k => typeof what === 'string' ? +(k === what) : +what?.[k] || 0);
  function normal(z) {
    const t = 1 / (1 + .2316419 * Math.abs(z)), density = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
    const tail = density * t * (.319381530 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - tail : tail;
  }
  // The same sums as combine() in ratings.mjs: lift over the league mean, and its error.
  function measure(g, weights, team) {
    const {mean, effect, error, together} = groups[g], d = index.get(team);
    const average = add(k => weights[k] * mean[k]);
    if (d === undefined || !(average > 0)) return null;
    const delta = add(k => weights[k] * effect[k][d]);
    const variance = add(k => add(l => weights[k] * weights[l] * together[k][l] * error[k][d] * error[l][d]));
    return {average, lift: delta / average, variance: variance / average ** 2, z: variance > 0 ? delta / Math.sqrt(variance) : 0};
  }
  // The same rules as rawTier() and strictTier() there. raw = the unadjusted allowance: its rank and
  // its gap in percent. way = the sign of the adjusted gap as printed. No label may contradict it.
  const rawTier = ({rank, lift}, way) => way > 0 && rank <= 5 && lift >= 5 ? 'Target' : way > 0 && rank <= 10 && lift >= 2 ? 'Watch'
    : way < 0 && rank >= 21 && lift <= -5 ? 'Tough' : 'Neutral';
  const strictTier = ({lift, z}) => z >= 1.2815515655446004 && lift >= .05 ? 'Target' : z >= .6744897501960817 && lift >= .02 ? 'Watch'
    : z <= -1.2815515655446004 && lift <= -.05 ? 'Tough' : 'Neutral';
  // Cut, never rounded up: a rating that reads +5.0% and 90% passes both strict marks.
  const cut = (x, digits) => Math.trunc(+(x * 10 ** digits).toFixed(6)) / 10 ** digits;
  const signed = x => { const v = cut(x, 1); return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1); };

  // One defense against one group. The tier follows the rule in use. The adjusted size
  // and its certainty stand beside it: lift is in percent, sure is a whole percentage.
  // Without raw there is no label to give, as for turnovers.
  function rate(team, g, what, raw) {
    const kind = typeof what === 'string' ? 'stats' : 'fp', found = groups[g] && measure(g, weigh(what), team);
    if (!found) return null;
    const sized = on[kind][order.indexOf(g)], strict = rule[kind] === 'strict';
    const sure = found.variance > 0 ? Math.min(99, cut(100 * normal(Math.abs(found.z)), 0)) : null;
    const size = {who: who[g], lift: 100 * found.lift, text: signed(100 * found.lift) + '%', sure, sized,
      likely: !sized ? 'size under review' : sure === null ? 'no detectable effect' : sure + '% likely real'};
    if (!raw) return size;
    const named = !strict ? rawTier(raw, cut(100 * found.lift, 1)) : sized ? strictTier(found) : 'Neutral';
    const early = named === 'Target' && !on.targets[kind];
    return {...size, tier: early ? 'Watch' : named, label: early ? 'Watch (under review)' : strict && !sized ? 'Under review' : named};
  }
  // How often a typical starter does better against the first defense than the second.
  function chance(g, what, first, second) {
    const weights = weigh(what), a = groups[g] && measure(g, weights, first), b = groups[g] && measure(g, weights, second);
    if (!a || !b) return null;
    const {line, spread} = groups[g], usual = add(k => weights[k] * line[k]);
    const swing = add(k => add(l => weights[k] * weights[l] * spread[k][l]));
    return normal(usual * (a.lift - b.lift) / Math.sqrt(2 * swing + usual ** 2 * (a.variance + b.variance)) || 0);
  }
  // The label on a weekly pick over the next best game. The check covers fantasy points only,
  // because one starter often ends two games level in a single stat. No untested chance is shown.
  function call(g, what, first, second) {
    const p = chance(g, what, first, second), single = typeof what === 'string', tested = on.picks && !single;
    if (p === null) return null;
    if (!tested) return {label: 'Toss-up', chance: null, text: 'Toss-up',
      note: single ? 'Pick chances cover fantasy points only.' : 'Pick chances are still under review.'};
    const percent = cut(100 * p, 0), label = percent >= 60 ? 'Edge' : percent >= 55 ? 'Lean' : 'Toss-up';
    return {label, chance: percent, text: label + ' ' + percent + '%'};
  }
  // What each stat adds to a fantasy rating, in percentage points. With two defenses, to the gap between them.
  function parts(g, weights, first, second) {
    const w = weigh(weights), base = groups[g] && measure(g, w, first);
    if (!base) return [];
    const {effect} = groups[g], at = index.get(first), other = index.get(second);
    return stats.map((k, i) => ({k, points: 100 * w[i] * (effect[i][at] - (other === undefined ? 0 : effect[i][other])) / base.average}))
      .filter(x => cut(x.points, 1)).sort((a, b) => b.points - a.points); // None that would read 0.0.
  }
  // The gap between two defenses for one stat, per game for the whole group.
  function between(g, k, first, second) {
    const row = groups[g].effect[stats.indexOf(k)];
    return row[index.get(first)] - row[index.get(second)];
  }
  // Which claims are switched off, in words.
  const list = names => names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0] ?? '';
  const missed = kind => list(order.filter((g, i) => !on[kind][i]).map(g => who[g]));
  const waiting = list([
    missed('stats') && 'single-stat sizes for ' + missed('stats'),
    missed('fp') && 'fantasy-point sizes for ' + missed('fp'),
    !on.picks && 'weekly pick chances',
    !(on.targets.stats && on.targets.fp) && (on.targets.stats ? 'fantasy-point Targets' : on.targets.fp ? 'single-stat Targets' : 'the Target label')
  ].filter(Boolean));
  return {rate, call, chance, parts, between, signed, picks: on.picks, rule, waiting};
}

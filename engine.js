// The data is a fixed snapshot. Build a new engine when loading a different snapshot.
function createScoutEngine(DATA) {
  const teams = Object.keys(DATA?.teams || DATA?.box || {});
  const known = new Set(teams);
  const roles = new Set(['PG', 'SG', 'SF', 'PF', 'C']);
  const positionKeys = new Set(['pts', 'ast', 'reb', 'pm', 'stl', 'blk', 'tov']);
  const teamKeys = new Set(['pm', 'pa', 'pct', 'or', 'dr', 'reb']);
  const tracking = new Set(['om', 'oa', 'op', 'wm', 'wa', 'wp']);
  const pickRoll = new Set(['bpp', 'bvol', 'bfreq', 'rpp', 'rvol', 'rfreq']);
  const seasonPos = {
    pg: ['PG', 'ast'], pg3: ['PG', 'pm'], pgpts: ['PG', 'pts'], pgto: ['PG', 'tov'],
    rebpg: ['PG', 'reb'], rebsg: ['SG', 'reb'], rebsf: ['SF', 'reb'],
    rebpf: ['PF', 'reb'], rebc: ['C', 'reb']
  };
  const allDefaults = ['pm', 'pa', 'pct', 'reb', 'or', 'pg', 'oa', 'wa', 'bpp', 'rpp'];
  const roleDefaults = ['pts', 'reb', 'ast', 'pm'];
  const priority = {Target: 3, Watch: 2, Neutral: 1, Tough: 0};
  const valid = x => Number.isFinite(x) && x >= 0 ? x : null;
  const posKey = k => Object.hasOwn(seasonPos, k);
  const period = (k, w, p) => p !== 'ALL' || pickRoll.has(k) || posKey(k) ? 0 : w;

  function value(t, k, w = 0, p = 'ALL') {
    if (!known.has(t) || typeof k !== 'string') return null;
    if (p !== 'ALL') {
      if (!roles.has(p) || !positionKeys.has(k)) return null;
      return valid(DATA.dv?.[t]?.[p]?.[k]);
    }
    const box = DATA.box?.[t];
    if (posKey(k)) {
      const [role, stat] = seasonPos[k];
      return valid(DATA.dv ? DATA.dv[t]?.[role]?.[stat] : DATA.pos?.[t]?.[k]);
    }
    if (pickRoll.has(k)) return box?.ng === 0 ? null : valid(box?.[k]);
    if (![0, 1, 2].includes(w) || box?.gp === 0) return null;
    const row = box?.windows?.[w];
    if (tracking.has(k)) return row?.n === 0 ? null : valid(row?.[k]);
    if (k === 'n') return valid(row?.n);
    return teamKeys.has(k) ? valid(row?.[k]) : null;
  }

  // Preserve the denominator. A league rank or league mean requires all 30 defenses.
  const cache = new Map();
  const attack = [DATA?.off, DATA?.off10, DATA?.off5];
  function distribution(k, w, p, offense = false) {
    if (typeof k !== 'string' || (p !== 'ALL' && !roles.has(p))) return null;
    const pw = period(k, w, p);
    if (![0, 1, 2].includes(pw)) return null;
    const id = [offense ? 'for' : 'against', p, k, pw].join('/');
    if (cache.has(id)) return cache.get(id);
    const values = teams.map(t => offense ? valid(attack[pw]?.[t]?.[k]) : value(t, k, pw, p));
    let summary = null;
    if (values.length === 30 && values.every(Number.isFinite)) {
      const ordered = [...values].sort((a, b) => b - a);
      const ranks = new Map(teams.map((t, i) => [t, ordered.indexOf(values[i]) + 1]));
      summary = {avg: values.reduce((sum, x) => sum + x, 0) / values.length, ranks};
    }
    cache.set(id, summary);
    return summary;
  }
  function rank(t, k, w = 0, p = 'ALL') {
    return distribution(k, w, p)?.ranks.get(t) ?? null;
  }
  function mean(k, w = 0, p = 'ALL') {
    return distribution(k, w, p)?.avg ?? null;
  }
  function gamesUsed(t, k, w, p) {
    if (p !== 'ALL' || posKey(k)) return null;
    const box = DATA.box?.[t];
    if (pickRoll.has(k)) return valid(box?.ng);
    if (tracking.has(k)) return valid(box?.windows?.[w]?.n);
    const gp = valid(box?.gp);
    return gp == null || w === 0 ? gp : Math.min(gp, w === 1 ? 10 : 5);
  }
  function recommend(t, opp, w = 0, p = 'ALL', metric = null) {
    if (!known.has(t) || (p !== 'ALL' && !roles.has(p))) return [];
    const keys = metric == null ? (p === 'ALL' ? allDefaults : roleDefaults)
      : Array.isArray(metric) ? metric : [metric];
    const opponent = known.has(opp) && opp !== t ? opp : null;
    const rows = [];
    for (const k of new Set(keys)) {
      if (typeof k !== 'string' || k === 'tov' || k === 'pgto' || k === 'n') continue;
      const pw = period(k, w, p);
      const v = value(t, k, pw, p);
      if (v === null) continue;
      const avg = mean(k, pw, p);
      if (avg === null || avg <= 0) continue;
      const r = rank(t, k, pw, p);
      const delta = v - avg;
      // Floating-point noise should not change the tier at an exact threshold.
      const lift = +(100 * delta / avg).toFixed(9);
      const sample = gamesUsed(t, k, pw, p);
      const small = (sample != null && sample < 8) || pw === 2;

      // A team scoring rate is not an estimate for any individual position.
      // Use one complete league sample per metric. Never mix single-team
      // fallbacks into an otherwise recent offensive ranking.
      const comparable = opponent && p === 'ALL' && teamKeys.has(k);
      const sameWindow = comparable ? distribution(k, pw, 'ALL', true) : null;
      const off = sameWindow || (comparable && pw ? distribution(k, 0, 'ALL', true) : null);
      const offWindow = sameWindow ? pw : off ? 0 : null;
      const offRank = off?.ranks.get(opponent) ?? null;
      const offValue = off ? attack[offWindow][opponent][k] : null;
      const offStrong = offRank !== null && offRank <= 10 && offValue > off.avg;
      const target = lift >= 5 && (r <= 5 || (r <= 10 && offStrong));
      const tier = target && !small ? 'Target'
        : r <= 10 && lift >= 2 ? 'Watch'
        : r >= 21 && lift <= -5 ? 'Tough' : 'Neutral';
      // Sorting only. Keep tiers distinct, then favor high defensive ranks, a
      // comparable top-ten offense, and the larger gap vs. the league mean.
      const score = priority[tier] * 100 + (31 - r)
        + (offStrong && lift > 0 ? 2 : 0)
        + Math.min(50, Math.max(-50, lift)) / 110;
      rows.push({
        t, opp: opponent, p, k, w: pw, v, rank: r, avg, delta, lift, tier,
        offKey: off ? k : null, offWindow, offValue, offRank, offStrong, score, sample, small
      });
    }
    return rows.sort((a, b) => b.score - a.score || a.k.localeCompare(b.k));
  }
  return {value, rank, mean, recommend};
}

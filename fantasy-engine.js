// A difference can inherit up to two half-units of source rounding for each term.
function positionPrecision(key, weights) {
  return key==='fp' ? Object.values(weights||{}).reduce((sum,w)=>sum+Math.abs(w),0)*.1 : .1;
}
// Schedule-only planning. Every value belongs to the entire opposing position.
function createFantasyEngine(data, scout) {
  const categories = ['ast', 'stl', 'blk', 'reb', 'pm', 'pts'];
  const roles = ['PG', 'SG', 'SF', 'PF', 'C'];
  const teams = new Set(Object.keys(data.teams));
  const calendar = new Map();
  const cache = new Map();

  // These are Eastern calendar labels. UTC arithmetic keeps them independent
  // of the browser's time zone and daylight saving transitions.
  function shift(date, offset) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const day = new Date(date + 'T00:00:00Z');
    if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== date) return null;
    day.setUTCDate(day.getUTCDate() + offset);
    return day.toISOString().slice(0, 10);
  }

  for (const [date, games] of Object.entries(data.games || {})) {
    if (!Array.isArray(games)) continue;
    const slate = new Map();
    for (const [away, home, time] of games) {
      if (away === home || !teams.has(away) || !teams.has(home)) continue;
      slate.set(away, {opp: home, home: false, time});
      slate.set(home, {opp: away, home: true, time});
    }
    calendar.set(date, slate);
  }

  function matchup(team, opponent, pos) {
    const id = [team, opponent, pos].join('/');
    if (!cache.has(id)) {
      // Position coverage is season-only. Preserve missing values for any
      // category whose league distribution cannot be verified.
      const rows = scout.recommend(opponent, team, 0, pos, categories);
      const byKey = new Map(rows.map(row => [row.k, row]));
      cache.set(id, Object.fromEntries(categories.map(k => [k, byKey.get(k) ?? null])));
    }
    return cache.get(id);
  }

  function fantasyPoints(weights) {
    const keys = [...categories, 'tov'];
    if (!weights || !keys.every(k => Number.isFinite(weights[k])) ||
        weights.tov > 0 || categories.some(k => weights[k] < 0) ||
        !categories.some(k => weights[k] > 0)) return null;

    // Build each position's full league table before looking at a slate. Rank
    // signed totals, including the turnover penalty, never rounded UI values.
    const points = new Map(), active = keys.filter(k => weights[k] !== 0);
    const priority = {Target: 3, Watch: 2, Neutral: 1, Tough: 0};
    for (const p of roles) {
      const values = new Map();
      for (const t of teams) {
        const stats = data.dv?.[t]?.[p];
        if (!active.every(k => Number.isFinite(stats?.[k]) && stats[k] >= 0)) break;
        const total = active.reduce((sum, k) => sum + weights[k] * stats[k], 0);
        if (!Number.isFinite(total)) break;
        // Discard only floating-point noise so equal decimal totals tie.
        values.set(t, +total.toFixed(10) || 0);
      }
      if (teams.size !== 30 || values.size !== 30) continue;
      const ordered = [...values.values()].sort((a, b) => b - a);
      const avg = +ordered.reduce((sum, v) => sum + v, 0).toFixed(10) / ordered.length;
      if (!Number.isFinite(avg) || avg <= 0) continue;
      const table = new Map();
      for (const [t, v] of values) {
        const rank = ordered.indexOf(v) + 1;
        const delta = v - avg;
        const lift = +(100 * delta / avg).toFixed(9);
        // Same season-only tiers as ScoutEngine. Team offense cannot upgrade
        // a combined position figure to a Target.
        const tier = rank <= 5 && lift >= 5 ? 'Target'
          : rank <= 10 && lift >= 2 ? 'Watch'
          : rank >= 21 && lift <= -5 ? 'Tough' : 'Neutral';
        const score = priority[tier] * 100 + (31 - rank) + Math.min(50, Math.max(-50, lift)) / 110;
        table.set(t, {t, p, k: 'fp', w: 0, v, rank, avg, delta, lift, tier, score,
          offKey: null, offWindow: null, offValue: null, offRank: null, offStrong: false,
          sample: null, small: false});
      }
      points.set(p, table);
    }
    const ratingFor = (team, opponent, pos) => {
      const rating = points.get(pos)?.get(opponent);
      return rating ? {...rating, opp: team} : null;
    };
    ratingFor.unrated = roles.filter(pos => !points.has(pos));
    return ratingFor;
  }

  function weeklyPicks(games) {
    const picks = new Map();
    for (const game of games) {
      if (!game.metric) continue;
      const weekday = new Date(game.date + 'T00:00:00Z').getUTCDay();
      const monday = shift(game.date, -((weekday + 6) % 7));
      const pick = picks.get(monday);
      if (!pick || game.metric.score > pick.metric.score) picks.set(monday, game);
    }
    return [...picks.values()];
  }

  function compare(a, b) {
    return b.score - a.score || a.tough - b.tough || a.unrated - b.unrated
      || (a.best?.date || '').localeCompare(b.best?.date || '')
      || a.player.team.localeCompare(b.player.team) || roles.indexOf(a.player.pos) - roles.indexOf(b.player.pos);
  }

  function plan(roster = [], date = data.date, days = 1, key = 'ast', config = {}) {
    const span = [1, 3, 7].includes(Number(days)) ? Number(days) : 0;
    const points = fantasyPoints(config?.weights);
    const weekly = config?.weekly === true;
    const fullWeek = config?.fullWeek === true && span === 7;
    const start = fullWeek && shift(date, 0)
      ? shift(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7))
      : date;
    const selected = categories.includes(key) || (key === 'fp' && points);
    const dates = [];
    const schedule = new Map();
    for (let d = 0; d < span; d++) {
      const label = shift(start, d);
      const slate = calendar.get(label);
      if (!slate) continue;
      dates.push(label); // A verified day with no games still counts.
      const prior = calendar.get(shift(label, -1));
      for (const [team, game] of slate) {
        if (!schedule.has(team)) schedule.set(team, []);
        schedule.get(team).push({...game, date: label, backToBack: prior?.has(team) ?? null});
      }
    }

    function evaluate(player) {
      const {team, pos} = player;
      const games = (schedule.get(team) || []).map(game => {
        const base = matchup(team, game.opp, pos);
        const metrics = points ? {...base, fp: points(team, game.opp, pos)} : base;
        const metric = selected ? metrics[key] : null;
        return {...game, metric, metrics, counted: !weekly};
      });
      const countedGames = weekly ? weeklyPicks(games) : games;
      if (weekly) {
        const monday = g=>shift(g.date,-((new Date(g.date+'T00:00:00Z').getUTCDay()+6)%7));
        for (const lead of countedGames) {
          const next = games.filter(g=>g!==lead&&g.metric&&monday(g)===monday(lead))
            .sort((a,b)=>b.metric.score-a.metric.score)[0];
          if (next) {
            const gap = Math.abs(lead.metric.v-next.metric.v);
            if (gap<=positionPrecision(key,config.weights)+1e-8) lead.closeCall=gap<1e-8?'Tied':'Close call';
          }
        }
      }
      let best = null, targets = 0, watches = 0, neutral = 0, tough = 0, unrated = 0;
      for (const game of countedGames) {
        game.counted = true;
        const m = game.metric;
        if (!m) { unrated++; continue; }
        if (!best || m.score > best.metric.score) best = game;
        if (m.tier === 'Target') targets++;
        else if (m.tier === 'Watch') watches++;
        else if (m.tier === 'Neutral') neutral++;
        else if (m.tier === 'Tough') tough++;
      }
      // Sort key only. At most seven games, so one decimal place per tier
      // preserves priority. ScoutEngine's score (< 1000) only breaks ties.
      const score = best ? targets * 100 + watches * 10 + (weekly ? 0 : neutral) + best.metric.score / 1000
        : games.length ? -1 : -2;
      return {player, games, countedGames, best, targets, watches, neutral, tough, unrated, score};
    }

    const rows = (Array.isArray(roster) ? roster : [])
      .filter(p => teams.has(p?.team) && roles.includes(p.pos))
      .map(evaluate).sort(compare);
    const streamers = [];
    for (const team of schedule.keys()) {
      for (const pos of roles) {
        const row = evaluate({team, pos, id: team + '-' + pos, name: ''});
        if (row.targets || row.watches) streamers.push(row);
      }
    }
    return {dates, truncated: !span || dates.length < span, rows, streamers: streamers.sort(compare),
      ...(fullWeek ? {weekStart: shift(start, 0), weekEnd: shift(start, 6)} : {}),
      unratedPositions: points?.unrated ?? []};
  }
  return {plan};
}

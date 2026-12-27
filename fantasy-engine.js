// Two games this close are too close to call: 0.1 per game in one stat, or what 0.1 in
// every stat is worth in fantasy points.
function closeGap(key, weights) {
  return key==='fp' ? Object.values(weights||{}).reduce((sum,w)=>sum+Math.abs(w),0)*.1 : .1;
}
// Group ratings stay separate from player estimates, including for waivers.
function createFantasyEngine(data, scout) {
  const categories = ['ast', 'stl', 'blk', 'reb', 'pm', 'pts'];
  const groups = ['G', 'F', 'C'];
  const order = ['PG', 'SG', 'G', 'SF', 'PF', 'F', 'C'];
  const teams = new Set(Object.keys(data.teams)), {group, model, worth} = scout;
  const forecast=typeof createPlayerForecasts==='function'?createPlayerForecasts(data,model):null;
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
    const id = [team, opponent, group(pos)].join('/');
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

    // Build each group's full league table before looking at a slate. Rank
    // signed totals, including the turnover penalty, never rounded UI values.
    const points = new Map(), active = keys.filter(k => weights[k] !== 0);
    const priority = {Target: 3, Watch: 2, Neutral: 1, Tough: 0};
    for (const p of groups) {
      const values = new Map();
      for (const t of teams) {
        const {n, [p]: stats} = data.dv?.[t] ?? {};
        if (!(n > 0) || !active.every(k => Number.isFinite(stats?.[k]) && stats[k] >= 0)) break;
        const total = active.reduce((sum, k) => sum + weights[k] * stats[k], 0) / n;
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
        const tieCount = ordered.lastIndexOf(v) - rank + 2;
        const delta = v - avg;
        const lift = +(100 * delta / avg).toFixed(9);
        // Same season-only tiers as ScoutEngine. Team offense cannot upgrade
        // a combined position figure to a Target.
        const adj = model?.rate(t, p, weights, {rank, lift});
        const tier = adj ? adj.tier : rank <= 5 && lift >= 5 ? 'Target'
          : rank <= 10 && lift >= 2 ? 'Watch'
          : rank >= 21 && lift <= -5 ? 'Tough' : 'Neutral';
        const score = priority[tier] * 100 + (adj ? 15 + Math.min(15, Math.max(-15, adj.lift)) + adj.lift / 1000
          : (31 - rank) + Math.min(50, Math.max(-50, lift)) / 110);
        table.set(t, {t, p, k: 'fp', w: 0, v, rank, tieCount, avg, delta, lift, tier, score,
          offKey: null, offWindow: null, offValue: null, offRank: null, offStrong: false,
          sample: null, small: false, ...(adj ? {adj} : {})});
      }
      points.set(p, table);
    }
    const ratingFor = (team, opponent, pos) => {
      const rating = points.get(group(pos))?.get(opponent);
      return rating ? {...rating, opp: team} : null;
    };
    ratingFor.unrated = groups.filter(p => !points.has(p));
    return ratingFor;
  }

  function weeklyPicks(games) {
    const picks = new Map();
    for (const game of games) {
      if (!game.metric) continue;
      const weekday = new Date(game.date + 'T00:00:00Z').getUTCDay();
      const monday = shift(game.date, -((weekday + 6) % 7));
      const pick = picks.get(monday);
      if (!pick || worth(game.metric) > worth(pick.metric)) picks.set(monday, game);
    }
    return [...picks.values()];
  }

  function compare(a, b) {
    if(a.individual&&b.individual){
      return (b.best?.projection.value??-Infinity)-(a.best?.projection.value??-Infinity)||
        a.player.name.localeCompare(b.player.name);
    }
    return b.score - a.score || a.tough - b.tough || a.unrated - b.unrated
      || (a.best?.date || '').localeCompare(b.best?.date || '')
      || a.player.team.localeCompare(b.player.team) || order.indexOf(a.player.pos) - order.indexOf(b.player.pos);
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
      const individual=!!(forecast&&player.name&&key==='fp'&&config.weights&&
        (data.playerForm||data.calendarSource||config.leagueRules||config.localOverride));
      const games = (schedule.get(team) || []).map(game => {
        const base = matchup(team, game.opp, pos);
        const metrics = points ? {...base, fp: points(team, game.opp, pos)} : base;
        const metric = selected ? metrics[key] : null;
        return {...game, metric, metrics, counted: !weekly,
          ...(individual?{projection:forecast(player,game,config)}:{})};
      });
      if(individual){
        const eligible=games.filter(g=>Number.isFinite(g.projection.value));
        const ordered=[...eligible].sort((a,b)=>b.projection.value-a.projection.value||a.date.localeCompare(b.date));
        const leaders=new Map();
        for(const g of ordered){
          const monday=shift(g.date,-((new Date(g.date+'T00:00:00Z').getUTCDay()+6)%7));
          if(!leaders.has(monday))leaders.set(monday,g);
        }
        const countedGames=weekly?eligible.filter(g=>[...leaders.values()].includes(g)):eligible;
        for(const g of games)g.counted=countedGames.includes(g);
        const count=t=>countedGames.filter(g=>g.metric?.tier===t).length;
        return {player,games,countedGames,individual,best:ordered[0]??null,targets:count('Target'),watches:count('Watch'),
          neutral:count('Neutral'),tough:count('Tough'),unrated:games.length-eligible.length,score:ordered[0]?.projection.value??-1};
      }
      const countedGames = weekly ? weeklyPicks(games) : games;
      if (weekly) {
        const monday = g=>shift(g.date,-((new Date(g.date+'T00:00:00Z').getUTCDay()+6)%7));
        for (const lead of countedGames) {
          const next = games.filter(g=>g!==lead&&g.metric&&monday(g)===monday(lead))
            .sort((a,b)=>worth(b.metric)-worth(a.metric))[0];
          const call = next && lead.metric.adj && model.call(group(pos), key==='fp' ? config.weights : key, lead.opp, next.opp);
          if (call) lead.call = {...call, next};
          else if (next) {
            const gap = Math.abs(lead.metric.v-next.metric.v);
            if (gap<=closeGap(key,config.weights)+1e-8) lead.closeCall=gap<1e-8?'Tied':'Close call';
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
      .filter(p => teams.has(p?.team) && group(p.pos))
      .map(evaluate).sort(compare);
    const streamers = [];
    if (!config?.rosterOnly) {
      // Other roles use the same dates, stat and weights. Only the manually
      // selected position affects the calendar, totals and roster ordering.
      // Positions of one group share their numbers, so they make one role.
      for (const row of rows) {
        if(row.individual)continue;
        const p = row.player, listed = Array.isArray(p.positions) ? p.positions.filter(group) : [];
        const shared = [...new Set(listed.map(group))].map(g => listed.filter(pos => group(pos) === g));
        if (shared.length < 2) continue;
        row.rolePicks = shared.map(positions => {
          const pos = positions.includes(p.pos) ? p.pos : positions[0];
          return {pos, positions, best: pos === p.pos ? row.best : evaluate({...p, pos}).best};
        });
      }
      for (const team of schedule.keys()) {
        for (const pos of groups) {
          const row = evaluate({team, pos, id: team + '-' + pos, name: ''});
          if (row.targets || row.watches) streamers.push(row);
        }
      }
    }
    return {dates, truncated: !span || dates.length < span, rows, streamers: streamers.sort(compare),
      ...(fullWeek ? {weekStart: shift(start, 0), weekEnd: shift(start, 6)} : {}),
      unratedPositions: points?.unrated ?? []};
  }

  // Changes in the marker are meaningful only when both formats count one
  // game. Use the same Monday–Sunday span even from the rolling calendar.
  function previewWeek(roster, date, current, draft) {
    if (!current?.weekly || !draft?.weekly || !current.weights || !draft.weights) return null;
    const week = format => plan(roster, date, 7, 'fp', {...format,weekly:true, fullWeek:true, rosterOnly:true,clock:current.clock});
    const before = week(current), after = week(draft);
    // Reweighting can reorder players. Their roster objects stay the same.
    const original = new Map(before.rows.map(row => [row.player, row]));
    const changes = [], unrated = new Set();
    let checked = 0;
    for (const {player, best:next, games} of after.rows) {
      if (!games.length) continue;
      const row = original.get(player), prior = row.best;
      if (!prior || !next) { unrated.add(group(player.pos)); continue; }
      checked++;
      if (prior.date === next.date) continue;
      if(next.projection){
        changes.push({player,prior,next,driver:null,projection:true});
        continue;
      }
      // The shift in the margin, not the largest term of the new score,
      // explains a switch. A stiffer turnover penalty can favor fewer TOV.
      const allowed = (g, k) => scout.value(g.opp, k, 0, player.pos);
      const drivers = [];
      for (const k of [...categories, 'tov']) {
        const change = draft.weights[k] - current.weights[k];
        if (!change) continue;
        const shift = change * (next.metric.adj ? model.between(group(player.pos), k, next.opp, prior.opp) : allowed(next, k) - allowed(prior, k));
        if (shift > 0) drivers.push({k, shift});
      }
      drivers.sort((a,b) => b.shift - a.shift);
      // With the model on, picks go by label before size, so a changed label is the reason.
      const labels = [prior, next].map(({date, opp}) => [opp, ...[row.games, games].map(list => list.find(g => g.date === date).metric.tier)]);
      const [a, b] = labels, relabeled = next.metric.adj && !model.picks && (a[1] !== b[1] || a[2] !== b[2]);
      changes.push({player, prior, next, driver:drivers[0], ...(relabeled ? {labels:labels.filter(([, from, to]) => from !== to)} : {})});
    }
    const {dates, weekStart, weekEnd, truncated} = after;
    return {dates, weekStart, weekEnd, truncated, checked, unrated:[...unrated], changes};
  }
  return {plan, previewWeek};
}

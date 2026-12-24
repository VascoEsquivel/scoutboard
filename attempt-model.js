// Both replays use the same season of completed games. The original attempts
// test also accepts attempts-only logs.
function threePointDates(games, needMakes = false) {
  if (!Array.isArray(games) || !games.length) return null;
  const byDate = new Map(), ids = new Set();
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const valid = line => count(line?.pa) && (!needMakes || (count(line.pm) && line.pm <= line.pa));
  for (const game of games) {
    if (!game?.id || !(typeof game.id === 'string' || Number.isSafeInteger(game.id)) ||
        ids.has(String(game.id)) || typeof game.away !== 'string' || typeof game.home !== 'string' ||
        !game.away || !game.home || game.away === game.home ||
        !valid(game.a) || !valid(game.h) || typeof game.date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(game.date) ||
        !Number.isFinite(Date.parse(game.date)) ||
        new Date(game.date).toISOString().slice(0,10) !== game.date) return null;
    ids.add(String(game.id));
    if (!byDate.has(game.date)) byDate.set(game.date, []);
    byDate.get(game.date).push(game);
  }
  return [...byDate.keys()].sort().map(date => [date, byDate.get(date)]);
}

// Original daily comparison, retained for reproducing the first experiment.
function evaluateAttempts(games) {
  const minimum = 8, priorWeight = 10;
  const dates = threePointDates(games);
  if (!dates) return null;
  const teams = new Map();
  function stats(code) {
    if (!teams.has(code)) teams.set(code, {played:0, attempts:0, concededResidual:0, residualCount:0});
    return teams.get(code);
  }
  let firstDate, lastDate, days = 0, wins = 0, ties = 0, losses = 0;
  let errorBaseline = 0, errorAdjusted = 0;
  for (const [date, gamesOnDate] of dates) {
    const updates = [];
    function score(offense, defense, actual) {
      const baseline = offense.played >= minimum ? offense.attempts / offense.played : null;
      const residual = baseline === null ? null : actual - baseline;
      updates.push({offense, defense, actual, residual});
      if (residual === null || defense.played < minimum) return;

      // Each prior opponent is compared with its own mean entering that game.
      // Ten zero residuals shrink the estimated defensive effect toward zero.
      const adjustment = defense.concededResidual / (defense.residualCount + priorWeight);
      const before = Math.abs(residual), after = Math.abs(residual - adjustment);
      errorBaseline += before;
      errorAdjusted += after;
      if (Math.abs(before - after) < 1e-10) ties++;
      else if (after < before) wins++;
      else losses++;
      if (lastDate !== date) days++;
      firstDate ??= date;
      lastDate = date;
    }
    for (const {away,home,a,h} of gamesOnDate) {
      score(stats(away), stats(home), a.pa);
      score(stats(home), stats(away), h.pa);
    }
    // Neither the baseline nor any defensive residual sees another game
    // on the same date. Freeze residuals at their original pregame baselines.
    for (const {offense,defense,actual,residual} of updates) {
      offense.played++;
      offense.attempts += actual;
      if (residual !== null) {
        defense.concededResidual += residual;
        defense.residualCount++;
      }
    }
  }
  const samples = wins + ties + losses;
  if (!samples) return null;
  return {samples, firstDate, lastDate, maeBaseline:errorBaseline/samples,
    maeAdjusted:errorAdjusted/samples, wins, ties, losses, days};
}

// Hold out Monday-Sunday blocks. Week one includes the season opener. Use
// the first six weeks solely to build history. All weights are fixed, never
// chosen by inspecting the errors of a test week.
function threePointHoldouts(games) {
  const dates = threePointDates(games, true);
  if (!dates) return null;
  const weeks = new Map(), lastPlayed = new Map();
  for (const [date, slate] of dates) {
    // These are Eastern calendar labels. UTC arithmetic avoids DST shifts.
    const day = Date.parse(date) / 86400000;
    const monday = day - (new Date(date).getUTCDay() + 6) % 7;
    if (!weeks.has(monday)) weeks.set(monday, []);
    const onConsecutiveDays = code => lastPlayed.get(code) === day - 1;
    for (const {away,home,a,h} of slate.sort((x,y) => x.away.localeCompare(y.away))) {
      if (lastPlayed.get(away) === day || lastPlayed.get(home) === day) return null;
      for (const [off,def,actual] of [[away,home,a],[home,away,h]]) {
        const bucket = [off === home, onConsecutiveDays(off), onConsecutiveDays(def)].join('/');
        weeks.get(monday).push({date,monday,off,def,bucket,actual});
      }
      lastPlayed.set(away, day);
      lastPlayed.set(home, day);
    }
  }

  const testStart = weeks.keys().next().value + 6 * 7;
  const teams = new Map(), contexts = new Map(), heldOut = [];
  const league = {pa:0, pm:0, n:0};
  const empty = () => ({n:0, pa:0, pm:0, shots:0});
  function team(code) {
    if (!teams.has(code)) teams.set(code, {n:0, pa:0, pm:0, defense:empty()});
    return teams.get(code);
  }
  function comparison(bucket, opponent) {
    // A previous matchup with this defense contributes to its adjustment
    // only. Never also count it in the schedule comparison group.
    const total = empty();
    for (const [def, group] of contexts.get(bucket) || []) {
      if (def === opponent) continue;
      for (const key of ['n','pa','pm','shots']) total[key] += group[key];
    }
    return total;
  }
  function estimate(pa, rate) {
    pa = Math.max(0, pa);
    rate = Math.min(1, Math.max(0, rate));
    return {pa, rate, pm:pa * rate};
  }
  function adjust(base, residual) {
    // Ten average team games of zero effect for both volume and accuracy.
    const shrinkShots = 10 * league.pa / league.n;
    return estimate(base.pa + residual.pa / (residual.n + 10),
      base.rate + residual.pm / (residual.shots + shrinkShots));
  }
  function learn(residual, prediction, actual) {
    residual.n++;
    residual.pa += actual.pa - prediction.pa;
    // Actual attempts enter the conversion residual only *after* scoring.
    // This keeps errors in volume out of the shooting adjustment.
    residual.shots += actual.pa;
    residual.pm += actual.pm - actual.pa * prediction.rate;
  }
  for (const [monday, rows] of weeks) {
    for (const row of rows) {
      const off = team(row.off), def = team(row.def);
      if (off.n < 8 || def.n < 8 || league.pa <= Math.max(off.pa, def.pa)) continue;
      // The offense gets 80 prior attempts at other teams' pooled rate.
      const prior = (league.pm - off.pm) / (league.pa - off.pa);
      row.offense = estimate(off.pa / off.n, (off.pm + 80 * prior) / (off.pa + 80));
      row.context = adjust(row.offense, comparison(row.bucket, row.def));
      row.opponent = adjust(row.context, def.defense);
      if (monday >= testStart) heldOut.push(row);
    }
    // No outcome, including one from an earlier day in this block, reaches
    // any prediction above. Only the schedule informed back-to-back flags.
    for (const {off,def,bucket,actual,offense,context} of rows) {
      for (const totals of [league, team(off)]) {
        totals.n++;
        totals.pa += actual.pa;
        totals.pm += actual.pm;
      }
      if (!offense) continue;
      if (!contexts.has(bucket)) contexts.set(bucket, new Map());
      const pool = contexts.get(bucket);
      if (!pool.has(def)) pool.set(def, empty());
      learn(pool.get(def), offense, actual);
      learn(team(def).defense, context, actual);
    }
  }
  return heldOut;
}

function evaluateThreePointReplay(games) {
  const rows = threePointHoldouts(games);
  if (!rows?.length) return null;
  function summary(stat) {
    const score = {offense:0, context:0, opponent:0, wins:0, ties:0, losses:0};
    for (const row of rows) {
      const error = key => Math.abs(row.actual[stat] - row[key][stat]);
      const delta = error('opponent') - error('context');
      for (const key of ['offense','context','opponent']) score[key] += error(key);
      if (Math.abs(delta) < 1e-10) score.ties++;
      else if (delta < 0) score.wins++;
      else score.losses++;
    }
    for (const key of ['offense','context','opponent']) score[key] /= rows.length;
    return score;
  }
  // Change only the shooting rate. Both versions use identical predicted
  // volume, including any opponent effect on attempts.
  const volumeOnly = rows.reduce((s,row) =>
    s + Math.abs(row.actual.pm - row.opponent.pa * row.context.rate), 0) / rows.length;
  return {samples:rows.length, weeks:new Set(rows.map(r=>r.monday)).size,
    firstDate:rows[0].date, lastDate:rows.at(-1).date,
    pa:summary('pa'), pm:summary('pm'), volumeOnly};
}

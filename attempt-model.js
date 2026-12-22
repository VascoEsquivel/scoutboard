// Walk forward through one season of completed games. These fixed choices
// belong to the evaluation design and do not depend on the errors observed.
function evaluateAttempts(games) {
  const minimum = 8, priorWeight = 10;
  if (!Array.isArray(games) || !games.length) return null;
  const byDate = new Map(), ids = new Set();
  const attempts = n => Number.isSafeInteger(n) && n >= 0;
  for (const game of games) {
    if (!game?.id || ids.has(game.id) || !game.away || !game.home || game.away === game.home ||
        !attempts(game.a?.pa) || !attempts(game.h?.pa) || !/^\d{4}-\d\d-\d\d$/.test(game.date)) return null;
    ids.add(game.id);
    if (!byDate.has(game.date)) byDate.set(game.date, []);
    byDate.get(game.date).push(game);
  }

  const teams = new Map();
  function stats(code) {
    if (!teams.has(code)) teams.set(code, {played:0, attempts:0, concededResidual:0, residualCount:0});
    return teams.get(code);
  }
  let firstDate, lastDate, days = 0, wins = 0, ties = 0, losses = 0;
  let errorBaseline = 0, errorAdjusted = 0;
  for (const date of [...byDate.keys()].sort()) {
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
    for (const {away,home,a,h} of byDate.get(date)) {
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

const stats = new Set(['att','cmp','pass','passTD','car','rush','tgt','rec','yds']);
const yards = new Set(['pass','rush','yds']);
const hour = 3600000;
const time = value => typeof value === 'string' ? Date.parse(value) : NaN;

function uniqueGames(data) {
  const games = new Map();
  for (const game of data.games ?? []) {
    if (game?.id) games.set(game.id, games.has(game.id) ? null : game);
  }
  return games;
}

function matches(game, pick) {
  return game && game.away && game.home && game.away !== game.home &&
    [game.away, game.home].includes(pick?.team) &&
    typeof pick.id === 'string' && pick.id.trim() &&
    stats.has(pick.stat) && Number.isFinite(pick.line);
}

// Only the last six hours before kickoff. The injury source must also be
// recent at kickoff. The current feed cannot certify Week 18 starter usage.
export function captureNFL(data, analysis, previous = {}, now) {
  const records = structuredClone(previous);
  const cut = time(data.asOf), injury = time(data.injury?.at);
  const screen = time(data.screenedAt ?? data.asOf);
  const listed = data.injury?.listed;
  if (data.season !== 2026 || !(cut <= screen && screen <= +now && +now - screen < hour && +now - cut < 24*hour) ||
      !(injury <= +now) || !listed || typeof listed !== 'object' || Array.isArray(listed)) return records;

  for (const [id, game] of uniqueGames(data)) {
    if (game?.timeTBD || game?.status !== 'scheduled' || Object.hasOwn(records, id)) continue;
    const kick = time(game.kick);
    if (!(kick > +now && kick - +now <= 6 * hour && kick - injury <= 6 * hour)) continue;
    if (!Number.isInteger(game.week) || game.week < 1 ||
        !(game.phase === 'POST' || (game.phase === 'REG' && game.week < 18))) continue;
    const pick = analysis?.[id]?.pick;
    if (!matches(game, pick) || !Number.isFinite(pick.x) ||
        (Object.hasOwn(listed, pick.id) && !/^(active|available|cleared)$/i.test(listed[pick.id]))) continue;
    records[id] = {
      ...structuredClone(pick), gameId:id, kick:game.kick, at:now.toISOString(), cut:data.asOf,
      injuryAt:data.injury.at, boxAsOf:data.boxAsOf ?? null, gameSeason:data.season, week:game.week, phase:game.phase,
      away:game.away, home:game.home, version:'nfl-1', result:'Ungraded', value:null
    };
  }
  return records;
}

// The ingestion layer certifies final boxes and reconciles totals. Never
// infer participation from team totals or substitute net for gross passing.
function outcome(data, game, pick) {
  if (!matches(game, pick) || game.timeTBD || game.status !== 'final' || game.id !== pick.gameId ||
      data.season !== 2026 || time(game.kick) !== time(pick.kick) ||
      !(time(pick.cut) <= time(pick.at) && time(pick.at) < time(game.kick)) ||
      (pick.gameSeason != null && pick.gameSeason !== data.season) ||
      ['home','away','week','phase'].some(k => pick[k] != null && pick[k] !== game[k])) return;

  const [box, other] = pick.team === game.away ? [game.a, game.h] : [game.h, game.a];
  for (const side of [box, other]) {
    if (!Array.isArray(side?.players) || !Number.isInteger(side.pts) || side.pts < 0 ||
        !Number.isInteger(side.yards) || !Array.isArray(side.inactive ?? [])) return;
  }
  const player = p => p?.id === pick.id;
  if (other.players.some(player) || other.inactive?.includes(pick.id)) return;
  const rows = box.players.filter(player);
  if (box.inactive?.includes(pick.id)) return rows.length ? undefined : {result:'Void', value:null};
  if (rows.length !== 1) return;
  const value = rows[0][pick.stat];
  if (!Number.isSafeInteger(value) || (value < 0 && !yards.has(pick.stat))) return;
  return {result:value > pick.line ? 'Win' : value < pick.line ? 'Loss' : 'Push', value};
}

export function gradeNFL(data, records = {}) {
  const games = uniqueGames(data);
  const updated = structuredClone(records);
  for (const [id, pick] of Object.entries(updated)) {
    if (!games.has(id)) continue; // Partial refresh, retain other archived weeks.
    const grade = pick.gameId === id && outcome(data, games.get(id), pick);
    Object.assign(pick, grade || {result:'Ungraded', value:null});
  }
  return updated;
}

const ids = {
  SEA:26, NE:17, LAR:14, SF:25, CIN:4, TB:27, DET:8, NO:18, TEN:10, NYJ:20,
  IND:11, BAL:33, PIT:23, ATL:1, CAR:29, CHI:3, JAX:30, CLE:5, HOU:34, BUF:2,
  LV:13, MIA:15, MIN:16, GB:9, PHI:21, WSH:28, LAC:24, ARI:22, NYG:19, DAL:6,
  KC:12, DEN:7
}
function check(ok, label) {
  if (!ok) throw new Error('Invalid NFL box: ' + label)
}
function integer(v, signed = false) {
  check(['number','string'].includes(typeof v) && /^-?\d+$/.test(v) &&
    Number.isSafeInteger(+v) && (signed || +v >= 0), 'integer ' + v)
  return +v
}
function pair(v, sep) {
  const parts = String(v).split(sep)
  check(parts.length === 2, 'pair')
  return parts.map(n => integer(n))
}
function one(list, predicate, label) {
  const matches = list.filter(predicate)
  check(matches.length === 1, label)
  return matches[0]
}
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0)

export function parseBox(g, raw, positions = {}) {
  const { header, boxscore } = raw
  const [game] = header.competitions
  check(header.competitions.length === 1 && /^\d+$/.test(g.id) &&
    header.id === g.id && game.id === g.id && header.league?.slug === 'nfl' &&
    header.season.year === 2026 && header.week === g.week &&
    (g.phase === 'REG' ? header.season.type === 2 : g.phase === 'POST' && header.season.type === 3) &&
    Date.parse(game.date) === Date.parse(g.kick), 'event')
  const status = game.status.type
  check(status.name === 'STATUS_FINAL' && status.completed === true && status.state === 'post', 'status')
  check(g.away !== g.home && [game.competitors, boxscore.teams, boxscore.players]
    .every(list => list.length === 2), 'teams')
  const seen = new Set()
  function side(which) {
    const code = g[which]
    const match = row => Object.hasOwn(ids, code) && row.team.abbreviation === code &&
      row.team.id === String(ids[code]) && (!row.homeAway || row.homeAway === which)
    const opponent = one(game.competitors, row => match(row) && row.homeAway === which &&
      (!row.id || row.id === row.team.id), which)
    const pts = integer(opponent.score)
    check(opponent.linescores.length >= 4 &&
      opponent.linescores.reduce((n, q) => n + integer(q.displayValue), 0) === pts, 'score')
    const team = one(boxscore.teams, match, code).statistics
    const stat = key => one(team, row => row.name === key, key).displayValue
    const yards = integer(stat('totalYards'), true)
    const net = integer(stat('netPassingYards'), true)
    const rush = integer(stat('rushingYards'), true)
    const car = integer(stat('rushingAttempts'))
    const [cmp, att] = pair(stat('completionAttempts'), '/')
    const [sacks, lost] = pair(stat('sacksYardsLost'), '-')
    check(net + rush === yards && att + car + sacks === integer(stat('totalOffensivePlays')), 'offense')

    const groups = one(boxscore.players, match, code).statistics
    const roster = new Map()
    for (const category of ['passing','rushing','receiving']) {
      const group = one(groups, row => row.name === category, category)
      function read(values) {
        check(values.length === group.keys.length, category + ' columns')
        const get = key => {
          const i = group.keys.indexOf(key)
          check(i >= 0 && i === group.keys.lastIndexOf(key), key)
          return values[i]
        }
        if (category === 'passing') {
          const [cmp, att] = pair(get('completions/passingAttempts'), '/')
          const passTD = integer(get('passingTouchdowns'))
          check(passTD <= cmp && cmp <= att, 'completions')
          const [taken, loss] = pair(get('sacks-sackYardsLost'), '-')
          return {cmp, att, pass:integer(get('passingYards'), true), passTD, taken, loss}
        }
        if (category === 'rushing') return {
          car:integer(get('rushingAttempts')), rush:integer(get('rushingYards'), true)
        }
        return {rec:integer(get('receptions')), yds:integer(get('receivingYards'), true),
          tgt:integer(get('receivingTargets')), receivingTD:integer(get('receivingTouchdowns'))}
      }
      const total = read(group.totals)
      const rows = group.athletes.map(({athlete, stats, didNotPlay}) => {
        const {id, displayName:name, position} = athlete
        check(typeof id === 'string' && /^[1-9]\d*$/.test(id) && !seen.has(id) &&
          typeof name === 'string' && name.trim() && !didNotPlay, 'player')
        const role = position?.abbreviation || (typeof position === 'string' && position) || positions[id]
        const pos = ['QB','RB','WR','TE'].includes(role) ? role : 'OTHER'
        // No entry in a category is not proof of a zero or an inactive designation.
        const p = roster.get(id) ?? {id,name,pos,att:null,cmp:null,pass:null,passTD:null,
          car:null,rush:null,tgt:null,rec:null,yds:null}
        const row = read(stats)
        check(p.name === name && p[Object.keys(row)[0]] === null, 'duplicate or conflicting athlete')
        if (p.pos === 'OTHER') p.pos = pos
        const {receivingTD, taken, loss, ...fields} = row
        roster.set(id, Object.assign(p, fields))
        return row
      })
      // ESPN's passing totals are net of sacks, unlike individual passers.
      for (const key of Object.keys(total)) {
        check(sum(rows, key) === total[key] + (key === 'pass' ? lost : 0), category + ' ' + key)
      }
      if (category === 'passing') check(total.cmp === cmp && total.att === att && total.pass === net &&
        total.taken === sacks && total.loss === lost, 'passing')
      if (category === 'rushing') check(total.car === car && total.rush === rush, 'rushing')
      if (category === 'receiving') check(total.rec === cmp && total.yds === net + lost &&
        total.receivingTD === sum([...roster.values()], 'passTD'), 'receiving')
    }
    for (const id of roster.keys()) seen.add(id)
    return {pts, yards, players:[...roster.values()]}
  }
  return {a:side('away'), h:side('home')}
}

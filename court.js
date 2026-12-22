// The selected team supplies the positions. The other team supplies every allowance.
function createCourtBoard(host, data, scout, {logos = {}, onDate} = {}) {
  const positions = {PG: 'Point guards', SG: 'Shooting guards', SF: 'Small forwards', PF: 'Power forwards', C: 'Centers'};
  const metrics = {
    fp: ['FP', 'Fantasy points'], ast: ['AST', 'Assists'], pts: ['PTS', 'Points'],
    reb: ['REB', 'Rebounds'], pm: ['3PM', 'Made threes'], stl: ['STL', 'Steals'], blk: ['BLK', 'Blocks']
  };
  const stats = Object.keys(metrics).slice(1);
  const roles = Object.keys(positions);
  const teams = Object.keys(data.teams).sort((a, b) => data.teams[a][0].localeCompare(data.teams[b][0]));
  const schedule = Object.keys(data.games).filter(d => Array.isArray(data.games[d])).sort();
  const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const name = id => esc(data.teams[id][0]);
  const mark = id => logos[id] ? `<img alt="" src="${esc(logos[id])}" draggable="false">` : '';
  const shift = (d, i) => new Date(Date.parse(d + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10);
  const calendar = options => {
    const f = new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', ...options});
    return d => f.format(new Date(d + 'T00:00:00Z'));
  };
  const day = calendar({weekday:'short'}), monthDay = calendar({month:'short', day:'numeric'});
  const dateLabel = d => `${day(d)}, ${monthDay(d)}`;
  const tip = t => {
    if (!/^\d\d:\d\d$/.test(t)) return 'Time TBD';
    const [h, m] = t.split(':').map(Number);
    return `${h % 12 || 12}${m ? t.slice(2) : ''} ${h < 12 ? 'AM' : 'PM'} ET`;
  };
  const vs = game => `${game.home ? 'vs' : '@'} ${game.opp}`;
  const tone = m => !m || Math.abs(m.lift) < .05 ? '' : m.lift > 0 ? 'ct-more' : 'ct-less';
  const pct = m => {
    if (!m) return '—';
    const x = +m.lift.toFixed(1);
    if (!x) return m.lift ? '≈0%' : '0%';
    return (x > 0 ? '+' : '−') + (Math.abs(x) >= 1000 ? Math.abs(x).toExponential(0) : Math.abs(x)) + '%';
  };
  const amount = (n, k) => n.toFixed(k === 'fp' ? 2 : 1);
  const small = n => n < .005 ? 'under 0.01' : Math.abs(n).toFixed(2);
  const matchupDate = game => `${day(game.date)} ${vs(game)}`;
  let team, role, date, scoring, game, planner, live;
  let selected = 'fp', body = host;

  // Decompose the signed difference. Fewer turnovers can add points, more can cost points.
  function drivers(first, second) {
    const changes = [];
    for (const key of [...stats, 'tov']) {
      const weight = scoring.weights?.[key];
      if (!weight) continue;
      const value = scout.value(first.opp, key, 0, role);
      const base = second ? scout.value(second.opp, key, 0, role) : scout.mean(key, 0, role);
      if (!Number.isFinite(value) || !Number.isFinite(base)) return [];
      const delta = +(weight * (value - base)).toFixed(9);
      if (Math.abs(delta) < .005) continue;
      const label = key === 'tov' ? 'turnovers' : metrics[key][1].toLowerCase();
      changes.push({delta, text: `${value > base ? 'More' : 'Fewer'} ${label} ${delta > 0 ? 'add' : 'cost'} ${small(Math.abs(delta))} FP`});
    }
    return changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  }

  function context(metric) {
    if (!metric) return 'A rating needs all 30 defenses and a positive league average for this position.';
    if (metric.k === 'fp') {
      const parts = drivers(game);
      const offset = parts.find(x => x.delta * parts[0].delta < 0);
      if (parts.length) return `${parts[0].text}${offset ? ' while ' + offset.text.replace(/^./, c => c.toLowerCase()) : ''} vs. the NBA average.`;
    }
    const word = metric.k === 'fp' ? 'FP' : metrics[metric.k][1].toLowerCase();
    const baseline = `${positions[role]} average ${amount(metric.v, metric.k)} ${word} per game against ${game.opp}.`;
    const other = game.metrics.fp;
    return baseline + (other && other.lift * metric.lift < 0 && tone(other)
      ? ` Their FP total is ${Math.abs(other.lift).toFixed(1)}% ${other.lift > 0 ? 'above' : 'below'} average.` : '');
  }

  function controls(key) {
    const options = teams.map(id => `<option value="${id}"${team === id ? ' selected' : ''}>${name(id)}</option>`).join('');
    const opponent = game ? `<span class="ct-opponent">${game.home ? 'vs' : '@'} ${mark(game.opp)}<b>${game.opp}</b></span>
      <button type="button" data-court="flip" aria-label="Switch sides to scout ${name(game.opp)}" title="Scout ${name(game.opp)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h17l-4-4M21 17H4l4 4"/></svg><span>Switch sides</span>
      </button>` : '';
    const filters = Object.entries(metrics).map(([k, [abbr, title]]) => {
      const disabled = k === 'fp' && !scoring.weights;
      const label = disabled ? 'Choose a points format in Fantasy to enable FP' : title;
      return `<button type="button" data-court="metric-${k}" aria-pressed="${k === key}" title="${label}" aria-label="${abbr}, ${label}"${disabled ? ' disabled' : ''}>
        <span>${k === 'pm' || k === 'fp' ? abbr : title}</span><span>${abbr}</span></button>`;
    }).join('');
    return `<div class="ct-controls"><div class="ct-match">
      <label>${mark(team)}<select data-court="team" aria-label="Team to scout">${options}</select>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></label>
      ${opponent}</div><div class="ct-metrics" role="group" aria-label="Compare by stat">${filters}</div></div>`;
  }

  // The floor is decorative. Buttons remain native HTML for keyboard focus and text zoom.
  function floor(rows, key) {
    const spots = roles.map(p => {
      const metric = rows[p].find(g => g.date === game.date)?.metrics[key];
      const label = `${p}, ${positions[p]} · ${metrics[key][0]} · ${metric ? pct(metric) + ' vs. position average' : 'unrated'}`;
      return `<button type="button" data-court="role-${p}" class="${tone(metric)}" aria-pressed="${p === role}" aria-label="${label}">
        <span>${p}</span><b>${pct(metric)}</b></button>`;
    }).join('');
    return `<div class="ct-map">
      <div class="ct-floor" role="group" aria-label="Select a ${team} position against ${game.opp} for ${metrics[key][1].toLowerCase()}">
        <svg viewBox="0 0 600 420" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" preserveAspectRatio="none">
          <defs>
            <pattern id="ct-planks" width="72" height="150" patternUnits="userSpaceOnUse" stroke-width=".6">
              <path d="M0 0v150M18 0v150M36 0v150M54 0v150M0 30h18M18 108h18M36 60h18M54 11h18" opacity=".12"/>
              <path d="M0 0h18v150H0zM36 0h18v150H36z" fill="white" stroke="none" opacity=".023"/>
            </pattern>
          </defs>
          <rect width="600" height="420" stroke="none" fill="url(#ct-planks)"/>
          <path d="M19 17H581V403H19Z" stroke-width="2.4"/>
          <path d="M53 17V152A261 261 0 0 0 547 152V17" stroke-width="2.4"/>
          <path d="M210 17V204H390V17" class="ct-lane"/>
          <path d="M232 204a68 68 0 0 0 136 0"/>
          <path d="M232 204a68 68 0 0 1 136 0" stroke-dasharray="12 9"/>
          <path d="M256 57v12a44 44 0 0 0 88 0V57M203 84h7m-7 29h7m-7 28h7m-7 28h7M390 84h7m-7 29h7m-7 28h7m-7 28h7"/>
          <path d="M19 268h15M566 268h15M233 403a67 67 0 0 1 134 0M278 403a22 22 0 0 1 44 0"/>
          <path d="M266 55h68M300 55v6" stroke="#f1f1ee" stroke-width="4"/>
          <circle cx="300" cy="69" r="9" stroke="#ff8a56" stroke-width="3"/>
        </svg>
        ${mark(team)}${spots}
      </div>
      <p class="ct-key"><span class="ct-more">+ More allowed</span><span class="ct-less">− Less allowed</span><span>vs. each position’s NBA average</span></p>
    </div>`;
  }

  function detail(key) {
    const m = game.metrics[key], abbr = metrics[key][0];
    const scale = Math.max(10, ...stats.map(k => Math.abs(game.metrics[k]?.lift || 0)));
    const lines = stats.map(k => {
      const stat = game.metrics[k];
      const width = stat ? (50 * Math.abs(stat.lift) / scale).toFixed(3) : 0;
      return `<tr${key === k ? ' class="ct-selected"' : ''}>
        <th scope="row">${metrics[k][1]}</th>
        <td>${stat ? amount(stat.v, k) : '—'}</td><td>${stat ? stat.avg.toFixed(2) : '—'}</td>
        <td class="${tone(stat)}"><div><span aria-hidden="true"><i style="width:${width}%"></i></span>${pct(stat)}</div></td>
      </tr>`;
    }).join('');
    return `<article class="ct-detail">
      <div class="ct-title"><div><p>${dateLabel(game.date)} · ${tip(game.time)}</p>
        <h2>${team} ${positions[role].toLowerCase()} ${vs(game)}</h2></div>
        <strong class="${tone(m)}">${pct(m)}</strong></div>
      <div class="ct-numbers">
        <div><b>${m ? amount(m.v, key) : '—'}</b><span>${abbr} vs ${game.opp}</span></div>
        <div><b>${m ? m.avg.toFixed(2) : '—'}</b><span>NBA average</span></div>
        <div><b>${m ? '#' + m.rank : '—'}</b><span>${game.opp} rank</span></div>
      </div>
      <p class="ct-context">${context(m)}</p>
      <table aria-label="${positions[role]} against ${name(game.opp)} compared with all 30 defenses">
        <thead><tr><th scope="col">Per game</th><th scope="col">vs ${game.opp}</th><th scope="col">NBA</th><th scope="col">vs. average</th></tr></thead>
        <tbody>${lines}</tbody>
      </table>
    </article>`;
  }

  function comparison(rated, leaders, key) {
    const abbr = metrics[key][0];
    if (!rated.length) return `No ${abbr} ratings for the games shown.`;
    if (rated.length === 1) return `Only one rated game shown for ${team} ${positions[role].toLowerCase()}.`;
    const best = leaders[0];
    if (leaders.length > 1) {
      return `<b>Tied for most ${abbr} allowed</b> ${leaders.map(matchupDate).join(' · ')} at ${amount(best.metrics[key].v, key)} ${abbr} per game.`;
    }
    const rival = game !== best && game.metrics[key] ? game : rated[1];
    const gap = best.metrics[key].v - rival.metrics[key].v;
    if (gap <= positionPrecision(key,scoring.weights) + 1e-8) {
      return `<b>Close call</b> ${matchupDate(best)} and ${matchupDate(rival)} differ by ${gap < .005 ? 'less than 0.01' : gap.toFixed(2)} ${abbr}. The gap is within the rounding of the position totals.`;
    }
    const driver = key === 'fp' && gap >= .005 ? drivers(best, rival).find(x => x.delta > 0) : null;
    const below = best.metrics[key].lift <= 0 ? ' All rated games are at or below average.' : '';
    return `<b>Most ${abbr} allowed · ${matchupDate(best)}</b> ${positions[role]} average ${small(gap)} more ${abbr} against ${best.opp} than against ${rival.opp} (${day(rival.date)}).${driver ? ' ' + driver.text + '.' : ''}${below}`;
  }

  function week(plan, games, key) {
    const rated = games.filter(g => g.metrics[key]).sort((a, b) => b.metrics[key].v - a.metrics[key].v);
    const leaders = rated.filter(g => g.metrics[key].v === rated[0].metrics[key].v);
    const dates = Array.from({length: 7}, (_, i) => shift(plan.weekStart, i));
    const days = dates.map(d => {
      const g = games.find(x => x.date === d);
      const label = `<span>${day(d)} <b>${+d.slice(-2)}</b></span>`;
      if (!g) {
        const known = plan.dates.includes(d);
        return `<div class="${known ? 'ct-off' : 'ct-unknown'}">${label}<span>${known ? 'Off' : 'No data'}</span></div>`;
      }
      const metric = g.metrics[key], best = leaders.includes(g) && rated.length > 1;
      const title = `${dateLabel(d)} · ${team} ${vs(g)} · ${tip(g.time)} · ${role} ${metrics[key][0]} ${metric ? pct(metric) : 'unrated'}${best ? ' · Highest allowance shown' : ''}`;
      return `<button type="button" data-court="date-${d}" aria-pressed="${g === game}" title="${title}" aria-label="${title}">
        ${label}<span>${mark(g.opp)}${vs(g)}</span><b class="${tone(metric)}">${pct(metric)}</b></button>`;
    }).join('');
    return `<section class="ct-week">
      <div class="ct-range"><h2>${team} ${role} · ${metrics[key][0]} <span>${monthDay(plan.weekStart)} – ${monthDay(plan.weekEnd)} ET</span></h2>
      <p>${plan.truncated ? 'Partial week · ' : ''}${plan.dates.length} of 7 days covered · ${games.length} game${games.length === 1 ? '' : 's'}</p></div>
      <div class="ct-days" role="group" aria-label="Compare games from Monday through Sunday">${days}</div>
      ${games.length ? `<p class="ct-compare">${comparison(rated, leaders, key)}</p>` : ''}
    </section>`;
  }

  function empty(plan) {
    const fixtures = schedule.filter(d => data.games[d].some(([a, b]) => team === a || team === b));
    const next = fixtures.find(d => d > date) || fixtures.at(-1);
    return `<div class="ct-empty"><h2>No ${team} games ${plan.truncated ? 'on the covered days' : 'this week'}</h2>
      ${next ? `<button type="button" data-court="date-${next}">Show ${dateLabel(next)} →</button>` : ''}
    </div>`;
  }

  function render(iso = data.date, format = {}) {
    if (!planner) {
      planner = createFantasyEngine(data, scout);
      if (host.ownerDocument?.createElement) {
        body = host.ownerDocument.createElement('div');
        live = host.ownerDocument.createElement('div');
        live.className = 'sr';
        live.setAttribute('role', 'status');
        host.append(body, live);
      }
    }
    date = iso;
    scoring = format;
    const key = selected === 'fp' && !scoring.weights ? 'ast' : selected;
    if (!team) {
      const first = schedule.find(d => d >= date && data.games[d].length) || schedule.findLast(d => data.games[d].length);
      team = data.games[first]?.[0]?.[1] || teams[0];
    }
    const plan = planner.plan(roles.map(pos => ({team, pos})), date, 7, key, {weights: scoring.weights, fullWeek: true});
    const rows = Object.fromEntries(plan.rows.map(r => [r.player.pos, r.games]));
    // Keep the global date when browsing an off-day. Label the adjacent fixture explicitly.
    const i = rows.PG.findIndex(g => g.date >= date);
    const index = i < 0 ? rows.PG.length - 1 : i;
    if (!role) {
      const lift = p => rows[p][index]?.metrics[key]?.lift ?? -Infinity;
      role = roles.reduce((a, b) => lift(b) > lift(a) ? b : a);
    }
    game = rows[role][index];
    const fallback = game && game.date !== date
      ? `${plan.dates.includes(date) ? team + ' is off' : 'No schedule data for'} ${monthDay(date)}. Showing ${dateLabel(game.date)}.` : '';
    const selection = game
      ? `<div class="ct-panel" style="--ct-team:${data.teams[team][2]}">${floor(rows, key)}${detail(key)}</div>` : empty(plan);
    body.innerHTML = `${controls(key)}${fallback ? `<p class="ct-fallback">${fallback}</p>` : ''}
      ${selection}${week(plan, rows[role], key)}
      <p class="ct-foot">${scoring.weights ? 'FP uses ' + esc(scoring.name || 'your points format') + ' weights.' : 'Choose a points format in Fantasy to enable FP.'}
        Season averages combine all players at a position. Court markers identify roles. #1 allows the most of 30 defenses.</p>`;
    if (live) live.textContent = game ? `${fallback} ${team} ${positions[role]}, ${vs(game)}. ${metrics[key][1]} ${pct(game.metrics[key])} vs. league average.`
      : `No games shown for ${team}.`;
  }

  function update(control, iso = date) {
    if (onDate && date !== iso) onDate(iso);
    else render(iso, scoring);
    body.querySelector?.(`[data-court="${control}"]`)?.focus({preventScroll: true});
  }

  host.addEventListener('change', e => {
    if (e.target.dataset.court !== 'team' || !teams.includes(e.target.value)) return;
    team = e.target.value;
    update('team');
  });
  host.addEventListener('click', e => {
    const b = e.target.closest('[data-court]');
    if (!b || b.disabled) return;
    const action = b.dataset.court;
    if (action === 'flip' && game) {
      team = game.opp;
      update(action, game.date);
    } else if (action.startsWith('date-') && schedule.includes(action.slice(5))) {
      update(action, action.slice(5));
    } else if (action.startsWith('metric-') && Object.hasOwn(metrics, action.slice(7))) {
      selected = action.slice(7);
      update(action);
    } else if (action.startsWith('role-') && roles.includes(action.slice(5))) {
      role = action.slice(5);
      update(action);
    }
  });
  return {render};
}

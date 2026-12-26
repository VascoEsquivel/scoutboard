// The selected team supplies the positions. The other team supplies every allowance.
// Each number covers all opposing guards, forwards or centers.
function createCourtBoard(host, data, scout, {logos = {}, onDate, onScoring} = {}) {
  const positions = {G: 'Guards', F: 'Forwards', C: 'Centers'}, one = {G: 'Guard', F: 'Forward', C: 'Center'};
  const groups = Object.keys(positions);
  const metrics = {
    fp: ['FP', 'Fantasy points'], ast: ['AST', 'Assists'], pts: ['PTS', 'Points'],
    reb: ['REB', 'Rebounds'], pm: ['3PM', 'Made threes'], stl: ['STL', 'Steals'], blk: ['BLK', 'Blocks']
  };
  const stats = Object.keys(metrics).slice(1);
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
  // With the model on, metrics carry adj: the gap after adjusting for opponents.
  const {model} = scout, lifted = m => m.adj ? m.adj.lift : m.lift;
  const level = m => m.adj ? m.adj.text === '0.0%' : Math.abs(m.lift) < .05;
  const tone = m => !m || level(m) ? '' : lifted(m) > 0 ? 'ct-more' : 'ct-less';
  const pct = m => {
    if (!m) return '—';
    if (m.adj) return m.adj.text;
    const x = +m.lift.toFixed(1);
    if (!x) return m.lift ? '≈0%' : '0%';
    return (x > 0 ? '+' : '−') + (Math.abs(x) >= 1000 ? Math.abs(x).toExponential(0) : Math.abs(x)) + '%';
  };
  const amount = (n, k) => n.toFixed(k === 'fp' ? 2 : 1);
  const ordinal = n => n + (n >= 11 && n <= 13 ? 'th' : ({1:'st', 2:'nd', 3:'rd'}[n % 10] || 'th'));
  const gap = m => {
    const n = +m.delta.toFixed(9);
    if (!n) return '0.00';
    if (Math.abs(n) < .005) return '≈0';
    return (n > 0 ? '+' : '−') + Math.abs(n).toFixed(2);
  };
  const small = n => n < .005 ? 'under 0.01' : Math.abs(n).toFixed(2);
  const matchupDate = game => `${day(game.date)} ${vs(game)}`;
  let team, role, date, scoring, game, planner, live;
  let selected = 'fp', compareStat, body = host;
  const who = () => positions[role].toLowerCase();

  // Decompose the signed difference. Fewer turnovers can add points, more can cost points.
  function drivers(first, second) {
    const changes = [];
    if (first.metrics.fp?.adj) {
      for (const {k, points} of model.parts(role, scoring.weights, first.opp, second?.opp)) {
        const label = k === 'tov' ? 'Turnovers' : metrics[k][1];
        changes.push({delta: points, text: `${label} ${points > 0 ? 'add' : 'cost'} ${model.signed(Math.abs(points)).slice(1)}%`});
      }
      return changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    }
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

  // A share describes this defense alone. The denominator always comes from
  // the same three rows, never from the separate team box scores.
  function distribution(k) {
    const values = groups.map(p => scout.value(game.opp, k, 0, p));
    if (!values.every(Number.isFinite)) return null;
    const total = values.reduce((sum, v) => sum + v, 0);
    if (!(total > 0)) return null;
    return {total, rows: groups.map((p, i) => ({p, v: values[i], share: 100 * values[i] / total}))};
  }

  function rankInfo(m) {
    if (!m) return ['—', 'Unrated'];
    // Ties come from the unrounded averages, not the decimals printed here.
    const count = m.k === 'fp' ? m.tieCount : teams.filter(t => scout.rank(t, m.k, 0, role) === m.rank).length;
    return count > 1 ? [`Tied ${ordinal(m.rank)}`, `Places ${m.rank}–${m.rank + count - 1} of 30`]
      : ['#' + m.rank, game.opp + (m.adj ? ' raw rank of 30' : ' rank of 30')];
  }

  // On first opening FP, surface the largest opposite lift, if one exists.
  // An explicit category choice sticks when switching to FP and back.
  function counterpart(key) {
    if (key !== 'fp') return key;
    if (compareStat) return compareStat;
    const {fp} = game.metrics;
    const rated = stats.map(k => game.metrics[k]).filter(Boolean).sort((a,b) => Math.abs(lifted(b)) - Math.abs(lifted(a)));
    return (rated.find(m => tone(fp) && tone(m) && lifted(m) * lifted(fp) < 0) || rated[0])?.k;
  }

  function scoringLink() {
    const label = esc(scoring.name || (scoring.weights ? 'Points format' : 'Categories'));
    return onScoring ? `<button type="button" data-court="scoring" aria-label="Change scoring in Fantasy. Current format: ${label}">${label}
      <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 13 13 3M5 3h8v8"/></svg></button>` : label;
  }

  function scoringComparison(key, category) {
    const m = game.metrics[key], fp = game.metrics.fp, stat = game.metrics[category];
    const target = key === 'fp' ? category : 'fp';
    // Too small for any label: an adjusted gap that reads 0.0%, or a raw one under the 2% a Watch needs.
    const close = x => x && (x.adj ? level(x) : Math.abs(x.lift) < 2);
    const opposite = stat && fp && tone(stat) && tone(fp) && lifted(stat) * lifted(fp) < 0 && !close(stat) && !close(fp);
    const reason = 'A rating needs all 30 defenses and a positive league average for this position.';
    let title = 'League scoring', bodyText;
    if (!m) bodyText = reason;
    else if (!scoring.weights) bodyText = 'Choose a points format in Fantasy to compare this category with FP.';
    else if (!fp || !stat) bodyText = `${fp ? 'Category' : 'FP'} comparison unavailable. ${reason}`;
    else {
      title = opposite ? 'Opposite directions' : 'Category vs. FP';
      const parts = drivers(game);
      const main = parts.find(x => x.delta * lifted(fp) > 0) || parts[0];
      const offset = main && parts.find(x => x.delta * main.delta < 0);
      bodyText = main ? `${main.text}${offset ? ' while ' + offset.text.replace(/^./, c => c.toLowerCase()) : ''} vs. the NBA average${fp.adj ? ', adjusted for opponents' : ''}.` : '';
      if (!scoring.weights[category]) bodyText = `${metrics[category][0]} has no separate FP weight. ${bodyText}`;
    }
    const near = [stat, fp].filter(close).map(x => metrics[x.k][0]);
    if (near.length) bodyText += ` ${near.join(' and ')} about average.`;
    const pair = stat && fp ? `<button type="button" data-court="compare" aria-label="${metrics[category][0]} ${pct(stat)}, FP ${pct(fp)} vs. average${stat.adj && fp.adj ? ', adjusted' : ''}. Show ${metrics[target][1].toLowerCase()}">
      <b class="${tone(stat)}">${metrics[category][0]} ${pct(stat)}</b>
      <b class="${tone(fp)}">FP ${pct(fp)}</b>
      <span>View ${metrics[target][0]} <span aria-hidden="true">→</span></span></button>` : '';
    return `<div class="ct-insight${opposite ? ' ct-split' : ''}">
      <div class="ct-scoring"><strong>${title}</strong><span>${scoringLink()}</span></div>
      ${pair}${bodyText ? `<p>${bodyText}</p>` : ''}
    </div>`;
  }

  function shareChart(category, split) {
    if (!category) return '';
    const abbr = metrics[category][0];
    if (!split) return `<p class="ct-share">Share unavailable. ${abbr} needs guards, forwards and centers and a positive total against ${game.opp}.</p>`;
    const active = split.rows.find(r => r.p === role);
    const segment = r => `<i class="${r === active ? 'ct-active' : ''}" style="width:${r.share.toFixed(4)}%"></i>`;
    const labels = split.rows.map(r => `<button type="button" data-court="share-${r.p}" aria-pressed="${r === active}"
      aria-label="Show ${positions[r.p].toLowerCase()}, ${r.share.toFixed(1)}% of ${abbr} against ${game.opp}">
      ${positions[r.p]} <b>${r.share.toFixed(1)}%</b></button>`).join('');
    return `<section class="ct-share" aria-label="${metrics[category][1]} by position against ${game.opp}">
      <div class="ct-share-title"><h3>${abbr} share vs ${game.opp}</h3>
        <span>${positions[active.p]} <b>${active.v.toFixed(1)}</b> of ${split.total.toFixed(1)} per game</span></div>
      <div class="ct-distribution" aria-hidden="true">${split.rows.map(segment).join('')}</div>
      <div class="ct-shares" role="group" aria-label="Share of recorded ${metrics[category][1].toLowerCase()} by position">${labels}</div>
    </section>`;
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
    const rated = p => rows[p].find(g => g.date === game.date)?.metrics[key];
    const shown = groups.filter(rated), raw = shown.filter(p => !rated(p).adj);
    const basis = raw.length === shown.length ? 'vs. each position’s NBA average'
      : `Adjusted for opponents${raw.length ? `, except the raw gap for ${raw.map(p => positions[p].toLowerCase()).join(' and ')}` : ''}`;
    const spots = groups.map(p => {
      const metric = rated(p);
      const label = `${positions[p]} · ${metrics[key][0]} · ${metric?.adj ? pct(metric) + ' adjusted, ' + metric.adj.likely : metric ? pct(metric) + ' vs. position average' : 'unrated'}`;
      return `<button type="button" data-court="role-${p}" class="${tone(metric)}" aria-pressed="${p === role}" aria-label="${label}">
        <span>${positions[p]}</span><b>${pct(metric)}</b></button>`;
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
      <p class="ct-key"><span class="ct-more">+ More allowed</span><span class="ct-less">− Less allowed</span><span>${basis}</span></p>
    </div>`;
  }

  function detail(key, category, shares, rank) {
    const m = game.metrics[key], abbr = metrics[key][0];
    // Show turnovers as context, never as an offensive target.
    const v = scout.value(game.opp, 'tov', 0, role), avg = scout.mean('tov', 0, role);
    const adj = model?.rate(game.opp, role, 'tov');
    const tov = Number.isFinite(v) && avg > 0 ? {v, avg, lift: 100 * (v - avg) / avg, ...(adj ? {adj} : {})} : null;
    const scale = Math.max(10, Math.abs(tov ? lifted(tov) : 0), ...stats.map(k => Math.abs(game.metrics[k] ? lifted(game.metrics[k]) : 0)));
    const adjusted = [tov, ...stats.map(k => game.metrics[k])].some(x => x?.adj);
    const lines = [...stats, 'tov'].map(k => {
      const turnover = k === 'tov';
      const stat = turnover ? tov : game.metrics[k];
      const share = shares[k]?.rows.find(r => r.p === role);
      const shareLabel = share ? `${share.v.toFixed(1)} of ${shares[k].total.toFixed(1)} across all positions` : 'Share unavailable';
      const width = stat ? (50 * Math.abs(lifted(stat)) / scale).toFixed(3) : 0;
      return `<tr${key === k ? ' class="ct-selected"' : ''}>
        <th scope="row">${turnover ? 'Turnovers' : metrics[k][1]}</th>
        <td>${stat ? amount(stat.v, k) : '—'}</td><td>${stat ? stat.avg.toFixed(2) : '—'}</td>
        <td title="${shareLabel}">${share ? share.share.toFixed(1) + '%' : '—'}<span class="sr"> ${shareLabel}</span></td>
        <td class="${tone(stat)}${turnover ? ' ct-turnovers' : ''}"><div><span aria-hidden="true"><i style="width:${width}%"></i></span>${pct(stat)}</div></td>
      </tr>`;
    }).join('');
    return `<article class="ct-detail">
      <div class="ct-title"><div><p>${dateLabel(game.date)} · ${tip(game.time)}</p>
        <h2>${team} ${who()} ${vs(game)}</h2></div>
        <div class="ct-gap ${tone(m)}"><strong>${pct(m)}</strong>
          <span>${m?.adj ? m.adj.likely : m ? gap(m) + ' ' + abbr + ' vs NBA' : 'Unrated'}</span></div></div>
      <div class="ct-numbers">
        <div><b>${m ? amount(m.v, key) : '—'}</b><span>${model ? 'Raw ' : ''}${abbr} vs ${game.opp}</span></div>
        <div><b>${m ? m.avg.toFixed(2) : '—'}</b><span>NBA average</span></div>
        <div><b>${rank[0]}</b><span>${rank[1]}</span></div>
      </div>
      ${scoringComparison(key, category)}
      <table aria-label="${positions[role]} against ${name(game.opp)} compared with all 30 defenses">
        <thead><tr><th scope="col">Per game</th><th scope="col">${game.opp}</th><th scope="col">NBA</th><th scope="col" title="Share of what guards, forwards and centers record vs ${game.opp}">${one[role]} share</th><th scope="col">${adjusted ? 'Adjusted' : 'vs. NBA'}</th></tr></thead>
        <tbody>${lines}</tbody>
      </table>
      <p class="ct-scope">All opposing ${who()} combined. Share compares them with everyone who faced ${game.opp}. Lower turnovers are better.</p>
    </article>`;
  }

  function comparison(rated, leaders, key) {
    const abbr = metrics[key][0];
    if (!rated.length) return `No ${abbr} ratings for the games shown.`;
    if (rated.length === 1) return `Only one rated game shown for ${team} ${who()}.`;
    const best = leaders[0], rate = g => `${pct(g.metrics[key])} against ${g.opp}`;
    if (best.metrics[key].adj) {
      const {likely} = best.metrics[key].adj, all = positions[role];
      if (leaders.length > 1) return `<b>Same rating</b> ${leaders.map(matchupDate).join(' · ')}. ${all} rate ${pct(best.metrics[key])} (${likely}).`;
      const rival = game !== best && game.metrics[key] ? game : rated[1];
      const call = model.call(role, key === 'fp' ? scoring.weights : key, best.opp, rival.opp);
      // A stat explains a pick with the larger gap. Any other pick leads by its label.
      const [a, b] = [best, rival].map(g => g.metrics[key]), driver = key === 'fp' ? drivers(best, rival).find(x => x.delta > 0) : null;
      const why = a.adj.lift < b.adj.lift ? ` Picks go by label before size: ${a.tier} against ${best.opp}, ${b.tier} against ${rival.opp}.` : driver ? ' ' + driver.text + '.' : '';
      return `<b>${call ? call.text + ' · ' : ''}${matchupDate(best)}</b> ${all} rate ${rate(best)} (${likely}) and ${rate(rival)} on ${day(rival.date)}.${why}${call?.note ? ' ' + call.note : ''}`;
    }
    if (leaders.length > 1) {
      return `<b>Tied for most ${abbr} allowed</b> ${leaders.map(matchupDate).join(' · ')} at ${amount(best.metrics[key].v, key)} ${abbr} per game.`;
    }
    const rival = game !== best && game.metrics[key] ? game : rated[1];
    const gap = best.metrics[key].v - rival.metrics[key].v;
    if (gap <= closeGap(key,scoring.weights) + 1e-8) {
      return `<b>Close call</b> ${matchupDate(best)} and ${matchupDate(rival)} differ by ${gap < .005 ? 'less than 0.01' : gap.toFixed(2)} ${abbr} per game.`;
    }
    const driver = key === 'fp' && gap >= .005 ? drivers(best, rival).find(x => x.delta > 0) : null;
    const below = best.metrics[key].lift <= 0 ? ' All rated games are at or below average.' : '';
    return `<b>Most ${abbr} allowed · ${matchupDate(best)}</b> ${positions[role]} average ${small(gap)} more ${abbr} against ${best.opp} than against ${rival.opp} (${day(rival.date)}).${driver ? ' ' + driver.text + '.' : ''}${below}`;
  }

  function week(plan, games, key) {
    const order = g => g.metrics[key].adj ? scout.worth(g.metrics[key]) : g.metrics[key].v;
    const rated = games.filter(g => g.metrics[key]).sort((a, b) => order(b) - order(a));
    const leaders = rated.filter(g => order(g) === order(rated[0]));
    const dates = Array.from({length: 7}, (_, i) => shift(plan.weekStart, i));
    const days = dates.map(d => {
      const g = games.find(x => x.date === d);
      const label = `<span>${day(d)} <b>${+d.slice(-2)}</b></span>`;
      if (!g) {
        const known = plan.dates.includes(d);
        return `<div class="${known ? 'ct-off' : 'ct-unknown'}">${label}<span>${known ? 'Off' : 'No data'}</span></div>`;
      }
      const metric = g.metrics[key], best = leaders.includes(g) && rated.length > 1;
      const title = `${dateLabel(d)} · ${team} ${vs(g)} · ${tip(g.time)} · ${one[role]} ${metrics[key][0]} ${metric ? pct(metric) + (metric.adj ? ' adjusted' : '') : 'unrated'}${best ? metric.adj ? ' · Best rating shown' : ' · Highest allowance shown' : ''}`;
      return `<button type="button" data-court="date-${d}" aria-pressed="${g === game}" title="${title}" aria-label="${title}">
        ${label}<span>${mark(g.opp)}${vs(g)}</span><b class="${tone(metric)}">${pct(metric)}</b></button>`;
    }).join('');
    return `<section class="ct-week">
      <div class="ct-range"><h2>${team} ${who()} · ${metrics[key][0]} <span>${monthDay(plan.weekStart)} – ${monthDay(plan.weekEnd)} ET</span></h2>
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
    const plan = planner.plan(groups.map(pos => ({team, pos})), date, 7, key, {weights: scoring.weights, fullWeek: true, rosterOnly: true});
    const rows = Object.fromEntries(plan.rows.map(r => [r.player.pos, r.games]));
    // Keep the global date when browsing an off-day. Label the adjacent fixture explicitly.
    const i = rows.C.findIndex(g => g.date >= date);
    const index = i < 0 ? rows.C.length - 1 : i;
    if (!role) {
      const lift = p => { const metric = rows[p][index]?.metrics[key]; return metric ? lifted(metric) : -Infinity; };
      role = groups.reduce((a, b) => lift(b) > lift(a) ? b : a);
    }
    game = rows[role][index];
    const fallback = game && game.date !== date
      ? `${plan.dates.includes(date) ? team + ' is off' : 'No schedule data for'} ${monthDay(date)}. Showing ${dateLabel(game.date)}.` : '';
    const category = game && counterpart(key);
    const shares = game && Object.fromEntries([...stats, 'tov'].map(k => [k, distribution(k)]));
    const rank = game && rankInfo(game.metrics[key]);
    const selection = game
      ? `<div class="ct-panel" style="--ct-team:${data.teams[team][2]}">${floor(rows, key)}${detail(key, category, shares, rank)}${shareChart(category, shares[category])}</div>` : empty(plan);
    body.innerHTML = `${controls(key)}${fallback ? `<p class="ct-fallback">${fallback}</p>` : ''}
      ${selection}${week(plan, rows[role], key)}
      <p class="ct-foot">${data.dv ? `Season averages add up ESPN’s lines for all opposing guards, forwards or centers through ${monthDay(data.positionDate)}.` : 'No position numbers in this edition.'}${model ? ' Adjusted gaps remove the offenses each defense faced and home court.' : ''} #1 allows the most of 30 defenses.
        ${scoring.weights ? 'FP uses the selected weights for available stats only.' : 'Choose a points format in Fantasy to enable FP.'}</p>`;
    if (live) live.textContent = game ? `${fallback} ${team} ${who()}, ${vs(game)}. ${metrics[key][1]} ${game.metrics[key] ? pct(game.metrics[key]) + (model ? ' adjusted. ' : ' vs. league average. ') + rank.join(', ') : 'unrated'}.`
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
    if (action === 'scoring') {
      onScoring?.();
    } else if (action === 'compare' && game) {
      compareStat = counterpart(selected);
      selected = selected === 'fp' ? compareStat : 'fp';
      update(action);
    } else if (action === 'flip' && game) {
      team = game.opp;
      update(action, game.date);
    } else if (action.startsWith('date-') && schedule.includes(action.slice(5))) {
      update(action, action.slice(5));
    } else if (action.startsWith('metric-') && Object.hasOwn(metrics, action.slice(7))) {
      selected = action.slice(7);
      if (selected !== 'fp') compareStat = selected;
      update(action);
    } else if (action.startsWith('role-') && groups.includes(action.slice(5))) {
      role = action.slice(5);
      update(action);
    } else if (action.startsWith('share-') && groups.includes(action.slice(6))) {
      // An FP comparison can auto-select a different category for each role.
      // Clicking a share explicitly requests the category the visitor saw.
      if (selected === 'fp' && scoring.weights && game) compareStat = counterpart(selected);
      role = action.slice(6);
      update(action);
    }
  });
  return {render};
}

// Explain the selected position split without using player names or projecting a score.
function decisionNote(r, g, format) {
  const a = g.metric;
  const stats = ['pts', 'reb', 'ast', 'pm', 'stl', 'blk'];
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const note = (title, scope, detail) => `<aside class="fy-decision">
    <div><strong>${escape(title)}</strong><span>${escape(scope)}</span></div>
    <p>${escape(detail)}</p></aside>`;
  if (!a || !Number.isFinite(a.v) || ![...stats, 'fp'].includes(a.k)) {
    return note('Matchup unrated', 'Position data', 'This game lacks a verified split for the selected stat.');
  }

  const label = m[a.k][0];
  const unit = a.k === 'fp' ? 'FP' : m[a.k][2];
  const position = roles[a.p];
  const signed = (x, digits) => {
    const value = +x.toFixed(digits);
    return (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value);
  };
  // With the model on, every comparison uses gaps adjusted for opponents.
  const model = a.adj && E.model, what = a.k === 'fp' ? format.weights : a.k;
  const baseline = model ? `${position} rate ${a.adj.text} in ${label} against ${g.opp} after adjusting for opponents (${a.adj.likely}).`
    : `${position} average ${a.v.toFixed(1)} ${label} against ${g.opp} (${signed(a.lift, 1)}% vs. league average).`;

  // Attribute the FP gap using signed league weights, including the penalty
  // for turnovers. The normal game metrics omit turnovers, so use Scout's split.
  function contributions(first, second) {
    const result = [];
    for (const k of [...stats, 'tov']) {
      const weight = format.weights?.[k];
      if (!Number.isFinite(weight) || !weight) continue;
      const value = game => k === 'tov' ? E.value(game.opp, k, 0, a.p) : game.metrics[k]?.v;
      const v = value(first);
      const ref = second ? value(second) : k === 'tov' ? E.mean(k, 0, a.p) : first.metrics[k]?.avg;
      if (!Number.isFinite(v) || !Number.isFinite(ref)) return [];
      const fp = +(weight * (v - ref)).toFixed(9);
      if (Math.abs(fp) >= .005) result.push({k, fp});
    }
    return result.sort((x, y) => y.fp - x.fp);
  }
  // Shares of an adjusted fantasy rating, or of the gap between two of them.
  const shares = (first, second) => a.k === 'fp' ? model.parts(a.p, what, first.opp, second?.opp) : [];
  const share = ({k, points}) => `${m[k][2]} ${points > 0 ? 'add' : 'cost'} ${model.signed(Math.abs(points)).slice(1)}%`;
  function explain({k, fp}) {
    const more = k === 'tov' ? fp < 0 : fp > 0;
    return `${more ? 'more' : 'fewer'} ${m[k][2]} ${fp > 0 ? 'add' : 'cost'} ${+Math.abs(fp).toFixed(2)} FP`;
  }

  if (format.weekly) {
    // Calendar dates are ET labels. Keep the comparison inside the same
    // Monday–Sunday week even when the shown window crosses a year boundary.
    const day = game => new Date(game.date + 'T00:00:00Z');
    const weekday = game => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day(game).getUTCDay()];
    const monday = game => {
      const d = day(game);
      return +d - ((d.getUTCDay() + 6) % 7) * 86400000;
    };
    const week = monday(g);
    const others = r.games.filter(x => x.date !== g.date && monday(x) === week);
    const start = new Date(week), end = new Date(week + 6 * 86400000);
    const short = d => dateText(d.toISOString().slice(0, 10));
    const range = `${short(start)}–${start.getUTCMonth() === end.getUTCMonth() ? end.getUTCDate() : short(end)}`;
    if (!others.length) return note('Only game shown this week', range, baseline);

    const rated = others.filter(x => x.metric?.k === a.k && Number.isFinite(x.metric.v));
    if (!rated.length) return note('Only rated game shown this week', range, baseline);
    if (model) {
      const rival = rated.reduce((best, x) => E.worth(x.metric) > E.worth(best.metric) ? x : best);
      // Of equal ratings, weeklyPicks keeps the earlier game.
      const [first, second] = (E.worth(rival.metric) - E.worth(a) || +(rival.date < g.date)) > 0 ? [rival, g] : [g, rival];
      const fixture = x => `${weekday(x)} ${x.home ? 'vs' : '@'} ${x.opp}`, size = x => `${x.metric.adj.text} against ${x.opp}`;
      const call = model.call(a.p, what, first.opp, second.opp), top = shares(first, second)[0];
      // A stat explains a pick with the larger gap. Any other pick leads by its label.
      const why = first.metric.adj.lift < second.metric.adj.lift ? ` Picks go by label before size: ${first.metric.tier} against ${first.opp}, ${second.metric.tier} against ${second.opp}.`
        : top?.points > 0 ? ` ${share(top).replace(/^./, c => c.toUpperCase())}.` : '';
      return note(`${call ? call.text : 'Watch'} · ${fixture(first)}`, `${rated.length + 1} ${rated.length === others.length ? 'shown' : 'rated'} · ${range}`,
        `${position} rate ${size(first)} (${first.metric.adj.likely}) and ${size(second)} on ${weekday(second)}.${why}${call?.note ? ' ' + call.note : ''}`);
    }
    // Same tie-break as weeklyPicks: retain the earliest of equal options.
    const rival = rated.reduce((best, x) => x.metric.score > best.metric.score ? x : best);
    const [first, second] = rival.metric.score > a.score ? [rival, g] : [g, rival];
    const scope = `${rated.length + 1} ${rated.length === others.length ? 'shown' : 'rated'} · ${range}`;
    const fixture = x => `${weekday(x)} ${x.home ? 'vs' : '@'} ${x.opp}`;
    const gap = first.metric.v - second.metric.v;
    if (!gap) {
      return note(`Tied for ${label}`, scope,
        `${fixture(g)} and ${fixture(rival)} have the same average for opposing ${position.toLowerCase()} (${a.v.toFixed(1)} ${label}).`);
    }
    if (gap <= closeGap(a.k, format.weights) + 1e-8) {
      return note(`${label} too close to call`, scope,
        `${fixture(g)} and ${fixture(rival)} differ by ${gap < .005 ? 'less than 0.01' : gap.toFixed(2)} ${label} for ${position.toLowerCase()}. Check minutes and availability.`);
    }
    const gain = a.k === 'fp' ? contributions(first, second)[0] : null;
    const driver = gain?.fp > 0 ? ` ${explain(gain).replace(/^./, c => c.toUpperCase())}.` : '';
    return note(`Watch ${fixture(first)}`, scope,
      `${position} average ${+gap.toFixed(2)} more ${unit} against ${first.opp} than against ${second.opp} (${weekday(second)}).${driver}`);
  }

  if (model) {
    const parts = shares(g), high = parts[0], low = parts.at(-1);
    const changes = [high?.points > 0 && high, low?.points < 0 && low].filter(Boolean).map(share).join(' while ');
    return note(`${one[a.p]} ${label} · ${a.adj.text}`, 'adjusted for opponents', baseline + (changes ? ` ${changes.replace(/^./, c => c.toUpperCase())}.` : ''));
  }
  const scope = 'vs. league average';
  const title = `${one[a.p]} ${label} · ${signed(a.lift, 1)}%`;
  if (a.k === 'fp') {
    const parts = contributions(g);
    const high = parts[0], low = parts.at(-1);
    const changes = [high?.fp > 0 && high, low?.fp < 0 && low].filter(Boolean);
    if (!changes.length) return note(title, scope, baseline);
    return note(title, scope, `Against ${g.opp}, ${changes.map(explain).join(' while ')}.`);
  }
  const supporting = stats.filter(k => k !== a.k).map(k => g.metrics[k])
    .filter(x => Number.isFinite(x?.lift)).sort((x, y) => x.lift - y.lift);
  if (supporting.length < 2) return note(title, scope, baseline);
  const split = x => `${signed(x.lift, 1)}% in ${m[x.k][2]}`;
  return note(title, scope, `Other stats for ${position.toLowerCase()} range from ${split(supporting[0])} to ${split(supporting.at(-1))}.`);
}

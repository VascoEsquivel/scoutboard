// This feed uses team box scores only. No role, tracking or injury imputation.
function teamFormIndex(history, codes, date) {
  const games = history.games.filter(g => g.date < date && g.date <= history.through);
  const logs = new Map(codes.map(t => [t, []]));
  for (const {away, home, a, h} of games) {
    logs.get(away).push({for:a, against:h});
    logs.get(home).push({for:h, against:a});
  }
  const bins = new Map();
  function table(metric, n, side) {
    const id = [metric, n, side].join('/');
    if (bins.has(id)) return bins.get(id);
    const rows = codes.map(team => {
      const log = logs.get(team).slice(-n);
      const sum = k => log.reduce((v, row) => v + row[side][k], 0);
      const num = metric === 'pct' ? 100 * sum('pm') : sum(metric);
      const den = metric === 'pct' ? sum('pa') : log.length;
      return {team, gp:log.length, value:den ? num / den : null};
    });
    const complete = rows.length === 30 && rows.every(r => r.value !== null && (!n || r.gp === n));
    const mean = complete ? rows.reduce((v,r) => v + r.value, 0) / rows.length : null;
    const index = new Map();
    for (const row of rows) {
      if (complete) {
        row.rank = 1 + rows.filter(r => r.value > row.value).length;
        row.end = rows.filter(r => r.value >= row.value).length;
        row.gap = row.value - mean;
        row.lift = mean > 0 ? 100 * row.gap / mean : null;
      }
      index.set(row.team, row);
    }
    const result = {mean,index};
    bins.set(id, result);
    return result;
  }
  function matchup(offense, defense, metric, n) {
    const attack = table(metric, n, 'for'), allowance = table(metric, n, 'against');
    const off = attack.index.get(offense), def = allowance.index.get(defense);
    const r = def.rank, diff = def.lift;
    const match = off.rank <= 10 && off.value > attack.mean;
    const small = Math.min(def.gp, off.gp) < 8;
    const tier = diff == null ? 'Unrated'
      : !small && diff >= 5 && (r <= 5 || (r <= 10 && match)) ? 'Target'
      : r <= 10 && diff >= 2 ? 'Watch'
      : r >= 21 && diff <= -5 ? 'Tough' : 'Neutral';
    return {off, def, tier, mean:allowance.mean, small, match};
  }
  function threes(team, n) {
    const made = table('pm',n,'against'), shots = table('pa',n,'against');
    if (!shots.mean || made.mean === null) return null;
    const rate = made.mean / shots.mean;
    const attempts = shots.index.get(team).value;
    const makes = made.index.get(team).value;
    return {volume:(attempts - shots.mean) * rate, conversion:makes - attempts*rate, rate, attempts, makes};
  }
  return {games, table, matchup, threes};
}

function createFormView(host, data, images) {
  const names = {pm:'Made threes',pa:'Three-point attempts',pct:'Three-point accuracy',pts:'Points',ast:'Assists',reb:'Rebounds'};
  const labels = {pm:'3PM',pa:'3PA',pct:'3P%',pts:'PTS',ast:'AST',reb:'REB'};
  const periods = [[0,'Season'],[10,'Last 10'],[5,'Last 5']];
  const codes = Object.keys(data.teams);
  const dayText = d => new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const decimal = (n,k) => Number.isFinite(n) ? n.toFixed(1)+(k==='pct'?'%':'') : '—';
  const signed = (n,d=1) => (Math.abs(n)<.5*10**-d?'':n<0?'−':'+') + Math.abs(n).toFixed(d);
  const rank = r => r.rank ? (r.end>r.rank?'T':'')+'#'+r.rank : '—';
  const nick = code => data.teams[code][1];
  const timeET = time => (+time.slice(0,2)%12||12)+(time.endsWith('00')?'':time.slice(2))+(+time.slice(0,2)<12?' AM':' PM')+' ET';
  let chosen='pm', windowSize=0, activeDate, index, experiment;

  function context(defense, row) {
    if (row.def.lift == null) return 'Incomplete comparison';
    if (chosen==='pm') {
      const {volume,conversion}=index.threes(defense,windowSize);
      return 'Volume '+signed(volume,2)+' · Accuracy '+signed(conversion,2)+' makes';
    }
    const other = chosen==='pct'?'pa':chosen==='pa'?'pct':'';
    if (other) return defense+' allows '+decimal(index.table(other,windowSize,'against').index.get(defense).value,other)+' '+labels[other];
    const recent = index.table(chosen,5,'against').index.get(defense);
    const season = index.table(chosen,0,'against').index.get(defense);
    if (recent.gp!==5 || season.gp<=5) return 'Limited recent data';
    return defense+' last 5 vs season · '+signed(recent.value-season.value)+' '+labels[chosen];
  }

  function side(t,opp) {
    const rows=periods.map(([n,label])=>({...index.matchup(t,opp,chosen,n),n,label}));
    const active=rows.find(r=>r.n===windowSize);
    const {def,tier}=active;
    const comparison=def.lift==null?'No league rank':(chosen==='pct'?signed(def.gap)+' pp':signed(def.lift)+'%')+' vs average';
    return `<section class="fm-side" aria-label="${data.teams[t][0]} offense vs ${data.teams[opp][0]} defense">
      <div class="fm-team"><img alt="" src="${images[t]}" width="38" height="38">
        <div><h3>${nick(t)}</h3><span>${t} offense vs ${opp} defense</span></div>
        <span class="tier ${tier.toLowerCase()}">${tier==='Neutral'?'No edge':tier}</span>
      </div>
      <div class="fm-focus"><strong>${decimal(def.value,chosen)}</strong>
        <div><b>${opp} allows · ${labels[chosen]}</b><span class="${def.gap>0?'warm':def.gap<0?'cool':''}">${comparison}</span></div>
      </div>
      <table><thead><tr><th>Sample</th><th>${t} earns</th><th>${opp} allows</th><th>Avg allowed</th></tr></thead>
      <tbody>${rows.map(r=>`<tr class="${r.n===windowSize?'fm-active':''}">
        <th scope="row">${r.label}</th>
        <td>${decimal(r.off.value,chosen)} <small>${rank(r.off)}</small></td>
        <td>${decimal(r.def.value,chosen)} <small>${rank(r.def)}</small></td>
        <td>${decimal(r.mean,chosen)}</td></tr>`).join('')}</tbody></table>
      <div class="fm-context">${context(opp,active)}</div></section>`;
  }
  function replay() {
    if (!experiment) return '';
    const {samples,firstDate,lastDate,maeBaseline,maeAdjusted,wins,ties,losses,days}=experiment;
    const lower=maeAdjusted<maeBaseline;
    return `<details class="fm-model"><summary>Does opponent history improve 3PA estimates? <span>${samples} team games</span></summary>
      <p>From ${dayText(firstDate)} to ${dayText(lastDate)} across ${days} game dates. We compared both methods before adding that day’s results. Lower mean absolute error is better.</p>
      <div class="fm-model-scores"><div>Offense average<b>${maeBaseline.toFixed(3)}</b></div><div>With opponent history<b>${maeAdjusted.toFixed(3)}</b></div></div>
      <p>Adding opponent history was closer ${wins} times, tied ${ties} times and missed by more ${losses} times. ${lower?'It reduced average error in this sample.':'It did not reduce average error in this sample.'} This experiment does not affect the ratings.</p>
      <p>Both teams need at least eight earlier games. For each defense, compare past attempts allowed with those opponents’ prior averages. Divide the sum of those differences by the eligible game count plus 10 to temper small samples. Add the result to the current offense’s average. This test uses final box scores, without injury, pace or rotation inputs.</p></details>`;
  }
  function render(date) {
    if (!data.history) {host.innerHTML='<p>Team game logs are unavailable in this edition.</p>';return}
    if(activeDate!==date){
      activeDate=date;
      index=teamFormIndex(data.history,codes,date);
      experiment=evaluateAttempts(index.games);
    }
    const games=data.games[date]||[], cut=index.games.at(-1)?.date;
    const groups=(items,key,attr,title)=>`<div class="choices" role="group" aria-label="${title}">${items.map(([value,label])=>
      `<button type="button" data-fm-${attr}="${value}" aria-pressed="${key===value}" title="${attr==='metric'?names[value]:label}">${label}</button>`).join('')}</div>`;
    host.innerHTML=`<div class="fm-controls">${groups(Object.entries(labels),chosen,'metric','Team stat')}${groups(periods,windowSize,'span','Rating window')}</div>
      <div class="fm-note"><div><b>${names[chosen]}</b> · Both offenses per game. #1 means most scored or allowed. T indicates a tie.</div>
      <div>${cut?'Results through '+dayText(cut)+' · '+index.games.length+' games':'No earlier results'} · <a href="https://www.espn.com/nba/scoreboard" target="_blank" rel="noopener noreferrer">ESPN</a></div></div>
      ${windowSize===5?'<p class="fm-warning">Five games are a small sample. Positive ratings stop at Watch.</p>':''}
      ${!cut||!games.length?`<p class="fm-empty">${!games.length?'No games scheduled on '+dayText(date)+'.':'No prior games in the sample.'}</p>`:
      games.map(([away,home,tip])=>`<article class="fm-match"><div class="fm-vs"><b>${away} at ${home}</b><span>${timeET(tip)}</span></div>
      <div class="fm-pair">${side(away,home)}${side(home,away)}</div></article>`).join('')}
      <p class="fm-foot">Each comparison uses the same stat and window for both teams. A dash marks incomplete league coverage. Shooting percentages use total makes divided by attempts. ${chosen==='pm'?'Volume = extra attempts × league shooting rate. Accuracy is the rest of the gap in makes. ':''}These are team totals. Ratings describe fantasy matchups, independent of game winners.</p>
      ${replay()}`;
  }
  host.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if (!b) return;
    const {fmMetric,fmSpan}=b.dataset;
    if (Object.hasOwn(labels,fmMetric)) chosen=fmMetric;
    else if (periods.some(([n])=>n===Number(fmSpan))) windowSize=Number(fmSpan);
    else return;
    render(activeDate);
    host.querySelector(fmMetric?`[data-fm-metric="${chosen}"]`:`[data-fm-span="${windowSize}"]`)?.focus({preventScroll:true});
  });
  return {render};
}

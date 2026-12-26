// This feed uses team box scores only. No role, tracking or injury imputation.
function teamFormIndex(history, codes, date) {
  const games = history.games.filter(g => g.date < date && g.date <= history.through)
    .sort((a,b) => a.date.localeCompare(b.date));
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
      const sum = k => log.reduce((v, row) => {
        const number = row[side][k];
        return Number.isFinite(number) && number >= 0 ? v + number : NaN;
      }, 0);
      const num = metric === 'pct' ? 100 * sum('pm') : sum(metric);
      const den = metric === 'pct' ? sum('pa') : log.length;
      return {team, gp:log.length, value:Number.isFinite(num) && den > 0 ? num / den : null};
    });
    const complete = rows.length === 30 && rows.every(r => r.value !== null && (!n || r.gp === n));
    const mean = complete ? rows.reduce((v,r) => v + r.value, 0) / rows.length : null;
    const index = new Map();
    for (const row of rows) {
      if (complete) {
        row.rank = 1 + rows.filter(r => r.value > row.value).length;
        row.end = rows.filter(r => r.value >= row.value).length;
        row.gap = row.value - mean;
        row.lift = mean > 0 ? +(100 * row.gap / mean).toFixed(9) : null;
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
  const names = {pm:'Made threes',pa:'Three-point attempts',pct:'Three-point accuracy',pts:'Points',ast:'Assists',reb:'Rebounds',
    or:'Offensive rebounds',dr:'Defensive rebounds',stl:'Steals',blk:'Blocks'};
  const labels = {pm:'3PM',pa:'3PA',pct:'3P%',pts:'PTS',ast:'AST',reb:'REB',or:'OREB',dr:'DREB',stl:'STL',blk:'BLK'};
  const extra = ['or','dr','stl','blk'];
  const periods = [[0,'Season'],[10,'Last 10'],[5,'Last 5']];
  const codes = Object.keys(data.teams);
  const dayText = d => new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const decimal = (n,k) => Number.isFinite(n) ? n.toFixed(1)+(k==='pct'?'%':'') : '—';
  const signed = (n,d=1) => (Math.abs(n)<.5*10**-d?'':n<0?'−':'+') + Math.abs(n).toFixed(d);
  const rank = r => r.rank ? (r.end>r.rank?'T':'')+'#'+r.rank : '—';
  const nick = code => data.teams[code][1];
  const timeET = time => (+time.slice(0,2)%12||12)+(time.endsWith('00')?'':time.slice(2))+(+time.slice(0,2)<12?' AM':' PM')+' ET';
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#'+c.charCodeAt(0)+';');
  const opened = key => host.querySelector?.(`[data-fm-card="${key}"]`)?.open;
  // The build's report card (DATA.scorecard). Anything unexpected hides it. Version 2
  // adds the opponent-adjusted ratings and the checks their labels have to pass.
  const groups=['G','F','C','TEAM'], who={G:'Guards',F:'Forwards',C:'Centers',TEAM:'Team totals'};
  const scored=['fp','pts','reb','ast','pm','stl','blk','tov'];
  const statName=k=>({fp:'Fantasy points',tov:'Turnovers'})[k]||names[k], short=k=>({fp:'FP',tov:'TO'})[k]||labels[k];
  const card=(s=>{try{
    const count=n=>Number.isSafeInteger(n)&&n>=0, unit=(x,top=1)=>Number.isFinite(x)&&x>=0&&x<=top;
    const day=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&new Date(d+'T12:00Z').toISOString().startsWith(d);
    // Shares and misses matter only when n > 0.
    const rate=r=>Array.isArray(r)&&r.length===3&&count(r[0])&&(!r[0]||unit(r[1])&&unit(r[2],.5));
    const base=['lg','off','def','both',...(s?.v===2?['adj']:[])];
    const miss=r=>count(r?.n)&&(!r.n||s.stats.every(k=>Array.isArray(r[k])&&r[k].length===base.length&&r[k].every(x=>unit(x,Infinity))));
    const all=(a,n,ok)=>Array.isArray(a)&&a.length===n&&a.every(ok), flag=x=>typeof x==='boolean', kinds=['stats','fp'];
    const record=r=>all(r,5,()=>true)&&count(r[0])&&(!r[0]||unit(r[1])&&unit(r[2])&&Number.isFinite(r[3])&&unit(r[4]));
    const claims=c=>kinds.every(k=>all(c[k],4,flag)&&flag(c.targets[k]))&&flag(c.picks);
    const checked=({marks:m,cells,ratio,beaten,picks,targets,rule,pass,on})=>
      ['cells','margin','shuffles','beaten','brier','calibration','pairs','gap','errors','results','share'].every(k=>unit(m[k],Infinity))&&
      all(cells,2,count)&&cells[0]<=cells[1]&&all(ratio,4,x=>unit(x,Infinity))&&all(beaten,4,x=>count(x)&&x<=m.shuffles)&&
      all(picks,5,()=>true)&&count(picks[0])&&(!picks[0]||picks.slice(1).every(x=>unit(x)))&&
      kinds.every(k=>['raw','strict'].includes(rule[k])&&record(targets[k].raw)&&record(targets[k].strict))&&claims(pass)&&claims(on);
    // Optional [logged, all] games to history's cutoff, which can be after s.to. Tested games are logged.
    const cov=c=>c==null||Array.isArray(c)&&c.length===2&&c.every(count)&&s.games<=c[0]&&c[0]<=c[1];
    return [1,2].includes(s?.v)&&day(s.from)&&day(s.to)&&s.from<s.to&&count(s.weeks)&&s.weeks>1&&count(s.games)&&s.games>0&&cov(s.cov)&&
      JSON.stringify(s.base)===JSON.stringify(base)&&(s.v===1||checked(s.checks)&&groups.every(g=>rate(s.adjPick?.[g])))&&Array.isArray(s.stats)&&s.stats.includes('fp')&&
      new Set(s.stats).size===s.stats.length&&s.stats.every(k=>scored.includes(k))&&s.mae?.TEAM?.n>0&&
      groups.every(g=>miss(s.mae[g])&&rate(s.pick?.[g])&&rate(s.target?.[g]?.t)&&rate(s.target?.[g]?.o))?s:null;
  }catch{return null}})(data.scorecard);
  let chosen='pm', windowSize=0, activeDate, index, experiment, available, stat='fp';

  function context(defense, row) {
    if (row.def.lift == null) return 'Incomplete comparison';
    if (chosen==='pm') {
      const split=index.threes(defense,windowSize);
      if(!split)return 'Incomplete shot data';
      const {volume,conversion}=split;
      return 'Volume '+signed(volume,2)+' · Accuracy '+signed(conversion,2)+' makes';
    }
    const other = chosen==='pct'?'pa':chosen==='pa'?'pct':'';
    if (other) return defense+' allows '+decimal(index.table(other,windowSize,'against').index.get(defense).value,other)+(other==='pct'?' from three':' attempts from three');
    if (chosen==='reb' && available.includes('or') && available.includes('dr')) {
      const boards=k=>decimal(index.table(k,windowSize,'against').index.get(defense).value,k);
      return `${defense} allows ${boards('or')} offensive and ${boards('dr')} defensive rebounds.`;
    }
    const recent = index.table(chosen,5,'against').index.get(defense);
    const season = index.table(chosen,0,'against').index.get(defense);
    if (recent.gp!==5 || season.gp<=5 || recent.value==null || season.value==null) return 'Limited recent data';
    return defense+' last 5 vs season · '+signed(recent.value-season.value)+' '+labels[chosen];
  }

  function side(t,opp) {
    const rows=periods.map(([n,label])=>({...index.matchup(t,opp,chosen,n),n,label}));
    const active=rows.find(r=>r.n===windowSize);
    const {def,tier}=active;
    const comparison=def.lift==null?'No league rank':signed(def.lift)+'% vs average'+(chosen==='pct'?' ('+signed(def.gap)+' pp)':'');
    return `<section class="fm-side" aria-label="${data.teams[t][0]} offense vs ${data.teams[opp][0]} defense">
      <div class="fm-team"><img alt="" src="${images[t]}" width="38" height="38">
        <div><h3>${nick(t)}</h3><span>${t} offense vs ${opp} defense</span></div>
        <span class="tier ${tier.toLowerCase()}">${tier==='Neutral'?'No edge':tier}</span>
      </div>
      <div class="fm-focus"><strong>${decimal(def.value,chosen)}</strong>
        <div><b>${opp} allows · ${labels[chosen]}</b><span class="${def.gap>0?'warm':def.gap<0?'cool':''}">${comparison}</span></div>
      </div>
      <table aria-label="${names[chosen]}, ${t} offense vs ${opp} defense"><thead><tr><th>Sample</th><th>${t} offense</th><th>${opp} allows</th><th>Avg allowed</th></tr></thead>
      <tbody>${rows.map(r=>`<tr class="${r.n===windowSize?'fm-active':''}">
        <th scope="row">${r.label}</th>
        <td>${decimal(r.off.value,chosen)} <small>${rank(r.off)}</small></td>
        <td>${decimal(r.def.value,chosen)} <small>${rank(r.def)}</small></td>
        <td>${decimal(r.mean,chosen)}</td></tr>`).join('')}</tbody></table>
      <div class="fm-context">${context(opp,active)}</div></section>`;
  }
  function replay() {
    if (!experiment) return '';
    const {samples,weeks,firstDate,lastDate,pa,pm,volumeOnly}=experiment;
    const stages = [['offense','Offense only'],['context','+ Home & rest'],['opponent','+ Opponent']];
    const display = n => n.toFixed(3);
    const change = (score, base) => {
      const delta = score.opponent - score[base];
      if (Math.abs(delta)<.0005) return '<td>≈ 0</td>';
      return `<td class="${delta<0?'fm-better':'fm-worse'}">${display(Math.abs(delta))} ${delta<0?'lower':'higher'}</td>`;
    };
    const distribution = ({wins,ties,losses},stat) => `
      <div class="fm-outcomes"><b>${stat}</b>
        <span class="fm-better">${wins} closer</span><span>${ties} tied</span><span class="fm-worse">${losses} worse</span>
        <div aria-hidden="true"><i style="flex:${wins}"></i><i style="flex:${ties}"></i><i style="flex:${losses}"></i></div>
      </div>`;
    const methodOpen = host.querySelector?.('.fm-method')?.open;
    return `<details class="fm-model" data-fm-card="threes"${opened('threes')?' open':''}>
      <summary>Does opponent history help predict threes?<span>${dayText(firstDate)} – ${dayText(lastDate)} · ${samples/2} games</span></summary>
      <div class="fm-study">
        <section><h3>Mean absolute error <small>Lower is better</small></h3>
          <table aria-label="Average miss per team per game">
            <thead><tr><th scope="col">Inputs</th><th scope="col">Attempts</th><th scope="col">Makes</th></tr></thead>
            <tbody>${stages.map(([key,label])=>`<tr><th scope="row">${label}</th><td>${display(pa[key])}</td><td>${display(pm[key])}</td></tr>`).join('')}</tbody>
            <tfoot><tr><th scope="row">Opponent vs. home & rest</th>${change(pa,'context')}${change(pm,'context')}</tr>
            <tr><th scope="row">Full vs. offense only</th>${change(pa,'offense')}${change(pm,'offense')}</tr></tfoot>
          </table>
        </section>
        <section><h3>Adding the opponent <small>${samples} team games</small></h3>
          ${distribution(pa,'3PA')}${distribution(pm,'3PM')}
          <p>At the same estimated shot volume, adjusting accuracy for the opponent changed the average miss from <b>${display(volumeOnly)}</b> to <b>${display(pm.opponent)}</b> makes.</p>
        </section>
      </div>
      <p>Each model uses the same games across ${weeks} test week${weeks===1?'':'s'}. Closer and worse show how often adding opponent history improved or hurt the home and rest estimate. This short, retrospective test leaves ratings unchanged.</p>
      <details class="fm-method"${methodOpen?' open':''}><summary>How the replay works</summary>
        <p>The first six weeks build history. Each Monday we freeze the estimates using earlier weeks, then score both teams in each game through Sunday or the data cutoff. Both teams need eight prior games. Each result enters the history once, regardless of the Form window.</p>
        <p>The offense starts at its average attempts. We multiply estimated attempts by estimated accuracy to get makes. To temper small samples, we add 80 attempts at the other teams’ combined shooting rate to the offense’s record.</p>
        <p>We group results by home or road and whether each team played the previous day. We exclude games against the current defense from that group, then add how far its prior opponents finished above or below their estimates. Both adjustments include ten average team games of zero effect. Shooting adjustments use makes above or below expectation per prior attempt.</p>
        <p>Consecutive dates in the regular-season log approximate rest. They miss travel and games outside the log. This test has no pace, injury or rotation data. The two sides of a game share conditions, so small differences may be noise.</p>
      </details></details>`;
  }
  // What each label has to pass, on two Mondays in a row, before the page uses it.
  function checks() {
    const {marks,cells,ratio,beaten,picks,targets,rule,pass,on}=card.checks, count=n=>n.toLocaleString('en-US'), players=groups.slice(0,3);
    const names=g=>g==='TEAM'?'team totals':who[g].toLowerCase(), list=a=>a.length>1?a.slice(0,-1).join(', ')+' and '+a.at(-1):a[0]??'';
    const state=(isOn,passed)=>isOn?['on','In use']:['off',passed?'Passed once':'Under review'];
    // Sizes are judged group by group. The page uses these three, not team totals.
    const size=kind=>{
      const say=(words,once)=>{const who=players.filter((g,i)=>!on[kind][i]&&pass[kind][i]===once);return who.length?words+(who.length<3?' for '+list(who.map(names)):''):''};
      const off=[say('Under review',false),say('Passed once',true)].filter(Boolean);
      return off.length?['off',off.join('. ')]:['on','In use'];
    };
    const near=x=>{const p=(100*Math.abs(1-x)).toFixed(2);return p==='0.00'?'even':p+'% '+(x<1?'closer':'farther')};
    const whole=x=>Math.round(100*x)+'%', points=x=>+(100*x).toFixed(1), some=(n,word)=>count(n)+' '+word+(n===1?'':'s');
    const targeted=(kind,what)=>{
      const other=rule[kind]==='raw'?'strict':'raw', name={raw:'top five allowed and at least 5% over average, with an adjusted gap in the same direction',strict:'an adjusted gap of at least 5% that is 90% likely real'};
      const [n,hit,usual,errors,share]=targets[kind][rule[kind]], [m,near,rest]=targets[kind][other];
      return [`Targets for ${what}`,state(on.targets[kind],pass.targets[kind]),`The rule is ${name[rule[kind]]}. ${n?`${whole(hit)} of ${some(n,'Target')} (needs ${marks.results}) beat the offense’s own average, against ${whole(usual)} of other games. The gap is ${points(hit-usual).toFixed(1)} points (needs ${points(marks.gap)}), or ${errors} standard errors (needs ${marks.errors}).${rule[kind]==='strict'?` Targets are ${points(share)}% of games (needs ${whole(marks.share)} or less).`:''}`:`No Targets yet (needs ${marks.results}).`} Not in use: ${name[other]}, ${m?`${whole(near)} of ${count(m)} against ${whole(rest)}`:'none yet'}.`];
    };
    const rows=[
      ['Adjusted gaps',size('stats'),`Closer than the raw allowance in ${cells[0]} of ${cells[1]} comparisons (needs ${whole(marks.cells)}). Better than ${list([...new Set(beaten.slice(0,3))].sort((a,b)=>a-b).map(String))} of ${marks.shuffles} seasons with the defenses shuffled (needs ${marks.beaten} for each group).`],
      ['Adjusted gaps for fantasy points',size('fp'),`Average miss against the better of the offense’s average and the defense’s: ${list(players.map((g,i)=>names(g)+' '+near(ratio[i])))} (needs at most ${(100*(marks.margin-1)).toFixed(2)}% farther, and the check above).`],
      ['Weekly pick chances',state(on.picks,pass.picks),picks[0]?`Said ${(100*picks[3]).toFixed(1)}% on average and got ${(100*picks[4]).toFixed(1)}% of ${some(picks[0],'pair')} right (needs ${count(marks.pairs)}). The chances were ${points(picks[2]).toFixed(1)} points off (needs ${points(marks.calibration)} or less). Brier score ${picks[1].toFixed(4)}, where a coin flip scores 0.25 (needs ${marks.brier.toFixed(4)} or less).`:'No pairs yet.'],
      targeted('stats','single stats'),targeted('fp','fantasy points')];
    return `<section class="fm-checks"><h3>What each label has to pass <small>On two Mondays in a row</small></h3><dl>${rows.map(([title,[tone,text],detail])=>
      `<div><dt>${title} <span class="fm-${tone}">${text}</span></dt><dd>${detail}</dd></div>`).join('')}</dl><p>Watch, Tough and the team-total labels have no test of their own yet.</p></section>`;
  }
  function ratings() {
    // Replay dates up to card.to would show later games.
    if (!(card&&activeDate>card.to)) return '';
    const {mae,pick,target,cov,adjPick}=card, last=card.base.length-1, said=[[],[],[]], parts=[], count=n=>n.toLocaleString('en-US');
    const list=a=>a.length>1?a.slice(0,-1).join(', ')+' and '+a.at(-1):a[0], by=a=>' by '+list(a.map(([g,p])=>p+'% for '+g));
    const share=([n,x,se],unit)=>(n?Math.round(100*x)+'% ± '+Math.round(100*se):'—')+`<small>${count(n)} ${unit}</small>`;
    const table=(title,note,cols,cells)=>`<table><caption>${title} <small>${note}</small></caption><thead><tr>${['Players',...cols].map(c=>
      `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${groups.map(g=>`<tr><th scope="row">${who[g]}</th>${cells(g)}</tr>`).join('')}</tbody></table>`;
    const misses=table('Average miss per team game',`${statName(stat)} · ${count(mae.TEAM.n)} team games · Lower is better · ✓ smallest`,
      ['League average','Offense only','Defense allowance','Offense + defense',...(adjPick?['Adjusted']:[])],g=>{
      if (!mae[g].n) return '<td>—</td>'.repeat(last+1);
      // Best at the precision shown: equal-looking values share the mark.
      const v=mae[g][stat], shown=v.map(x=>x.toFixed(2)), low=Math.min(...shown), p=v[1]>0?Math.round(100*(v[1]-v[last])/v[1]):0;
      said[p>1?0:p<-1?2:1].push([who[g].toLowerCase(),Math.abs(p)]);
      return shown.map(x=>+x===low?`<td class="fm-best"><b>${x}</b> <span aria-hidden="true">✓</span><span class="sr">, smallest</span></td>`:`<td>${x}</td>`).join('');
    });
    const s=adjPick?'':'s';
    if (said[0].length) parts.push(`cut${s} the average miss`+by(said[0]));
    if (said[1].length) parts.push(`barely change${s} `+(parts.length?'it':'the average miss')+' for '+list(said[1].map(x=>x[0])));
    if (said[2].length) parts.push(`raise${s} `+(parts.length?'it':'the average miss')+by(said[2]));
    return `<details class="fm-model" data-fm-card="ratings"${opened('ratings')?' open':''}>
      <summary>How good are the matchup ratings?<span>${esc(dayText(card.from)+' – '+dayText(card.to))} · ${card.weeks} weeks · ${count(card.games)} games</span></summary>
      <div class="fm-study fm-card"><section><div class="choices fm-stats" role="group" aria-label="Stat for the average miss">${scored.filter(k=>card.stats.includes(k)).map(k=>
        `<button type="button" data-fm-stat="${k}" aria-pressed="${k===stat}" title="${statName(k)}" aria-label="${short(k)}, ${statName(k)}">${short(k)}</button>`).join('')}</div>${misses}
        <p>For ${statName(stat).toLowerCase()}, ${adjPick?'compared with the offense’s own average, the adjusted ratings':'adding the defense to the offense’s average'} ${parts.length>2?parts.slice(0,2).join(', ')+', and '+parts[2]:parts.join(' but ')}.</p></section>
      <section>${table('Picks and Targets','Fantasy points · Picks: 50% = coin flip · Targets: compare with other games',[...(adjPick?['Raw pick','Adjusted pick']:['Better game picked']),'Target games','Other games'],g=>
        `<td>${share(pick[g],'pairs')}</td>${adjPick?`<td>${share(adjPick[g],'pairs')}</td>`:''}<td>${share(target[g].t,'games')}</td><td>${share(target[g].o,'games')}</td>`)}
        <p>${adjPick?'Picks: for teams with two or more games in a week, how often the game against the defense rated easier produced more fantasy points. Raw goes by what the defense allows on average, and Adjusted by the new rating.':'Better game picked: for teams with two or more games in a week, how often the game against the defense that allows more fantasy points produced more.'} Target and other games: how often the group beat its own earlier average. Targets use the Form rule. ± is one standard error.</p></section>${adjPick?checks():''}</div>
      <p>Each Monday, using only earlier games, we predict each team’s guard, forward, center and team totals for the week ${adjPick?'five':'four'} ways: the league average, the offense’s own average, what the defense allows, ${adjPick?'':'and '}the offense’s average shifted by how far the defense is from average${adjPick?', and the adjusted ratings. Those weigh every offense, every defense and home court together, then shrink weak effects toward zero':''}. Positions follow ESPN box scores.${cov?` Verified player lines cover ${cov[0]<cov[1]?count(cov[0])+' of':'all'} ${count(cov[1])} games played through ${esc(dayText(data.history.through))}.`:''}</p></details>`;
  }
  function render(date) {
    if (!data.history) {host.innerHTML='<p>Team game logs are unavailable in this edition.</p>';return}
    if(activeDate!==date){
      activeDate=date;
      index=teamFormIndex(data.history,codes,date);
      // Optional box-score columns are all-or-nothing for the selected history.
      available=Object.keys(labels).filter(k=>!extra.includes(k) || (index.games.length &&
        index.games.every(g=>[g.a[k],g.h[k]].every(n=>Number.isSafeInteger(n)&&n>=0))));
      if(!available.includes(chosen))chosen='pm';
      experiment=evaluateThreePointReplay(index.games);
    }
    const games=data.games[date]||[], cut=index.games.at(-1)?.date;
    const groups=(items,key,attr,title)=>`<div class="choices" role="group" aria-label="${title}">${items.map(([value,label])=>
      `<button type="button" data-fm-${attr}="${value}" aria-pressed="${key===value}" title="${attr==='metric'?names[value]:label}" aria-label="${attr==='metric'?label+', '+names[value]:label}">${label}</button>`).join('')}</div>`;
    host.innerHTML=`<div class="fm-controls${available.length>6?' fm-expanded':''}">${groups(available.map(k=>[k,labels[k]]),chosen,'metric','Team stat')}${groups(periods,windowSize,'span','Rating window')}</div>
      <div class="fm-note"><div><b>${names[chosen]}</b> · Both offenses per game. #1 means most scored or allowed. T indicates a tie.</div>
      <div>${cut?'Results through '+dayText(cut)+' · '+index.games.length+' games':'No earlier results'} · <a href="https://www.espn.com/nba/scoreboard" target="_blank" rel="noopener noreferrer">ESPN</a></div></div>
      ${windowSize===5?'<p class="fm-warning">Five games are a small sample. Positive ratings stop at Watch.</p>':''}
      ${replay()}${ratings()}
      ${!cut||!games.length?`<p class="fm-empty">${!games.length?'No games scheduled on '+dayText(date)+'.':'No prior games in the sample.'}</p>`:
      games.map(([away,home,tip])=>`<article class="fm-match"><div class="fm-vs"><b>${away} at ${home}</b><span>${timeET(tip)}</span></div>
      <div class="fm-pair">${side(away,home)}${side(home,away)}</div></article>`).join('')}
      <p class="fm-foot">Each comparison uses the same stat and window for both teams. A dash marks incomplete league coverage. Shooting percentages use total makes divided by attempts. ${chosen==='pm'?'Volume = extra attempts × league shooting rate. Accuracy is the rest of the gap in makes. ':chosen==='pct'?'Ratings use the relative change in accuracy. The gap is also shown in percentage points (pp). ':''}These are team totals. Ratings describe fantasy matchups, independent of game winners.</p>
      `;
  }
  host.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if (!b) return;
    const {fmMetric,fmSpan,fmStat}=b.dataset;
    if (available?.includes(fmMetric)) chosen=fmMetric;
    else if (periods.some(([n])=>n===Number(fmSpan))) windowSize=Number(fmSpan);
    else if (card?.stats.includes(fmStat)) stat=fmStat;
    else return;
    render(activeDate);
    host.querySelector(fmMetric?`[data-fm-metric="${chosen}"]`:fmSpan?`[data-fm-span="${windowSize}"]`:`[data-fm-stat="${stat}"]`)?.focus({preventScroll:true});
  });
  return {render};
}

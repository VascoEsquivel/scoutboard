// This feed uses team box scores only. No role, tracking or injury imputation.
function teamFormIndex(history, codes, date) {
  const games = history.games.filter(g => g.date < date && g.date <= history.through)
    .sort((a,b) => a.date.localeCompare(b.date));
  const logs = new Map(codes.map(t => [t, []]));
  // Estimate possessions for each side as FGA - OREB + TOV + 0.44 * FTA.
  // Keep the two-team average in fiftieths to avoid breaking exact ties on sums.
  function units(line) {
    const {pts,fga,or,tov,fta}=line;
    if (![pts,fga,or,tov,fta].every(x=>Number.isSafeInteger(x)&&x>=0)) return NaN;
    const count=25*(fga-or+tov)+11*fta;
    return count>0 ? count : NaN;
  }
  for (const {away, home, a, h, date} of games) {
    const possessions50=units(a)+units(h);
    logs.get(away).push({for:a, against:h, date, opponent:home, possessions50});
    logs.get(home).push({for:h, against:a, date, opponent:away, possessions50});
  }
  const bins = new Map();
  // Rank unrounded values. Allowance screens deliberately use the opposite
  // convention from DRtg, where the stingiest defense is ranked first.
  function rankRows(rows, lower=false) {
    const ahead = lower ? (a,b)=>a<b : (a,b)=>a>b;
    for (const row of rows) {
      row.rank = 1 + rows.filter(r => ahead(r.value,row.value)).length;
      row.end = rows.filter(r => !ahead(row.value,r.value)).length;
    }
  }
  function per100(scored,allowed,possessions50) {
    const rate=points=>Number.isFinite(possessions50)&&possessions50>0 ? 5000*points/possessions50 : null;
    return {ortg:rate(scored),drtg:rate(allowed),net:rate(scored-allowed)};
  }
  function recent(team) {
    return logs.get(team).slice(-10).map(g=>({
      date:g.date, opponent:g.opponent, ...per100(g.for.pts,g.against.pts,g.possessions50)
    }));
  }
  function efficiency(n) {
    if (bins.has(n)) return bins.get(n);
    const teams=new Map();
    for (const [team,log] of logs) {
      const sample=log.slice(-n), gp=sample.length;
      const total=sample.reduce((s,g)=>s+g.possessions50,0);
      const scored=sample.reduce((s,g)=>s+g.for.pts,0);
      const allowed=sample.reduce((s,g)=>s+g.against.pts,0);
      const {ortg,drtg,net}=per100(scored,allowed,n&&gp<n?0:total);
      const wins=sample.filter(g=>g.for.pts>g.against.pts).length;
      teams.set(team,{team,gp,wins,last:sample.slice(-5),
        ortg:{value:ortg},drtg:{value:drtg},net:{value:net}});
    }
    const rows=[...teams.values()];
    if (rows.length===30 && rows.every(r=>r.net.value!==null)) {
      for (const key of ['ortg','drtg','net']) rankRows(rows.map(r=>r[key]),key==='drtg');
    }
    bins.set(n,teams);
    return teams;
  }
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
    if (complete) rankRows(rows);
    const index = new Map();
    for (const row of rows) {
      if (complete) {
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
  return {games, table, matchup, threes, efficiency, recent};
}

function createFormView(host, data, images) {
  const names = {pm:'Made threes',pa:'Three-point attempts',pct:'Three-point accuracy',pts:'Points',ast:'Assists',reb:'Rebounds',
    or:'Offensive rebounds',dr:'Defensive rebounds',stl:'Steals',blk:'Blocks'};
  const labels = {pm:'3PM',pa:'3PA',pct:'3P%',pts:'PTS',ast:'AST',reb:'REB',or:'OREB',dr:'DREB',stl:'STL',blk:'BLK'};
  const extra = ['or','dr','stl','blk'];
  const periods = [[0,'Season'],[10,'Last 10'],[5,'Last 5']];
  const codes = Object.keys(data.teams);
  const dayFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const dayText = d => dayFormat.format(new Date(d+'T12:00:00Z'));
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
  const views=[['duel','Ratings'],['box','Box scores'],['league','League ranks']];
  const metrics=[
    {key:'ortg',short:'ORtg',name:'Offensive rating',help:'Points scored'},
    {key:'drtg',short:'DRtg',name:'Defensive rating',help:'Points allowed'},
    {key:'net',short:'Net',name:'Net rating',help:'Points scored minus points allowed'}
  ];
  let view='duel', game='*', sort='net', reverse=false;
  const ratingValue=(row,key)=>row.value==null?'—':key==='net'?signed(row.value):decimal(row.value);
  const record=r=>r.gp?`${r.wins}–${r.gp-r.wins}`:'—';
  const crest=(t,size)=>images[t]?`<img alt="" src="${images[t]}" width="${size}" height="${size}" draggable="false">`:'';
  const club=t=>data.teams[t][2];
  const icon=path=>`<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const viewIcons={duel:'M3 18V8m6 10V4m6 14v-7m6 7V6',box:'M3 4h18v16H3zM3 10h18M3 15h18M10 10v10',league:'M3 8h5v12H3zM8 4h8v16H8zM16 12h5v8h-5z'};
  function streak(r) {
    const games=r.last.map(g=>{
      const win=g.for.pts>g.against.pts;
      const title=`${dayText(g.date)} vs ${g.opponent} · ${win?'Won':'Lost'} ${g.for.pts}–${g.against.pts}`;
      return `<span title="${title}" class="${win?'fm-win':'fm-loss'}" aria-label="${title}">${win?'W':'L'}</span>`;
    }).join('');
    return `<span class="fm-streak" role="group" aria-label="Last ${r.last.length} games, oldest first">${games}</span>`;
  }
  function badge(row) {
    const tone=!row.rank?'':row.rank<=5?' fm-top':row.rank>25?' fm-low':'';
    return `<small class="fm-rank${tone}">${rank(row)}</small>`;
  }
  function rail(row) {
    const width=row.rank?(31-row.rank)/30*100:0;
    return `<span class="fm-rail" aria-hidden="true"><i style="width:${width.toFixed(3)}%"></i></span>`;
  }
  function teamBanner(row,location) {
    const t=row.team, city=data.teams[t][0].slice(0,-nick(t).length).trim();
    return `<div class="fm-club" aria-label="${data.teams[t][0]}, ${location}">
      ${crest(t,98)}
      <div class="fm-name"><span>${city} <i></i> <span class="fm-location">${location}</span></span><h3>${nick(t)}</h3>
        <div class="fm-recent"><b title="Wins and losses in this window">${record(row)}</b>${streak(row)}</div>
      </div></div>`;
  }
  function trend(teams,metric) {
    const {key,name}=metric;
    const series=teams.map(team=>{
      const sample=periods.map(([n])=>index.efficiency(n).get(team)[key]);
      const games=index.recent(team);
      return {team,sample,games};
    });
    // Both sparklines use the same vertical scale, including the season reference.
    const values=series.flatMap(r=>[r.sample[0].value,...r.games.map(g=>g[key])]).filter(Number.isFinite);
    const lo=Math.min(...values), hi=Math.max(...values);
    const y=v=>hi===lo?22:4+36*(hi-v)/(hi-lo);
    const plot=({team,sample,games})=>{
      if(games.length<10||games.some(g=>g[key]==null))return '—';
      const dots=games.map((g,i)=>[4+192*i/(games.length-1),y(g[key])]);
      const avg=sample[0].value, desc=games.map(g=>`${dayText(g.date)} vs ${g.opponent}, ${ratingValue({value:g[key]},key)}`);
      return `<svg class="fm-plot" role="img" aria-label="${team} ${name}, ${desc.join('. ')}" viewBox="0 0 200 44">
        ${avg==null?'':`<path d="M0 ${y(avg)}h200" stroke="#8192ad" stroke-dasharray="4 4"/>`}
        <polyline fill="none" stroke="currentColor" stroke-width="2" points="${dots.join(' ')}"/>
        ${dots.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="3" fill="currentColor"><title>${desc[i]}</title></circle>`).join('')}
      </svg>`;
    };
    const line=r=>{
      const [season,,five]=r.sample;
      const delta=five.value==null||season.value==null?null:five.value-season.value;
      const edge=(key==='drtg'?-1:1)*delta;
      const tone=edge>=.05?'fm-up':edge<=-.05?'fm-down':'';
      return `<tr><th scope="row">${r.team}</th>${r.sample.map((s,i)=>`<td class="${windowSize===periods[i][0]?'fm-current':''}">${ratingValue(s,key)} ${badge(s)}</td>`).join('')}
        <td class="${tone}">${delta==null?'—':signed(delta)}</td><td class="fm-graph">${plot(r)}</td></tr>`;
    };
    return `<div class="fm-trend"><table aria-label="${name} across windows">
      <thead><tr><th scope="col">Team</th>${periods.map(([,label])=>`<th scope="col">${label}</th>`).join('')}
        <th scope="col">Change</th><th scope="col" class="fm-graph">Last 10 games</th></tr></thead>
      <tbody>${series.map(line).join('')}</tbody></table>
      <p>Change compares the last 5 with the season. ${key==='drtg'?'Lower':'Higher'} is better. Charts show the last 10 games, with the season average dashed.</p>
    </div>`;
  }
  function duel([away,home,tip],rows) {
    const a=rows.get(away), h=rows.get(home);
    const line=(row,m)=>`<span class="fm-result">
      ${badge(row)}<b>${ratingValue(row,m.key)}</b>${rail(row)}
    </span>`;
    const comparison=m=>{
      const id=[away,home,m.key].join('-');
      const say=r=>`${r.team} ${ratingValue(r[m.key],m.key)}, rank ${rank(r[m.key])}`;
      return `<details class="fm-split fm-${m.key}" data-fm-card="${id}"${opened(id)?' open':''}>
        <summary class="fm-line" aria-label="${m.name}. ${say(a)}. ${say(h)}. Compare windows.">
          ${line(a[m.key],m)}
          <span class="fm-type" title="${m.short} · ${m.help} per 100 estimated possessions">
            <span>${m.name}</span><abbr aria-label="${m.name}">${m.short}</abbr>${icon('M6 9l6 6 6-6')}
          </span>
          ${line(h[m.key],m)}
        </summary>
        ${trend([away,home],m)}
      </details>`;
    };
    return `<article class="fm-match fm-duel" aria-label="${away} at ${home}, ${timeET(tip)}">
      <div class="fm-banner" style="--away:${club(away)};--home:${club(home)}">
        ${teamBanner(a,'Away')}
        <div class="fm-tip"><b>VS</b><span>${timeET(tip)}</span></div>
        ${teamBanner(h,'Home')}
      </div>
      <div class="fm-lines">${metrics.map(comparison).join('')}</div></article>`;
  }
  function leaderboard(rows) {
    const direction=(sort==='drtg'?-1:1)*(reverse?-1:1);
    const sorted=[...rows.values()].sort((a,b)=>{
      const x=a[sort].value, y=b[sort].value;
      if(x==null||y==null)return (x==null)-(y==null)||a.team.localeCompare(b.team);
      return direction*(y-x)||a.team.localeCompare(b.team);
    });
    const header=m=>{
      const on=m.key===sort, order=direction>0?'descending':'ascending';
      return `<th scope="col" aria-sort="${on?order:'none'}"><button type="button" data-fm-sort="${m.key}" aria-label="Sort by ${m.name}" title="${m.name} · ${m.help} per 100 estimated possessions">${m.short} ${icon(on?(direction>0?'M12 4v16M5 13l7 7 7-7':'M12 20V4M5 11l7-7 7 7'):'M7 9l5-5 5 5M7 15l5 5 5-5')}</button></th>`;
    };
    const statCell=(r,{key})=>`<td class="fm-${key}${sort===key?' fm-sort':''}">
      <div class="fm-value">${rail(r[key])}<b>${ratingValue(r[key],key)}</b>${badge(r[key])}</div>
    </td>`;
    return `<div class="fm-ladder"><table aria-label="League ratings, ${periods.find(([n])=>n===windowSize)[1]}">
      <thead><tr><th scope="col">Team</th><th scope="col" class="fm-record">W–L</th><th scope="col" class="fm-five">Last 5</th>${metrics.map(header).join('')}</tr></thead>
      <tbody>${sorted.map(r=>`<tr><th scope="row">
        <div class="fm-id">${crest(r.team,32)}<span>${data.teams[r.team][0]}</span><abbr aria-label="${data.teams[r.team][0]}">${r.team}</abbr></div>
      </th><td class="fm-record">${record(r)}</td><td class="fm-five">${streak(r)}</td>${metrics.map(m=>statCell(r,m)).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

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
    return `<section class="fm-side" style="--club:${club(t)}" aria-label="${data.teams[t][0]} offense vs ${data.teams[opp][0]} defense">
      <div class="fm-team">${crest(t,48)}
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
  function buttons(items,key,attr,title) {
    const list=items.map(([value,label])=>{
      const name=attr==='metric'?names[value]:label;
      return `<button type="button" data-fm-${attr}="${value}" aria-pressed="${key===value}" title="${name}" aria-label="${attr==='metric'?label+', ':''}${name}">${attr==='view'?icon(viewIcons[value]):''}${label}</button>`;
    });
    return `<div class="choices fm-${attr}" role="group" aria-label="${title}">${list.join('')}</div>`;
  }
  function gameFilter(games) {
    if(view==='league'||games.length<2)return '';
    return `<div class="fm-picker">
      ${icon('M4 6h16M7 12h10M10 18h4')}
      <select id="fmGame" aria-label="Filter team form by game">
        <option value="*">All games (${games.length})</option>
        ${games.map(([a,h])=>`<option value="${a}"${game===a?' selected':''}>${a} @ ${h}</option>`).join('')}
      </select>${icon('M6 9l6 6 6-6')}</div>`;
  }
  function guide() {
    return `<details class="fm-guide" data-fm-card="efficiency"${opened('efficiency')?' open':''}>
      <summary>Per 100 estimated possessions <span>How it works</span></summary>
      <p><b>ORtg</b> measures points scored. <b>DRtg</b> measures points allowed, so lower is better. <b>Net</b> is ORtg minus DRtg before rounding. A positive net means the team outscored its opponents.</p>
      <p>We estimate each side’s possessions from field goal attempts − offensive rebounds + player turnovers + 0.44 × free throw attempts. We average the two estimates for each game, then divide total points by total possessions and multiply by 100. Team turnovers are missing from these box scores, so official ratings may differ.</p>
      <p>Longer bars mean better ranks among all 30 teams. T means a tie before rounding. A dash marks missing data or an incomplete window. Wins and losses cover the selected window. The five most recent results run from oldest to newest.</p>
    </details>`;
  }
  function render(date) {
    if (!data.history) {host.innerHTML='<p>Team game logs are unavailable in this edition.</p>';return}
    if(activeDate!==date){
      activeDate=date;
      game='*';
      index=teamFormIndex(data.history,codes,date);
      // Optional box-score columns are all-or-nothing for the selected history.
      available=Object.keys(labels).filter(k=>!extra.includes(k) || (index.games.length &&
        index.games.every(g=>[g.a[k],g.h[k]].every(n=>Number.isSafeInteger(n)&&n>=0))));
      if(!available.includes(chosen))chosen='pm';
      experiment=evaluateThreePointReplay(index.games);
    }
    const games=data.games[date]||[], cut=index.games.at(-1)?.date;
    const isBox=view==='box', league=view==='league', rows=index.efficiency(windowSize);
    const list=games.filter(([a])=>game==='*'||game===a);
    const controls=`<div class="fm-controls">
      ${buttons(views,view,'view','Team form view')}
      <div class="fm-options">${gameFilter(games)}${buttons(periods,windowSize,'span','Rating window')}</div>
    </div>`;
    const source=`<span class="fm-source">${cut?'Through '+dayText(cut)+'<span class="fm-count"> · '+index.games.length+' games</span>':'No earlier results'} · <a href="https://www.espn.com/nba/scoreboard" target="_blank" rel="noopener noreferrer">ESPN</a></span>`;
    const info=isBox?`<div class="fm-box-menu">${buttons(available.map(k=>[k,labels[k]]),chosen,'metric','Team stat')}</div>
      <div class="fm-note"><div><b>${names[chosen]}</b> · #1 means most scored or allowed. T indicates a tie.</div>${source}</div>`:
      `<div class="fm-note">${guide()}<span class="fm-key"><span>${league?'Sort by any rating':'Select a rating to compare windows'} · </span>#1 is best · Lower DRtg is better</span>${source}</div>`;
    let content;
    if(!cut||(!league&&!games.length)){
      content=`<p class="fm-empty">${!league&&!games.length?'No games scheduled on '+dayText(date)+'.':'No prior games in the sample.'}</p>`;
    }else if(league)content=leaderboard(rows);
    else if(isBox)content=list.map(([away,home,tip])=>`<article class="fm-match"><div class="fm-vs"><b>${away} at ${home}</b><span>${timeET(tip)}</span></div>
      <div class="fm-pair">${side(away,home)}${side(home,away)}</div></article>`).join('');
    else content=list.map(g=>duel(g,rows)).join('');
    const warning=windowSize===5?'Five games are a small sample.'+(isBox?' Positive ratings stop at Watch.':''):'';
    const foot=isBox?`<p class="fm-foot">Each comparison uses the same stat and window for both teams. A dash marks incomplete league coverage. Shooting percentages use total makes divided by attempts. ${chosen==='pm'?'Volume = extra attempts × league shooting rate. Accuracy is the rest of the gap in makes. ':chosen==='pct'?'Ratings use the relative change in accuracy. The gap is also shown in percentage points (pp). ':''}These are team totals. Ratings describe fantasy matchups, independent of game winners.</p>`:'';
    host.innerHTML=controls+info+(warning?`<p class="fm-warning">${warning}</p>`:'')+content+foot+replay()+ratings();
  }
  function update(selector) {
    render(activeDate);
    host.querySelector(selector)?.focus({preventScroll:true});
  }
  host.addEventListener('change',event=>{
    if(event.target.id!=='fmGame')return;
    game=event.target.value;
    update('[id="fmGame"]');
  });
  host.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if (!b) return;
    const {fmMetric,fmSpan,fmStat,fmView,fmSort}=b.dataset;
    if (views.some(([key])=>key===fmView)) {
      view=fmView;
      update(`[data-fm-view="${view}"]`);
    } else if (metrics.some(({key})=>key===fmSort)) {
      reverse=sort===fmSort&&!reverse;
      sort=fmSort;
      update(`[data-fm-sort="${sort}"]`);
    } else if (available?.includes(fmMetric)) {
      chosen=fmMetric;
      view='box';
      update(`[data-fm-metric="${chosen}"]`);
    } else if (periods.some(([n])=>n===Number(fmSpan))) {
      windowSize=Number(fmSpan);
      update(`[data-fm-span="${windowSize}"]`);
    } else if (card?.stats.includes(fmStat)) {
      stat=fmStat;
      update(`[data-fm-stat="${stat}"]`);
    }
  });
  return {render};
}

const pwSafe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const pwPct=x=>Math.round(100*x)+'%';
const pwBar=(x,label)=>`<div class="pw-bar"><i style="width:${Math.min(100,x*100)}%"></i></div><small>${label}</small>`;
function lineResults(values,entry){
 if(!entry.trim())return 'Enter a line to compare nearby totals.';
 const line=Number(entry),n=values.length;
 if(!Number.isFinite(line)||line<0||line>200||!Number.isInteger(line*2))return 'Use a whole or half number from 0 to 200.';
 return [line-.5,line,line+.5].filter(v=>v>=0).map(v=>{
   const wins=values.filter(x=>x>v).length,ties=values.filter(x=>x===v).length;
   const p=wins/n,z=1.96,q=1+z*z/n,mid=(p+z*z/(2*n))/q;
   const margin=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/q;
   return `<div class="pw-line ${line===v?'pw-current':''}"><b>Over ${v}</b> · ${wins}/${n} (${pwPct(p)}) · ${ties} tied
    ${pwBar(p,'95% interval '+pwPct(mid-margin)+' – '+pwPct(mid+margin))}</div>`;
 }).join('')+'<p>Recent appearance rates, including ties in the denominator. Wilson intervals assume independent games. These are small samples, not calibrated future probabilities.</p>';
}
function propReport(){
 const rows=liveGrades.view(D.propHistory||[]),played=rows.filter(p=>Number.isFinite(p.value)),r=D.propReplay;
 const mean=f=>played.reduce((s,p)=>s+f(p),0)/played.length;
 const counts=['Win','Loss','Push','Void','Ungraded'].map(k=>`<span><b>${rows.filter(p=>p.result===k).length}</b>${k}</span>`).join('');
 const stats=[...new Set(played.map(p=>p.stat))].map(k=>{
   const a=played.filter(p=>p.stat===k),err=key=>(a.reduce((s,p)=>s+Math.abs(p.value-p[key]),0)/a.length).toFixed(2);
   return `<p>${pwSafe(k)} · n=${a.length} · average miss ${err('x')} vs ${err('base')} recent baseline</p>`;
 }).join('');
 return `<details class="pw-report"><summary>Prop report card · ${rows.length} saved · ${rows.filter(r=>r.live).length} live finals</summary>
 <p>First same-day watch saved before scheduled tip (ET). Daily results through ${D.boxDate}. Individual games are checked separately during game windows. This tab looks for published finals every two minutes. GitHub scheduling and ESPN corrections may delay results. Missing or conflicting boxes stay pending until verified. Over the model threshold wins, equal pushes. Confirmed DNPs void. Missing finals or player rows stay ungraded. History depends on the build cache.</p>
 <div aria-live="polite">${rows.filter(p=>p.live).map(p=>`<p><b>${pwSafe(p.a)} @ ${pwSafe(p.b)} · ${p.result}</b> · ${pwSafe(p.name)} · ${p.value??'DNP'} ${pwSafe(p.stat)} (over ${p.line})</p>`).join('')}</div><div class="pw-count">${counts}</div>
 ${played.length?`<p>Over rate · ${pwPct(mean(p=>Number(p.result==='Win')))} observed vs ${pwPct(mean(p=>p.expected))} from pre-tip recent rates, including pushes (n=${played.length}). Averages alone cannot establish calibration.</p>${stats}`:'<p>No graded appearances yet. Calibration unknown.</p>'}
 ${rows.length?`<details><summary>Saved picks &amp; results</summary>${rows.slice().reverse().map(p=>`<p>v${pwSafe(p.version||"4.5")} · ${pwSafe(p.at)} · ${pwSafe(p.a)} @ ${pwSafe(p.b)} · ${pwSafe(p.name)} over ${p.line} ${pwSafe(p.stat)} · ${p.value??'—'} · ${p.result}${p.live?' · Verified final':''}</p>`).join('')}</details>`:''}
 ${r?`<h3>Historical replay</h3><p>Dec 8, 2026 through ${r.through} · ${r.games} games · ${r.missed} unscored picks. Rebuilt before each day using the log’s position labels, without historical injury reports. Separate from saved picks.</p>
 <table><caption>Average miss · lower is better</caption><thead><tr><th>Stat</th><th>Played</th><th>Forecast</th><th>Last 10</th></tr></thead><tbody>${r.rows.map(([k,n,b,x])=>`<tr><th>${k}</th><td>${n}</td><td>${x}</td><td>${b}</td></tr>`).join('')}</tbody></table>`:''}</details>`;
}
let propFaces;
function renderProps(){
 const host=$('propWatch'),rows=D.props?.picks[state.date];
 host.hidden=!slate();
 if(host.hidden)return;
 const stamp=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date());
 const status=D.props?.status, safe=pwSafe;
 propFaces??=createRosterPortraits(host,D.playerForm?.portraits,logo,hue);
 const cards=gamesInView().map(game=>{
   const [a,b,time]=game, p=rows?.[todays().indexOf(game)];
   const title=a+' @ '+b;
   if(!p)return '<div class="pw-pass"><b>'+title+'</b><p>'+(!rows?'Outside the forecast window or model unavailable.':'Pass · insufficient support after role, status and matchup checks.')+'</p></div>';
   const [name,t,g,k,x,base,min,sd,allowed,league,actual,normal,n,m,gp,id,values]=p;
   const def=t===a?b:a, role={G:'guards',F:'forwards',C:'centers'}[g];
   const archived=state.date+' '+time<=stamp;
   return `<details class="pw-game" ${state.game==='*'?'':'open'}>
    <summary><small>${title} · ${time} ET${archived?' · Archive':''}</small>
    <span class="pw-player">${propFaces.portrait({team:t,name})}<strong>${safe(name)} · ${t}</strong><b>Over ${Math.floor(x)} ${k}</b></span>
    <span class="pw-metric">Projection ${x} · Last ${m} avg ${base} · ${min} min</span>
    <span class="pw-link">Why this pick &amp; Line Explorer</span></summary>
    <div><p>Started the last three. Recent standard deviation ${sd} ${k}. The projection uses season production, recent minutes and a capped matchup adjustment.</p>
    <p>${def} allowed ${allowed} ${k} per game to all ${role} combined over ${gp} games, ${(100*(allowed/league-1)).toFixed(1)}% above the league average of ${league}.</p>
    <p>Across ${def}’s last 8 verified games, opposing starting ${role} averaged <strong>${actual} vs ${normal}</strong> before facing them (${n} qualifying appearances of 20+ minutes, compared with each player’s previous 6–10 games).</p>
    <div class="pw-chart" aria-label="Last ${m} games, oldest first">${values.map(v=>`<span><i style="height:${36*v/Math.max(...values,1)}px"></i>${v}</span>`).join('')}</div>
    ${injuryPanel(p,archived)}
    ${thresholds(k,x,values)}
    ${privateOptions(state.date,a,b,p,archived)}
    <label>Line Explorer · ${k}<input type="number" min="0" max="200" step="0.5" inputmode="decimal" placeholder="Your line" data-pw="${todays().indexOf(game)}"></label>
    <div aria-live="polite">Enter a line to compare nearby totals.</div></div>
   </details>`;
 }).join('');
 const count=gamesInView().filter(game=>rows?.[todays().indexOf(game)]).length;
 host.innerHTML=`<details class="pw-main" ${state.game==='*'?'':'open'}><summary><span>Player prop watch</span> <b>${count} of ${gamesInView().length} games</b></summary>
 <p>Experimental · Over thresholds use the projection rounded down. Model benchmarks only. No proven edge. Stats through ${D.boxDate}.</p>
 <p>${status?'Excluded listed players · ESPN '+safe(status)+' injury snapshot.':'Injury report unavailable.'} ${D.props?.fresh&&Date.now()-Date.parse(status)<21600000?'':'Stale or unknown availability. '}Confirm starters before tip.</p>
 <div class="pw-grid">${cards||'No games scheduled.'}</div></details>${propReport()}${privateRecord()}`;
 host.oninput=({target})=>{
   if(target.dataset.pw===undefined)return;
   target.parentElement.nextElementSibling.innerHTML=lineResults(rows[target.dataset.pw][16],target.value);
 };
}
function injuryPanel(p,archived){
 const context=p[17];
 if(!context)return '';
 const summary=s=>s? `${s.value} ± ${s.se?.toFixed(2)??'—'} · n=${s.n} · ${s.min} min · ${s.rate}/36 · ${s.touches} plays/36`:'No qualifying games';
 const valid=D.props.fresh&&(archived||Date.now()-Date.parse(D.props.status)<21600000);
 return `<details class="pw-context"><summary>Rotation check · ${context.role}</summary>
 <p>${valid?'ESPN at build':'Stale or unknown · historical context only'} · ${pwSafe(D.props.status||'No report')}. Projection held. Absences can overlap and these splits do not establish causation.</p>
 ${context.notes.map(r=>`<p><b>${pwSafe(r.name)} · ${r.team} · ${r.status}</b> · ${r.mpg} MPG<br>${r.defense?'Opponent position allowed':'Starter production'} · ${p[3]} · ${r.reason}<br>With · ${summary(r.withPlayer)}<br>Without · ${summary(r.without)}</p>`).join('')||'<p>No verified high-minute absence comparison.</p>'}
 <small>With requires 15+ minutes, without a reported absence (may include rest). Starter games require 20+ minutes. ± one standard error. Plays approximate shots + 0.44 × free throws + turnovers per 36 minutes.</small></details>`;
}
function thresholds(k,x,values){
 const step={PTS:5,AST:2,REB:2}[k]||1,start=Math.max(step,(Math.floor(x/step)-1)*step);
 return '<p>Model ladder · recent games · N+ includes N</p><div class="pw-steps">'+[start,start+step,start+2*step].map(n=>`<span><b>${n}+ ${k}</b><br>${values.filter(v=>v>=n).length}/${values.length}</span>`).join('')+'</div>';
}
function privateQuotes(){
 return globalThis.location?.protocol==='file:'?D.personal:null;
}
function privateOptions(date,a,b,p,archived){
 const data=privateQuotes();
 if(!data)return '<p>Model only · Kalshi listings available only in the private local viewer.</p>';
 const rows=data.live[[date,a,b].join('/')];
 if(archived||!rows?.length||Date.now()-Date.parse(rows[0].at)>300000)return '<p>Pass · no fresh verified pre-tip market. Refresh the local viewer.</p>';
 return '<section data-expiry="'+(Date.parse(rows[0].at)+300000)+'"><h3>Kalshi · nearest supported thresholds</h3><p>Snapshot '+pwSafe(rows[0].at)+' · USD bid / ask · expires in five minutes. Select a threshold to explore its equivalent over line.</p>'+rows.map(q=>`<details class="pw-context"><summary>${pwSafe(q.title)} · ${p[16].filter(x=>x>=q.n).length}/${p[16].length} recent</summary>${quoteText(q)}<button type="button" data-level="${q.n-.5}">Explore ${q.n}+</button></details>`).join('');
}
function quoteText(q){
 return '<p>'+pwSafe('Yes '+q.prices.slice(0,2).join(' / ')+' · No '+q.prices.slice(2).join(' / ')+' · Yes spread $'+(+q.prices[1]-q.prices[0]).toFixed(4)+' · volume '+q.volume+' · '+q.ticker+' · updated '+q.updated)+'</p><p>'+pwSafe(q.rules)+'</p>';
}
function privateRecord(){
 const data=privateQuotes();
 if(!data)return '';
 return '<details class="pw-report"><summary>Private Kalshi record · first quote per game</summary><p>Official binary settlements only. Fair-price and unresolved markets remain ungraded.</p>'+Object.values(data.saved).map(q=>`<details><summary>${pwSafe(q.title+' · '+q.at+' · '+q.grade)}</summary>${quoteText(q)}</details>`).join('')+'</details>';
}
globalThis.document?.addEventListener?.('click',e=>{
 if(!e.target.matches('#propWatch button[data-level]'))return;
 const input=e.target.closest('.pw-game').querySelector('input[data-pw]');
 input.value=e.target.dataset.level;
 input.dispatchEvent(new Event('input',{bubbles:true}));
 input.focus();
});
if(globalThis.location?.protocol==='file:')setInterval(()=>{
 for(const box of document.querySelectorAll('#propWatch [data-expiry]')){
   if(Date.now()>=Number(box.dataset.expiry))box.replaceWith('Quote expired · refresh the private viewer.');
 }
},1000);

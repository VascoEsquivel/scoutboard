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
function propClock(){
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date());
}
function propBadge(p,stamp=propClock()){
 const unit=p.stat==='3PM'?'threes':pwSafe(p.stat);
 const final={Win:['✓ Hit','hit'],Loss:['× Miss','miss'],Push:['= Push','push'],Void:['– Void','void']}[p.result];
 const phase=p.at?liveGrades.phase(p):'';
 const checked=!final&&phase?liveGrades.checked(p):'';
 const scheduled=p.date+' '+p.tip>stamp;
 const game=final?'Final · verified':phase==='live'?'● Live':phase==='checking'?'Final · verifying':phase==='stale'?'Status stale':scheduled?'Scheduled':'Status unavailable';
 const [label,tone]=final||(!p.at?['Preview','wait']:phase==='checking'?['Verifying','push']:scheduled&&!phase?['Locked','wait']:['Pending','wait']);
 return `<span class="pw-state"><span class="pw-phase ${!final&&phase==='live'?'on':''}">${game}</span><b class="pw-chip ${tone}">${label}</b></span>
 ${checked?`<small>Scoreboard · ${checked}</small>`:''}<span class="pw-result"><strong>${final?(p.result==='Void'?'DNP':p.value+' '+unit):'Over '+p.line+' '+unit}</strong>
 <span>${final?'Over '+p.line+' '+unit:'Projection '+p.x}</span></span>`;
}
function refreshPropBadges(){
 const rows=liveGrades.view(D.propHistory||[]);
 document.querySelectorAll('#propWatch [data-pick-at]').forEach(node=>{
   const p=rows.find(r=>r.at===node.dataset.pickAt&&r.a===node.dataset.away&&r.date===node.dataset.day);
   if(p){
     const html=propBadge(p);
     if(node.innerHTML!==html)node.innerHTML=html;
   }
 });
}
function propStatus(p){
 return `<span class="pw-status" aria-live="polite" ${p.at?`data-pick-at="${p.at}" data-away="${p.a}" data-day="${p.date}"`:''}>${propBadge(p)}</span>`;
}
function lockedPick(rows,date,a,b){
 const matches=rows.filter(p=>p.date===date&&p.a===a&&p.b===b&&p.cut<date&&p.at);
 return matches.length===1?matches[0]:null;
}
function propReport(){
 const rows=liveGrades.view(D.propHistory||[]),played=rows.filter(p=>Number.isFinite(p.value)),r=D.propReplay;
 const mean=f=>played.reduce((s,p)=>s+f(p),0)/played.length;
 const counts=['Win','Loss','Push','Void','Ungraded'].map(k=>`<span><b>${rows.filter(p=>p.result===k).length}</b>${({Win:'Hits',Loss:'Misses',Ungraded:'Pending'})[k]||k}</span>`).join('');
 const stats=[...new Set(played.map(p=>p.stat))].map(k=>{
   const a=played.filter(p=>p.stat===k),err=key=>(a.reduce((s,p)=>s+Math.abs(p.value-p[key]),0)/a.length).toFixed(2);
   return `<p>${pwSafe(k)} · n=${a.length} · average miss ${err('x')} vs ${err('base')} recent baseline</p>`;
 }).join('');
 return `<details class="pw-report"><summary>Prop report card · ${rows.length} saved</summary>
 <div class="pw-count">${counts}</div>
 <div class="pw-history" tabindex="0" role="region" aria-label="Saved picks by date">${rows.slice().sort((a,b)=>b.date.localeCompare(a.date)||a.tip.localeCompare(b.tip)).map((p,i,list)=>`${list[i-1]?.date===p.date?'':'<b style="grid-column:1/-1">'+p.date+' · ET</b>'}<article><small>${p.a} @ ${p.b} · ${p.tip} ET</small><strong>${pwSafe(p.name)}</strong>${propStatus(p)}<small>v${pwSafe(p.version||'4.5')} · Saved ${pwSafe(p.at.slice(11,16))} UTC</small></article>`).join('')}</div>
 <details><summary>Grading rules &amp; accuracy</summary>
 <p>First pre-tip pick only. Above the line hits, equal pushes, DNP voids. Missing or conflicting boxes stay pending. Daily history through ${D.boxDate}.</p>
 <p>Checks for published updates every two minutes. Game status may lag. Archive retention depends on the build cache.</p>
 ${played.length?`<p>Over rate · ${pwPct(mean(p=>Number(p.result==='Win')))} observed vs ${pwPct(mean(p=>p.expected))} from pre-tip recent rates, including pushes (n=${played.length}). Averages alone cannot establish calibration.</p>${stats}`:'<p>No graded appearances yet. Calibration unknown.</p>'}
 </details>
 ${r?`<h3>Historical replay</h3><p>Dec 8, 2026 through ${r.through} · ${r.games} games · ${r.missed} unscored picks. Rebuilt before each day using the log’s position labels, without historical injury reports. Separate from saved picks.</p>
 <table><caption>Average miss · lower is better</caption><thead><tr><th>Stat</th><th>Played</th><th>Forecast</th><th>Last 10</th></tr></thead><tbody>${r.rows.map(([k,n,b,x])=>`<tr><th>${k}</th><td>${n}</td><td>${x}</td><td>${b}</td></tr>`).join('')}</tbody></table>`:''}</details>`;
}
let propFaces;
function renderProps(){
 const host=$('propWatch'),rows=D.props?.picks[state.date];
 host.hidden=!slate();
 if(host.hidden)return;
 const stamp=propClock(),status=D.props?.status,safe=pwSafe;
 const saved=liveGrades.view(D.propHistory||[]);
 propFaces??=createRosterPortraits(host,D.playerForm?.portraits,logo,hue);
 const feature=todays().map(([a,b])=>lockedPick(saved,state.date,a,b)).find(Boolean);
 let count=0;
 const cards=gamesInView().map(game=>{
   const [a,b,time]=game,p=rows?.[todays().indexOf(game)],title=a+' @ '+b;
   const locked=lockedPick(saved,state.date,a,b);
   const archived=state.date+' '+time<=stamp;
   if(!locked&&(!p||archived))return `<div class="pw-pass"><b>${title} · ${time} ET</b><p>${archived?'No saved pre-tip pick':!rows?'Forecast unavailable':'Pass · insufficient support'}</p></div>`;
   count++;
   const pick=locked||{date:state.date,a,b,tip:time,name:p[0],team:p[1],stat:p[3],line:Math.floor(p[4]),x:p[4]};
   const featured=locked&&feature===locked;
   const head=`<article class="pw-game ${featured?'pw-feature':''}">
    ${featured?'<div class="pw-kicker">Pick of the Day <small>First locked matchup</small></div>':''}
    <small>${title} · ${pick.tip} ET</small>
    <span class="pw-player">${propFaces.portrait({team:pick.team,name:pick.name})}<strong>${safe(pick.name)} · ${pick.team}</strong></span>
    ${propStatus(pick)}`;
   const note=`<small>${locked?'Locked '+safe(locked.at.slice(11,16))+' UTC · Projection '+locked.x+' · Prior avg '+locked.base:'Preview only'}</small>`;
   if(!p||archived||locked&&(locked.id!==p[15]||locked.team!==p[1]||locked.stat!==p[3]||locked.name!==p[0]||locked.line!==Math.floor(p[4])))return head+note+'</article>';
   const [name,t,g,k,x,base,min,sd,allowed,league,actual,normal,n,m,gp,id,values]=p;
   const def=t===a?b:a,role={G:'guards',F:'forwards',C:'centers'}[g];
   return head+`<details ${state.game==='*'?'':'open'}><summary class="pw-link">Matchup &amp; Line Explorer</summary>
    <div>${note}
    <div class="pw-steps"><span>Last ${m}<br><b>${base}</b></span><span>Minutes<br><b>${min}</b></span><span>Std. dev.<br><b>${sd}</b></span></div>
    <p><b>${def} vs ${role} combined</b> · ${allowed} ${k} allowed per game vs ${league} league average (${Math.abs(100*(allowed/league-1)).toFixed(1)}% ${allowed<league?'below':'above'}, ${gp} games).</p>
    <p><b>Per starter</b> · ${actual} vs ${normal} usual ${k}. Last 8 games, ${n} starts of 20+ minutes vs each player’s prior 6–10 games.</p>
    <div class="pw-chart" aria-label="Last ${m} games, oldest first">${values.map(v=>`<span><i style="height:${36*v/Math.max(...values,1)}px"></i>${v}</span>`).join('')}</div>
    ${injuryPanel(p,archived)}
    ${thresholds(k,x,values)}
    ${privateOptions(state.date,a,b,p,archived)}
    <label>Line Explorer · ${k}<input type="number" min="0" max="200" step="0.5" inputmode="decimal" placeholder="Your line" data-pw="${todays().indexOf(game)}"></label>
    <div aria-live="polite">Enter a line to compare nearby totals.</div></div>
   </details></article>`;
 }).join('');
 host.innerHTML=`<div class="pw-main"><div class="pw-heading">Player prop watch <button type="button" data-pw-back>Filters ↑</button><small>${count} of ${gamesInView().length} games · ${state.date}</small></div>
 <div class="pw-grid">${cards||'No games scheduled.'}</div>
 <details class="pw-info"><summary>Model &amp; availability · stats through ${D.boxDate}</summary>
 <p>Experimental model lines use the projection rounded down. No proven edge. Live labels reflect the last scoreboard check, up to 20 minutes ago.</p>
 <p>${status?'Excluded listed players · ESPN '+safe(status)+' injury snapshot.':'Injury report unavailable.'} ${D.props?.fresh&&Date.now()-Date.parse(status)<21600000?'':'Stale or unknown availability. '}Confirm starters before tip.</p></details></div>${propReport()}${privateRecord()}`;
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

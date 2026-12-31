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
 const rows=D.propHistory||[],played=rows.filter(p=>Number.isFinite(p.value)),r=D.propReplay;
 const mean=f=>played.reduce((s,p)=>s+f(p),0)/played.length;
 const counts=['Win','Loss','Push','Void','Ungraded'].map(k=>`<span><b>${rows.filter(p=>p.result===k).length}</b>${k}</span>`).join('');
 const stats=[...new Set(played.map(p=>p.stat))].map(k=>{
   const a=played.filter(p=>p.stat===k),err=key=>(a.reduce((s,p)=>s+Math.abs(p.value-p[key]),0)/a.length).toFixed(2);
   return `<p>${pwSafe(k)} · n=${a.length} · average miss ${err('x')} vs ${err('base')} recent baseline</p>`;
 }).join('');
 return `<details class="pw-report"><summary>Prop report card · ${rows.length} saved</summary>
 <p>First same-day watch saved before scheduled tip (ET). Results through ${D.boxDate}. Over the model threshold wins, equal pushes. Confirmed DNPs void. Missing finals or player rows stay ungraded. History depends on the build cache.</p>
 <div class="pw-count">${counts}</div>
 ${played.length?`<p>Over rate · ${pwPct(mean(p=>Number(p.result==='Win')))} observed vs ${pwPct(mean(p=>p.expected))} from pre-tip recent rates, including pushes (n=${played.length}). Averages alone cannot establish calibration.</p>${stats}`:'<p>No graded appearances yet. Calibration unknown.</p>'}
 ${rows.length?`<details><summary>Saved picks &amp; results</summary>${rows.slice().reverse().map(p=>`<p>${pwSafe(p.at)} · ${pwSafe(p.a)} @ ${pwSafe(p.b)} · ${pwSafe(p.name)} over ${p.line} ${pwSafe(p.stat)} · ${p.value??'—'} · ${p.result}</p>`).join('')}</details>`:''}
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
    <label>Line Explorer · ${k}<input type="number" min="0" max="200" step="0.5" inputmode="decimal" placeholder="Your line" data-pw="${todays().indexOf(game)}"></label>
    <div aria-live="polite">Enter a line to compare nearby totals.</div></div>
   </details>`;
 }).join('');
 const count=gamesInView().filter(game=>rows?.[todays().indexOf(game)]).length;
 host.innerHTML=`<details class="pw-main" ${state.game==='*'?'':'open'}><summary><span>Player prop watch</span> <b>${count} of ${gamesInView().length} games</b></summary>
 <p>Experimental · Over thresholds use the projection rounded down. No sportsbook lines or proven edge. Stats through ${D.boxDate}.</p>
 <p>${status?'Excluded players listed in ESPN’s '+safe(status)+' injury snapshot.':'Injury report unavailable.'} Confirm availability and starters before tip.</p>
 <div class="pw-grid">${cards||'No games scheduled.'}</div></details>${propReport()}`;
 host.oninput=({target})=>{
   if(target.dataset.pw===undefined)return;
   target.parentElement.nextElementSibling.innerHTML=lineResults(rows[target.dataset.pw][16],target.value);
 };
}

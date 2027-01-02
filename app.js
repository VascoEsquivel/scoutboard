
'use strict';
const $=key=>document.getElementById(key);
const D=JSON.parse($('payload').textContent),images=JSON.parse($('logos').textContent);
const E=createScoutEngine(D,createMatchupModel(D)),{teams,games,box}=D,league=Object.keys(teams),dates=Object.keys(games).sort();
const sym={
 floor:'<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M9 4v6h6V4M5 4v2a7 7 0 0 0 14 0V4M9 20a3 3 0 0 1 6 0"/>',
 jersey:'<path d="M8 3 3 5v6l2 1v9h14v-9l2-1V5l-5-2a4 4 0 0 1-8 0Z"/><path d="m10.5 12 1.5-1v6"/>',
 grid:'<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
 list:'<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v4M16.5 3v4M3 10h18M8 14h1m3 0h1m3 0h.3M8 17h1m3 0h1"/>',
 chev:'<path d="m6 9 6 6 6-6"/>',next:'<path d="m9 6 6 6-6 6"/>',prev:'<path d="m15 6-6 6 6 6"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 download:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
 filter:'<path d="M3 6h18M6 12h12m-9 6h6"/>',
 duel:'<path d="M3 7h17l-4-4M21 17H4l4 4"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.7"/><path d="m16 16 4.5 4.5"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/>',
 star:'<path d="m12 2.8 2.9 6 6.6.9-4.8 4.7 1.1 6.6-5.8-3.1L6.2 21l1.1-6.6-4.8-4.7 6.6-.9Z"/>',
 target:'<circle cx="12" cy="12" r="8.3"/><circle cx="12" cy="12" r="3.2"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>',
 trend:'<path d="m3 17 6-7 4 4 8-9M15 5h6v6"/>',
 rank:'<path d="M4 20v-5m5 5V9m5 11V4m5 16V7"/>',
 board:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M4 10h16M10 10v11M15 10v11"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
};
const ico=k=>`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${sym[k]}</svg>`;
const full=t=>teams[t][0],nick=t=>teams[t][1],hue=t=>teams[t][2],logo=t=>`<img class="crest" src="${images[t]}" alt="" draggable="false">`;
const windows=['Season','Last 10','Last 5'];
// A player has one of five positions. Every number covers all opposing guards, forwards or centers.
const positions=['PG','SG','SF','PF','C'];
const roles={ALL:'All positions',G:'Guards',F:'Forwards',C:'Centers'},groups=['G','F','C'],one={G:'Guard',F:'Forward',C:'Center'};
const views={...roles,ALL:'Team totals',THREE:'All 3 positions'};
const m={
 fp:['FP','Fantasy points','fantasy points'],
 pm:['3PM','Threes made','made threes'],pa:['3PA','Three-point attempts','three-point attempts'],pct:['3P%','Three-point accuracy','three-point shooting'],
 reb:['REB','Rebounds','rebounds'],or:['OREB','Offensive rebounds','offensive rebounds'],dr:['DREB','Defensive rebounds','defensive rebounds'],
 astg:['G AST','Guard assists','assists to guards'],pts:['PTS','Points','points'],ast:['AST','Assists','assists'],stl:['STL','Steals','steals'],blk:['BLK','Blocks','blocks'],tov:['TOV','Turnovers','turnovers'],
 om:['Open 3PM','Open threes made','open threes made'],oa:['Open 3PA','Open threes','open three-point attempts'],op:['Open 3P%','Open 3P%','open three-point shooting'],
 wm:['Wide 3PM','Wide-open makes','wide-open threes made'],wa:['Wide 3PA','Wide-open threes','wide-open three-point attempts'],wp:['Wide 3P%','Wide-open 3P%','wide-open three-point shooting'],
 bpp:['BH PPP','Ball handler PPP','points per ball handler possession'],rpp:['Roll PPP','Roll man PPP','points per roll man possession'],
 bvol:['BH poss','Handler plays','ball handler possessions'],rvol:['Roll poss','Roll man plays','roll man possessions'],
 bfreq:['BH freq','Handler frequency','ball handler frequency'],rfreq:['Roll freq','Roll man frequency','roll man frequency'],
 rebg:['G REB','Guard rebounds','guard rebounds'],rebf:['F REB','Forward rebounds','forward rebounds'],rebc:['C REB','Center rebounds','center rebounds']
};
const pnrs=['bpp','bvol','bfreq','rpp','rvol','rfreq'],tracked=['oa','om','op','wa','wm','wp'],poscols=['pts','reb','ast','pm','stl','blk','tov'];
const categories=[
 ['Overview',['pm','pa','pct','reb','or','astg','oa','wa','bpp','rpp']],
 ['Threes',['pm','pa','pct','om','oa','op','wm','wa','wp'],['pm','pa','pct']],
 ['Rebounds',['reb','or','dr','rebg','rebf','rebc'],['reb','or','dr']],
 ['Open shots',tracked,['oa','wa','om','wm']],
 ['Pick & roll',pnrs,['bpp','rpp']]
].map(([title,keys,top])=>[title,keys.filter(k=>D.dv||!E.split(k)),top]);
const positionStats=poscols.filter(k=>k!=='tov');
const posCats=[['Overview',poscols,['pts','ast','pm','reb']],...positionStats.map(k=>[k==='pm'?'Threes':m[k][1],[k,...poscols.filter(j=>j!==k)],[k]])];
const defensivePlay=k=>k==='stl'||k==='blk';
const positionGap=x=>Math.abs(x)<.005?'0.00':(x>0?'+':'')+x.toFixed(2);
const positionMeanText=(v,k,p)=>p==='ALL'||!Number.isFinite(v)?valueText(v,k):v.toFixed(2);
const isPpp=k=>k==='bpp'||k==='rpp',percent=k=>['pct','op','wp','bfreq','rfreq'].includes(k),
 seasonal=(k,p)=>p!=='ALL'||pnrs.includes(k)||!!E.split(k),
 valueText=(n,k)=>Number.isFinite(n)?n.toFixed(isPpp(k)?2:1)+(percent(k)?'%':''):'–',
 diffText=(n,k)=>{const digits=isPpp(k)?2:1,v=+n.toFixed(digits);return (v<0?'−':v>0?'+':'')+Math.abs(v).toFixed(digits)+(percent(k)?' pp':'')},
 liftText=n=>`${n>=.5?'+':n<=-.5?'−':''}${Math.round(Math.abs(n))}%`,
 ranking=r=>r<=5?1:r<=10?2:r<=20?3:r<=25?4:5,
 dateText=(d,day=false,year=false)=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',weekday:day?'short':undefined,month:'short',day:'numeric',year:year?'numeric':undefined}),
 time=h=>`${+h.slice(0,2)%12||12}${h.endsWith('00')?'':h.slice(2)} ${+h.slice(0,2)<12?'AM':'PM'}`;
const nowET=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
const initial=()=>({scope:'slate',date:dates.includes(nowET)?nowET:D.date,game:'*',att:'',p:'ALL',teamCat:0,posCat:0,range:0,mode:'value',sort:'rating',desc:true,q:''});
let state=initial(),drawer=null,lastOpener=null,toastTimer,saved=new Set(),persistent=true;
try{const a=JSON.parse(localStorage.getItem('scoutboard.favorites.v2')||'[]');saved=new Set(a.filter(t=>league.includes(t)))}catch{persistent=false}
const teamView=()=>state.p==='ALL', three=()=>state.p==='THREE',
 subject=()=>views[state.p], category=()=>teamView()?categories[state.teamCat]:posCats[state.posCat],
 currentCat=()=>teamView()?state.teamCat:state.posCat, fixed=()=>!teamView()||state.teamCat===4, sampleWind=()=>fixed()?0:state.range;
const slate=()=>state.scope==='slate', listing=()=>state.scope==='saved', todays=()=>games[state.date];
const gamesInView=()=>state.game==='*'?todays():[todays()[+state.game]];
const matchOf=t=>todays().find(g=>g[0]===t||g[1]===t);
const oppOf=t=>{if(!slate())return state.att||null;const row=matchOf(t);return row?row[row[0]===t?1:0]:null};
const rowCaption=t=>{const g=matchOf(t);return slate()?`${t===g[0]?'@':'vs'} ${oppOf(t)} · ${time(g[2])}`:state.att?`vs ${state.att} · Custom`:`${t} · ${box[t].gp} GP`};
function inScope(){
 return slate()?gamesInView().flatMap(g=>g.slice(0,2)):league.filter(t=>t!==state.att&&(!listing()||saved.has(t)))
}
function filtered(){
 const q=state.q.trim().toLowerCase();return inScope().filter(t=>!q||`${t} ${full(t)} ${nick(t)}`.toLowerCase().includes(q))
}
// Rank each group using the league distribution for that same group and stat.
const roleCache=new Map();
function roleRows(t){
 const key=[t,oppOf(t),state.posCat].join('/');
 if(!roleCache.has(key)){
  const rows=groups.map(p=>E.recommend(t,oppOf(t),0,p,category()[2])[0]);
  roleCache.set(key,rows)
 }
 return roleCache.get(key);
}
function candidates(t){
 const keys=category()[2]||category()[1];
 return three()?groups.flatMap(p=>E.recommend(t,oppOf(t),0,p,keys)).sort((a,b)=>b.score-a.score)
  :E.recommend(t,oppOf(t),sampleWind(),state.p,keys)
}
const topFor=t=>three()?roleRows(t).reduce((best,r)=>r.score>best.score?r:best):candidates(t)[0];
const roleRow=(t,p)=>roleRows(t)[groups.indexOf(p)];
const topList=ids=>ids.map(topFor).filter(Boolean).sort((a,b)=>b.score-a.score||full(a.t).localeCompare(full(b.t)));
const orderList=()=>{
 const f=filtered(),by=state.sort;
 const metric=t=>{
   if(by==='rating')return topFor(t)?.score??-1;
   if(three())return currentCat()?roleRow(t,by).v:roleRow(t,by).score;
   return E.value(t,by,sampleWind(),state.p)
 };
 return f.sort((a,b)=>(by==='name'?full(a).localeCompare(full(b)):metric(a)-metric(b))*(state.desc?-1:1)||full(a).localeCompare(full(b)))
};
const label=(a,short=false)=>{
 const names={pm:'Threes',pa:'3PT volume',pct:'3PT shooting',or:'Offensive boards',dr:'Defensive boards',oa:'Open threes',wa:'Wide-open threes',bpp:'P&R handler',rpp:'P&R roll man'};
 const v=names[a.k]||m[a.k][1];
 return a.p!=='ALL'?(short?v:`${one[a.p]} ${v.toLowerCase()}`):v;
};
const roleHint=a=>a.p==='ALL'?'':` to ${roles[a.p].toLowerCase()}`;
// With the model on, a position rating carries adj: its size after adjusting for
// opponents and how sure that is. Without it, these views keep the raw allowance.
const statWord=k=>m[E.split(k)?.[1]??k][2];
const adjTone=a=>a.adj.text==='0.0%'?'':a.adj.lift>0?'warm':'cool';
const adjNote=a=>`${a.adj.text} adjusted, ${a.adj.likely}`;
const adjSure=a=>a.adj.sized&&a.adj.sure!==null?[a.adj.sure+'%','Likely real']:['–',a.adj.sized?'No clear effect':'Size under review'];
function adjText(a){
 const {who,lift,text,sure,likely}=a.adj,stat=statWord(a.k),size=text.replace(/^[+−]/,'');
 if(sure===null)return `After adjusting for opponents, the ${nick(a.t)} have no detectable effect on ${stat} by ${who}.`;
 return `After adjusting for opponents, ${who} get ${size==='0.0%'?'about as many':size+(lift>0?' more':' fewer')} ${stat} ${size==='0.0%'?'as':'than'} average against the ${nick(a.t)} (${likely}).`
}
// Why position views lack ratings, or numbers altogether.
const paused=D.dv?'Model paused. Position ratings use raw allowances and the earlier rules.':'Position numbers unavailable. ESPN’s player lines could not be verified, so this edition has team totals only.';
function verb(a){
 const info=`${valueText(a.v,a.k)} ${m[a.k][2]}`;
 if(isPpp(a.k))return `allow ${valueText(a.v,a.k)} points per possession when the ${a.k==='bpp'?'ball handler':'roll man'} finishes a pick & roll`;
 if(percent(a.k))return a.k.endsWith('freq')?`face a ${valueText(a.v,a.k)} ${m[a.k][2]}`:`allow ${valueText(a.v,a.k)} shooting on ${a.k==='op'?'open threes':a.k==='wp'?'wide-open threes':'three-pointers'}`;
 return `allow ${info}${roleHint(a)} per game`;
}
function recommendation(a){
 if(!a)return '';
 const who=a.opp?nick(a.opp):null;
 
 const defense=nick(a.t),r=a.rank;
 let text='';
 if(a.k==='tov'){
   return `${roles[a.p]} average ${a.v.toFixed(1)} turnovers against the ${defense}. A higher number is a ball-security risk for the offense.`
 }
 if(a.p!=='ALL'&&defensivePlay(a.k)){
   const action=a.k==='stl'?'when the '+defense+' have the ball':'on shots by the '+defense;
   return `Opposing ${roles[a.p].toLowerCase()} combine for ${valueText(a.v,a.k)} ${m[a.k][2]} per game ${action}.`
 }
 if(a.offStrong&&a.lift>0)text=`The ${who} rank #${a.offRank} in ${m[a.k][2]}. The ${defense} ${verb(a)}, #${r} in the NBA.`;
 else if(a.offRank&&a.offRank>=21&&a.lift>0)text=`The ${defense} ${verb(a)}, but the ${who} rank #${a.offRank} on offense in this category.`;
 else if(E.split(a.k)||a.p!=='ALL')text=`The ${defense} ${verb(a)}. ${r===1?'That’s the most in the NBA.':r<=5?'That’s a top-five allowance.':''}`;
 else text=`The ${defense} ${verb(a)}.`;
 return text.trim()
}
const chip=a=>`<span class="tier ${a.tier.toLowerCase()}">${a.adj?.label??a.tier}</span>`;
const sampleLabel=a=>`${windows[a.w]} · ${a.sample}${tracked.includes(a.k)?' tracked':''} games`+(tracked.includes(a.k)?' through '+dateText(D.trackingDate):pnrs.includes(a.k)?' through '+dateText(D.playDate):a.p!=='ALL'||E.split(a.k)?' through '+dateText(D.positionDate):'');
function pin(t){
 const yes=saved.has(t);
 return `<button class="pin ${yes?'chosen':''}" data-pin="${t}" aria-label="${yes?'Remove':'Add'} ${full(t)} ${yes?'from':'to'} watchlist" title="${yes?'Remove from':'Add to'} watchlist" aria-pressed="${yes}">${ico('star')}</button>`
}
function notify(s){
 $('toast').textContent=s;$('toast').hidden=false;$('live').textContent=s;
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true},2550)
}

const court=`<svg class="scheme" viewBox="0 0 390 280" fill="none" stroke="currentColor" stroke-width="1.1" aria-hidden="true">
<defs><pattern id="halftone" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1" fill="currentColor" stroke="none"/></pattern></defs>
<path fill="url(#halftone)" opacity=".5" stroke="none" d="M10 0h390v280H0z"/>
<g transform="translate(228 130) rotate(-29)">
<path stroke-width="2" d="M104 -240v480M-315 -180H104M-315 180H104"/>
<path stroke-width="2" d="M104 -147H4a151 151 0 1 0 0 294H104"/>
<path d="M104 -52H-20V52H104M-20 -39a39 39 0 1 0 0 78M77 -19v38M71 -25a25 25 0 0 0 0 50"/>
<path stroke-dasharray="4 5" d="M-20 -39a39 39 0 0 1 0 78"/>
<path d="M-5 -53v-8M14 -53v-8M33 -53v-8M49 -53v-8M-5 53v8M14 53v8M33 53v8M49 53v8M-75 -180v15M-75 180v-15"/>
<circle cx="69" r="6"/><path stroke-width="2" d="M-104 -107l12 -12m-12 0 12 12M-76 121l12-12m-12 0 12 12"/>
<path stroke-dasharray="5 5" d="M-162 -4Q-174 -92 -118 -100M-160 34Q-163 113 -91 119"/>
<circle cx="-162" cy="16" r="8" stroke-width="2"/>
</g></svg>`;
function titleParts(a){
 const lead=a.opp?nick(a.opp):label(a);
 const what=a.opp?label(a):'vs '+nick(a.t);
 return [lead,what];
}
function headText(a){
 if(a.adj)return adjText(a);
 const target=nick(a.t);
 if(a.offStrong&&a.lift>0)return `The ${nick(a.opp)} rank #${a.offRank} on offense. The ${target} rank #${a.rank} in ${m[a.k][2]} allowed.`;
 if(a.offRank>=21&&a.lift>0)return `The ${target} rank #${a.rank} in ${m[a.k][2]} allowed, but the ${nick(a.opp)} rank #${a.offRank} in production.`;
 if(a.k==='astg')return a.rank===1?`The ${target} give up the most assists to guards in the NBA.`:`The ${target} rank #${a.rank} in assists allowed to guards.`;
 if(defensivePlay(a.k))return `The ${target} rank #${a.rank} in ${m[a.k][2]} recorded by opposing ${roles[a.p].toLowerCase()}.`;
 if(a.p!=='ALL')return a.rank===1?`The ${target} give up the most ${m[a.k][2]} to ${roles[a.p].toLowerCase()} in the NBA.`:`The ${target} rank #${a.rank} in ${m[a.k][2]} allowed to ${roles[a.p].toLowerCase()}.`;
 if(isPpp(a.k))return `The ${target} rank #${a.rank} in scoring allowed per ${a.k==='bpp'?'ball handler':'roll man'} possession.`;
 return `The ${target} rank #${a.rank} in ${m[a.k][2]} allowed.`
}
function matchupLabel(a){
 const g=matchOf(a.t);
 return slate()?`${g[0]} @ ${g[1]} <span>·</span> ${time(g[2])} ET`:a.opp?`${a.opp} vs ${a.t} <span>·</span> Custom`:`${a.t} defense <span>·</span> ${sampleLabel(a)}`;
}
const pickAttrs=a=>'data-open="'+a.t+'" data-key="'+a.k+'" data-pick="'+a.p+'"';
function summary(){
 renderLeaders();
 const top=topList(filtered()),primary=top[0];
 $('insights').hidden=!primary;
 if(!primary){$('insights').innerHTML='';return}
 const others=top.slice(1,3);
 const [lead,what]=titleParts(primary),pic=primary.opp||primary.t;
 const a=primary;
 const desc=a.adj&&a.adj.label!==a.tier?a.adj.label:primary.tier==='Target'?'Top target':primary.tier==='Watch'?'Worth watching':primary.tier==='Tough'?'Tough matchup':'No clear edge';
 const compare=a.adj?`<div class="statline">
  <div><strong>${valueText(a.v,a.k)}</strong><small>Raw allowance</small></div>
  <div class="${adjTone(a)}"><strong>${a.adj.text}</strong><small>Adjusted gap</small></div>
  <div><strong>${adjSure(a)[0]}</strong><small>${adjSure(a)[1]}</small></div>
 </div>`:`<div class="statline">
  <div><strong>${valueText(a.v,a.k)}</strong><small>${isPpp(a.k)?'PPP allowed':percent(a.k)?'Allowed':'Allowed / game'}</small></div>
  <div><strong>${positionMeanText(a.avg,a.k,a.p)}</strong><small>${a.p==='ALL'?'NBA average':one[a.p]+' average'}</small></div>
  <div class="${a.lift>0?'warm':'cool'}"><strong>${percent(a.k)?diffText(a.delta,a.k):liftText(a.lift)}</strong><small>vs league</small></div>
 </div>`;
 const main=`<button class="feature" ${pickAttrs(a)} aria-label="${desc}. ${lead} ${what}. See ${full(a.t)} breakdown." style="--club:${hue(pic)}">
  <div class="visual" aria-hidden="true">${court}<div class="aura"></div>${logo(pic)}</div>
  <div class="featuretext">
   <div class="overline"><span class="eyebrow ${a.tier.toLowerCase()}">${ico('target')}${desc}</span><span class="matchtxt">${matchupLabel(a)}${sampleWind()&&a.w===0?' · Season':''}</span></div>
   <h2 class="${lead.length+what.length>23?'long':''}">${lead} <span>${what}</span></h2>
   <p>${headText(a)}</p>
   ${compare}
  </div>
  <span class="inspect">${ico('board')}Breakdown</span>
 </button>`;
 const otherCard=r=>{
  const [name,stat]=titleParts(r);
  const pct=r.adj?r.adj.text:percent(r.k)?diffText(r.delta,r.k):liftText(r.lift);
  return `<button class="secondary" ${pickAttrs(r)} style="--club:${hue(r.opp||r.t)}">
    ${logo(r.opp||r.t)}
    <div class="secdata"><span class="eyebrow ${r.tier.toLowerCase()}"><s></s>${r.adj?.label??r.tier}${r.opp?' <em>vs '+r.t+'</em>':''}</span><b>${name} <span>${stat}</span></b>
    <small>${r.adj?`${r.t} allows ${valueText(r.v,r.k)} ${m[r.k][0]} raw · ${r.adj.likely}`:`${r.t} allows ${valueText(r.v,r.k)} ${m[r.k][0]} · #${r.rank}${sampleWind()&&r.w===0?' · Season':' NBA'}`}</small></div>
    <div class="minigap ${r.adj?adjTone(r):r.delta>=0?'warm':'cool'}">${pct}<small>${r.adj?'adjusted':'vs NBA'}</small></div>
   </button>`;
 };
 const both=slate()&&others.length===1&&a.opp===others[0].t&&others[0].opp===a.t;
 const right=others.length?`<div class="sides${others.length===1&&!both?' single':''}">${others.map(otherCard).join('')}${both?alternate(a,others[0]):''}</div>`:'';
 $('insights').innerHTML=main+right;
 $('insights').classList.toggle('one',!others.length)
}
function alternate(first,second){
 const weak=[first,second].flatMap(a=>candidates(a.t)).filter(x=>x.tier==='Tough'&&![first,second].some(y=>y.t===x.t&&y.k===x.k&&y.p===x.p)).sort((a,b)=>(a.adj??a).lift-(b.adj??b).lift)[0];
 return weak?`<button class="counter" ${pickAttrs(weak)}><span class="eyebrow tough">${ico('rank')} Tough matchup</span><b>${nick(weak.opp||weak.t)} · ${label(weak)}</b><small>${weak.t} allows ${valueText(weak.v,weak.k)} ${m[weak.k][0]}${weak.adj?' raw. '+adjNote(weak):', '+Math.round(-weak.lift)+'% below average'}.</small></button>`
 :`<button class="counter" ${pickAttrs(second)}><span class="eyebrow">${ico('duel')}Compare both sides</span><b>${first.t} vs ${second.t}</b><small>Open the matchup for league comparisons and both team profiles.</small></button>`;
}
function renderControls(){
 const s=state,onDay=slate(),role=state.p,window=sampleWind();
 const subtitle=[`NBA ${D.season}`,onDay?`${gamesInView().length} game${gamesInView().length===1?'':'s'}`:`${inScope().length} defenses`,teamView()?`Box scores through ${dateText(D.boxDate)}`:`${subject()} through ${dateText(D.positionDate)}`];
 if(onDay&&s.date!==nowET)subtitle.splice(1,0,s.date>nowET?'Schedule preview':'Past slate');
 $('facts').innerHTML=subtitle.join('<i></i>');
 $('heading').textContent=slate()?'Daily matchups':listing()?'Watchlist':'All defenses';
 $('pickNav').hidden=!onDay;
 if(onDay)$('facts').innerHTML=subtitle.slice(1).concat('Eastern time').join('<i></i>');
 $('calendar').hidden=!onDay;$('gamefield').hidden=!onDay;$('attackfield').hidden=onDay;
 $('season').textContent='NBA '+D.season;
 $('count').hidden=!saved.size;$('count').textContent=saved.size;
 document.querySelectorAll('[data-scope]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.scope===s.scope));
 document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===s.mode));
 $('date').value=s.date;
 document.querySelectorAll('[data-date-step]').forEach(b=>b.disabled=!dates[dates.indexOf(s.date)+Number(b.dataset.dateStep)]);
 $('game').innerHTML=`<option value="*">All games (${todays().length})</option>`+todays().map(([a,b,h],i)=>`<option value="${i}">${a} @ ${b} · ${time(h)}</option>`).join('');
 $('game').value=s.game;
 $('gamefield').classList.toggle('big',s.game!=='*');
 $('attack').value=s.att;
 $('positions').innerHTML=['ALL','THREE',...groups].map(p=>`<button class="r-${p}" data-position="${p}" aria-pressed="${p===role}" title="${views[p]}" aria-label="${views[p]}"${D.dv||p==='ALL'?'':' disabled'}>${p==='ALL'?'Team':p==='THREE'?'All 3':roles[p]}</button>`).join('');
 $('windows').innerHTML=fixed()?`<button class="seasonOnly" data-help title="Only season averages are available">${ico('lock')} Season only</button>`:windows.map((w,i)=>`<button data-w="${i}" aria-pressed="${i===window}">${w}</button>`).join('');
 const grp=teamView()?categories:posCats;
 const compact=teamView()?['Overview','Threes','Rebounds','Open 3s','P&R']:['Overview',...positionStats.map(k=>m[k][0])];
 $('tabs').classList.toggle('role-tabs',!teamView());
 $('tabs').innerHTML=grp.map(([title],i)=>`<button data-category="${i}" aria-pressed="${i===currentCat()}" title="${title}" aria-label="${title}"><span class="wideLabel">${title}</span><span class="compactLabel">${compact[i]}</span></button>`).join('');
 $('search').value=s.q;
 $('edition').textContent=`Calendar checked ${dateText(D.date,false,true)} ET · ESPN, NBA Stats${D.sources.box?'':', StatRankings'} & Synergy`;
 $('explain').innerHTML=`<b>${teamView()?'Opponent stats':three()?currentCat()?m[category()[2][0]][1]+' by position':'Best stat by position':subject()}</b><i></i>${E.model&&!teamView()?three()?'Raw allowance, adjusted gap':'Raw allowance':''}${E.model&&!teamView()?'<i></i>':''}#1 allows the most`;
 $('scale').innerHTML=E.model&&three()?'Tough <b></b><b hidden></b><b></b><b></b><b></b> Target':'Fewer <b></b><b></b><b></b><b></b><b></b> More allowed';
 const notes=[];
 if(E.model&&!teamView())notes.push(three()?'Each cell shows the raw allowance to that group and the gap after adjusting for opponents. Colors follow the label.':'Cells show raw allowances to opposing '+subject().toLowerCase()+' per game. The Matchup column adds the gap after adjusting for opponents.');
 else if(three())notes.push(currentCat()?'Each column combines all opposing players in that group per game. Gaps compare each group with its own league average.':'Each cell shows the strongest of points, rebounds, assists and threes for that group. Choose a stat to compare the same category, including steals and blocks.');
 else if(!teamView())notes.push('Combined per-game totals for opposing '+subject().toLowerCase()+'. Turnovers indicate risk for the offense.');
 else{
   const cols=category()[1];
   if(cols.some(k=>tracked.includes(k))){
    const sizes=inScope().map(t=>box[t].windows[window].n);
    const min=Math.min(...sizes),max=Math.max(...sizes);
    if(sizes.length)notes.push(`Tracking through ${dateText(D.trackingDate)}. Open = 4 to under 6 ft. Wide = 6+ ft. ${min}${min===max?'':'–'+max} tracked games.`);
   }
   if(cols.some(k=>pnrs.includes(k)))notes.push(`Synergy through ${dateText(D.playDate)}. BH = ball handler. Roll = roll man. PPP = points per possession.`);
   if(window&&cols.some(k=>seasonal(k,s.p)))notes.push('* Season only.');
   if(cols.some(E.split))notes.push(`Position data through ${dateText(D.positionDate)}.`);
   if(window===2)notes.push('Last-five ratings are capped at Watch.');
 }
 if(!teamView()){
   if(defensivePlay(category()[2][0]))notes.push('Steals and blocks belong to opposing players facing the team in the first column.');
   notes.push(`Season through ${dateText(D.positionDate)}. These totals combine players and cannot predict an individual line.`);
 }
 $('footnotes').textContent=notes.join(' ');
 const alerts=[];
 if(!slate()&&state.att)alerts.push(`Comparing ${full(state.att)} offense with the other defenses. This is a custom matchup.`);
 if(nowET>dates.at(-1))alerts.push('Saved calendar only. Today falls outside the available dates.');
 if(onDay&&s.date<=(teamView()?D.boxDate:D.positionDate))alerts.push('Historical slate. Ratings include results through the listed cutoff.');
 if(D.history&&!E.model&&!(teamView()&&D.dv))alerts.push(paused);
 if(onDay&&D.history&&D.history.through>D.boxDate&&teamView())alerts.push(`Newer team results through ${dateText(D.history.through)} are available in Form.`);
 $('callout').hidden=!alerts.length;$('callout').textContent=alerts.join(' ');
}
function header(k,name,details){
 const active=state.sort===k;
 return `<th scope="col" class="${k==='name'?'sticky ':''}${active?'sorted':''}" aria-sort="${active?(state.desc?'descending':'ascending'):'none'}"><button data-sort="${k}" title="${details}" aria-label="Sort by ${details}">${name}${active?`<i class="${state.desc?'':'up'}">${ico('chev')}</i>`:''}</button></th>`
}
function statCell(t,k,p=state.p,w=sampleWind(),compact=false){
 const v=E.value(t,k,w,p),r=E.rank(t,k,w,p),high=state.mode==='rank'&&!compact;
 const s=valueText(v,k),label=r===null?'–':'#'+r;
 const avg=E.mean(k,w,p);
 const info=`${full(t)} · ${p==='ALL'?'':'Opposing '+roles[p].toLowerCase()+' · '}${m[k][1]} · ${seasonal(k,p)?'Season':windows[w]}. ${E.model&&p!=='ALL'?'Raw allowance ':''}${s}, rank ${label}. NBA average ${positionMeanText(avg,k,p)}.${p!=='ALL'?' Gap '+positionGap(v-avg)+' per game.':''}`;
 return `<td class="cell heat${ranking(r)} ${k==='tov'?'risk':''} ${state.sort===k&&!compact?'selected':''}"><button ${compact?`data-drill="${p}"`:`data-open="${t}"`} data-key="${k}" title="${info}" aria-label="${info}"><b>${high?label:s}</b><small>${high?s:label}</small></button></td>`
}
function positionCell(a){
 const {t,p,k,rank:r}=a, stat=m[k][0],value=valueText(a.v,k),high=state.mode==='rank',all=!currentCat();
 if(a.adj){
  const heat={Target:1,Watch:2,Neutral:3,Tough:5}[a.tier],unit=all?' <span class="unit">'+stat+'</span>':'';
  const about=full(t)+' · Opposing '+roles[p].toLowerCase()+' · '+m[k][1]+' · Raw allowance '+value+', #'+r+' of 30, '+one[p].toLowerCase()+' average '+positionMeanText(a.avg,k)+'. '+adjNote(a)+'. '+a.adj.label+'.';
  return '<td class="cell pcell heat'+heat+' '+(state.sort===p?'selected':'')+'"><button '+pickAttrs(a)+' title="'+about+'" aria-label="'+about+'"><b>'+(high?'#'+r:value)+unit+'</b><small>'+(high?value+' · ':'')+a.adj.text+'</small></button></td>'
 }
 const info=full(t)+' · Opposing '+roles[p].toLowerCase()+' · '+m[k][1]+' · '+value+', #'+r+' of 30 · '+one[p].toLowerCase()+' average '+positionMeanText(a.avg,k)+'. Gap '+positionGap(a.delta)+' per game ('+liftText(a.lift)+'). '+a.tier+'.';
 const display=all?value+' <span class="unit">'+stat+'</span>':value;
 const gap=all?'':'<span class="pos-gap"> · '+liftText(a.lift)+'</span>';
 return '<td class="cell pcell heat'+ranking(r)+' '+(state.sort===p?'selected':'')+'"><button '+pickAttrs(a)+' title="'+info+'" aria-label="'+info+'"><b>'+(high?'#'+r:display)+'</b><small>'+(high?display:'#'+r)+gap+'</small></button></td>'
}
function positionMean(p){
 if(!currentCat())return '';
 const k=category()[2][0];return '<td>'+positionMeanText(E.mean(k,0,p),k)+'</td>'
}
function makeTable(){
 const ids=orderList(),cols=three()?groups:category()[1],w=sampleWind(),p=state.p;
 $('export').disabled=!ids.length;
 $('tableBox').classList.toggle('longTable',ids.length>10);
 if(!ids.length){$('tableBox').innerHTML=`<div class="noresults">No matching defenses. <button data-reset-search>Clear search</button></div>`;return}
 let extra=teamView()&&[3,4].includes(currentCat());
 $('tableBox').innerHTML=`<table class="bigtable ${three()?'threetable ':''}${cols.length>8?'dense':''}"><caption class="sr">${subject()} · ${category()[0]} · ${windows[w]} · #1 allows the most in the NBA</caption><thead><tr>
 ${header('name','Defense','defense')}${header('rating',three()&&!currentCat()?'Best split':'Matchup','matchup priority')}
 ${cols.map(k=>three()?header(k,roles[k],roles[k]+(currentCat()?' · '+category()[0]:' by matchup rating')):header(k,m[k][0]+(w&&seasonal(k,p)?'<sup>*</sup>':''),m[k][1])).join('')}${extra?'<th class="gamescol">Games</th>':''}</tr></thead>
 <tbody>${ids.map(t=>{
    const a=topFor(t),opp=oppOf(t);
    return `<tr><th class="sticky" scope="row"><div class="identity">${pin(t)}<button class="teamline" data-open="${t}" aria-label="Inspect ${full(t)}">${logo(t)}<span><b>${nick(t)}</b><small>${rowCaption(t)}</small></span></button></div></th>
     <td class="rec"><button data-open="${t}" data-key="${a.k}" title="${opp?nick(opp)+' · ':''}${label(a)}. ${recommendation(a)}${a.adj?' '+adjText(a):''}">${chip(a)}<small>${label(a,!three())}${sampleWind()&&a.w===0?'*':''}${a.adj?' <span class="adj '+adjTone(a)+'">'+a.adj.text+'</span>':''}</small></button></td>
     ${three()?roleRows(t).map(positionCell).join(''):cols.map(k=>statCell(t,k)).join('')}${extra?`<td class="gamescol">${currentCat()===3?box[t].windows[w].n:box[t].ng}</td>`:''}</tr>`
 }).join('')}</tbody>
 ${three()&&!currentCat()?'':`<tfoot><tr><th class="sticky">NBA average</th><td>30 teams</td>${cols.map(k=>three()?positionMean(k):`<td>${positionMeanText(E.mean(k,w,p),k,p)}</td>`).join('')}${extra?'<td></td>':''}</tr></tfoot>`}</table>`;
 $('live').textContent=`${ids.length} defenses, ${subject()}, ${windows[w]}, ${category()[0]}. Ranked by ${state.sort==='rating'?'matchup':m[state.sort]?.[1]||roles[state.sort]||'team'}.`;
}
let courtBoard,lockCoach,formBoard;
function render(resetScroll=false){
 renderControls();
 renderProps();
 syncBookmark();
 const planning=['fantasy','court','lock','form'].includes(state.scope);
 $('filters').hidden=planning;
 $('fantasy').hidden=state.scope!=='fantasy';
 for(const tool of ['court','lock','form'])$(tool+'View').hidden=state.scope!==tool;
 $('export').hidden=planning&&state.scope!=='fantasy';
 $('leaders').hidden=true;
 if(planning){
   $('board').hidden=$('insights').hidden=$('empty').hidden=true;
   $('calendar').hidden=false;
   $('callout').hidden=true;
   const tool=state.scope;
   $('heading').textContent={court:'Position matchups',lock:'Lock-in decision',fantasy:'Fantasy planner',form:'Team form'}[tool];
   const detail=tool==='lock'?'Manual scenarios':tool==='form'?(D.history?todays().length+' game'+(todays().length===1?'':'s'):'No game log'):D.dv?'Position stats through '+dateText(D.positionDate):'No position stats';
   $('facts').innerHTML=[{court:'Defense by role',form:'Offense &amp; defense trends',lock:'Keep this score or wait?'}[tool]||'NBA '+D.season,detail,'Eastern time'].join('<i></i>');
   const alerts=[];
   if(nowET>dates.at(-1))alerts.push('Calendar expired. All dates shown are historical.');
   if(['court','fantasy'].includes(tool)&&D.history&&!E.model)alerts.push(paused);
   if(['court','fantasy'].includes(tool)&&state.date<=D.positionDate)alerts.push('Historical slate. The position averages'+(E.model?' and ratings':'')+' include results through the listed date.');
   if(tool==='form'&&D.history&&state.date<=D.history.through)alerts.push('Replay mode. This comparison uses only games before the selected day.');
   $('callout').hidden=!alerts.length;$('callout').textContent=alerts.join(' ');
   $('export').disabled=tool!=='fantasy';
   if(tool==='form'){
     formBoard??=createFormView($('formView'),D,images);
     formBoard.render(state.date);
   }else if(tool==='fantasy')renderFantasy();
   else {
     fantasyPage??=fantasyManager();
     if(tool==='court'){
       courtBoard??=createCourtBoard($('courtView'),D,E,{logos:images,onDate:moveDate,onScoring:()=>{openNewScope('fantasy');$('fy-format').focus()}});
       courtBoard.render(state.date,fantasyPage.getScoring());
     }else{
       lockCoach??=createLockCoach($('lockView'),D);
       lockCoach.render(state.date,fantasyPage.getRoster());
     }
   }
   $('live').textContent=$('heading').textContent+' · '+dateText(state.date,true);
   return
 }
 const empty=inScope().length===0;
 $('board').hidden=$('insights').hidden=empty;$('empty').hidden=!empty;
 if(empty){
  $('export').disabled=true;
  $('empty').innerHTML=slate()?`${ico('calendar')}<h2>No games on ${dateText(state.date)}</h2><p>There’s a break in the schedule.</p><button class="solid" data-next>Next game day</button>`
  :!saved.size?`${ico('star')}<h2>Follow your teams</h2><p>Select the star beside any defense to keep it here on this device.</p><button class="solid" data-scope="league">Browse all teams</button>`
  :`${ico('duel')}<h2>Pick another offense</h2><p>The only saved team is currently selected as the offense.</p><button class="solid" data-all-off>Clear comparison</button>`;
  return
 }
 summary();makeTable();
 if(resetScroll)$('tableBox').scrollLeft=0;
}

function breakdown(t,p,k,w,o){
 const v=E.value(t,k,w,p),avg=E.mean(k,w,p),delta=v-avg,rank=E.rank(t,k,w,p);
 const a=E.recommend(t,o,w,p,k)[0]||{t,p,k,opp:o,w:0,v,avg,rank,delta,lift:100*delta/avg,tier:'Risk',sample:D.dv[t].n};
 const attack=o?nick(o)+' · ':'';
 const tieCount=league.filter(team=>E.rank(team,k,w,p)===rank).length;
 const lines=[['Allowed by '+t,v,'allow'],['NBA average',avg,'nba']];
 if(a.offValue!=null)lines.push([o+' offense',a.offValue,'attack']);
 const max=Math.max(...lines.map(l=>l[1]),.01)*1.08;
 const counter=()=>{
    if(k==='tov')return 'Turnovers are excluded from target recommendations.';
    if(a.small)return `Only ${a.sample} games are in this sample. Confirm the pattern over a longer window.`;
    if(a.offValue!=null){
      if(a.tier==='Neutral'||a.tier==='Tough')return `The ${nick(o)} average ${valueText(a.offValue,k)} on offense (${windows[a.offWindow].toLowerCase()}, #${a.offRank}). ${a.tier==='Tough'?'The defense has limited this category.':'The defense does not clear the matchup thresholds.'}`;
      if(a.offRank>=21)return `The offense averages ${valueText(a.offValue,k)}. Check its usual volume before expecting a jump.`;
      return `The ${nick(o)} average ${valueText(a.offValue,k)} on offense, #${a.offRank} across the NBA (${windows[a.offWindow].toLowerCase()}).`
    }
    if(seasonal(k,p)&&!pnrs.includes(k)){
      const tip=k==='stl'?'Check who guards the primary ball handler and gets steady minutes.':k==='blk'?'Check who protects the rim and how often they play near the basket.':k==='ast'||k==='astg'?'Look for players who handle the ball and create shots for teammates.':'Minutes and role affect how the total is shared.';
      return `${tip} These totals combine all opposing ${roles[p==='ALL'?E.split(k)[0]:p].toLowerCase()}.`
    }
    if(isPpp(k))return `The ${nick(t)} face ${box[t][k==='rpp'?'rvol':'bvol'].toFixed(1)} such possessions a game. Frequency and efficiency are shown separately.`;
    if(tracked.includes(k))return `The closest defender was ${k.startsWith('w')?'at least six feet':'four to under six feet'} away on these threes.`;
    return 'The comparison uses league-wide opponent averages for this stat.'
 };
 const reading=a.tier==='Risk'?'Turnover risk':a.tier==='Neutral'?'No clear edge':a.tier==='Tough'?'Tough matchup':a.tier==='Target'?'Target':'Watch';
 return `<section class="analysis">
  <div class="ribbon"><span class="tier ${a.tier.toLowerCase()}">${a.adj&&a.adj.label!==a.tier?a.adj.label:reading}</span><span>${sampleLabel(a)}</span></div>
  <h3>${attack}${p!=='ALL'?one[p]+' '+m[k][1].toLowerCase():m[k][1]}</h3>
  <div class="numbers"><span class="huge">${valueText(v,k)}</span><span class="${delta>0?'warm':'cool'}">${p==='ALL'?diffText(delta,k):positionGap(delta)} vs ${p==='ALL'?'NBA':one[p].toLowerCase()+' avg'}${a.adj?' (raw)':''}</span><span class="numrank">${tieCount>1?'T':''}#${rank} of 30</span></div>
  ${tieCount>1?`<p class="micro">${tieCount} teams share this value and occupy places ${rank}–${rank+tieCount-1}.${a.adj?'':' The rating uses their shared rank.'}</p>`:''}
  <p>${recommendation(a)}</p>${a.adj?`
  <div class="adjusted"><strong class="${adjTone(a)}">${a.adj.text}</strong><span><b>Adjusted for opponents</b>${a.adj.likely.replace(/^./,c=>c.toUpperCase())}</span></div>`:''}
  <div class="bars">${lines.map(([name,x,cl])=>`<div class="compare ${cl}"><span>${name}</span><div><b style="width:${100*x/max}%"></b></div><strong>${cl==='nba'?positionMeanText(x,k,p):valueText(x,k)}</strong></div>`).join('')}</div>
  <p class="micro">${counter()}</p>
  </section>`
}
function positionChart(t,p,key){
 const [active,k]=p!=='ALL'?[p,key]:E.split(key)??[];
 if(!positionStats.includes(k))return '';
 const rows=groups.map(pos=>E.recommend(t,null,0,pos,k)[0]).filter(Boolean);
 if(!rows.length)return '';
 // Keep the same percentage scale and center baseline for all three groups.
 const extent=Math.max(10,...rows.map(r=>Math.abs(r.lift)));
 const row=r=>{
   const gap=liftText(r.lift),width=50*Math.abs(r.lift)/extent;
   const info=`Opposing ${roles[r.p].toLowerCase()} average ${valueText(r.v,k)} ${m[k][2]} against ${full(t)}. ${one[r.p]} league average ${positionMeanText(r.avg,k)}. Gap ${positionGap(r.delta)} per game (${gap}), rank #${r.rank} of 30. ${r.adj?adjNote(r)+'. '+r.adj.label:r.tier}.`;
   return `<button class="role-delta ${r.lift>0?'more':'less'}" data-drill="${r.p}" data-key="${k}" aria-pressed="${r.p===active}" aria-label="${info}" title="${info}">
     <b>${r.p}</b><span>${valueText(r.v,k)}</span><span class="delta-mean">${positionMeanText(r.avg,k)}</span>
     <span class="delta-track" aria-hidden="true"><i style="width:${width}%"></i></span>
     <strong>${gap}</strong><span class="delta-rank">#${r.rank}</span>
    </button>`
 };
 return `<section class="pos-compare" aria-label="${m[k][1]} against ${full(t)} by position">
   <div class="pos-compare-title"><h3>${m[k][1]} vs ${t}</h3><span>${E.model?'Raw allowance through':'Through'} ${dateText(D.positionDate)}</span></div>
   <div class="pos-metrics" role="group" aria-label="Compare a different stat">${positionStats.map(stat=>`<button data-drill="${active}" data-key="${stat}" aria-pressed="${k===stat}" title="${m[stat][1]}" aria-label="${m[stat][1]}">${m[stat][0]}</button>`).join('')}</div>
   <div class="delta-head" aria-hidden="true"><span>Pos</span><span>Avg</span><span>NBA</span><span>vs avg</span><span>Gap</span><span>Rank</span></div>
   ${rows.map(row).join('')}
   <p class="micro">Each row compares per-game totals for all guards (G), forwards (F) or centers (C) with their average across 30 teams. Select a row to inspect it.</p>
 </section>`
}
function showProfile(reset=true){
 const {t,k,p,w,o}=drawer,def=box[t];
 const roleBreakdown=!D.dv?'':`<section class="rolemap"><h3>By position</h3><p class="micro">Season · ${dateText(D.positionDate)} · Select a cell for its league comparison.</p>
  <div class="smallscroll"><table class="rolegrid"><thead><tr><th>Pos</th>${poscols.map(n=>`<th>${m[n][0]}</th>`).join('')}</tr></thead>
  <tbody>${groups.map(pos=>`<tr><th class="${pos===p?'bright':''}">${pos}</th>${poscols.map(j=>statCell(t,j,pos,0,true)).join('')}</tr>`).join('')}</tbody></table></div></section>`;
 const rows=(keys,fixed)=>keys.map(n=>`<tr ${p==='ALL'&&k===n?'class="on"':''}>
  <th><button data-drill="ALL" data-key="${n}">${m[n][1]}</button></th>
  ${fixed?`<td>${valueText(E.value(t,n),n)}</td><td>${valueText(E.mean(n),n)}</td><td>${diffText(E.value(t,n)-E.mean(n),n)}</td>`:[0,1,2].map(i=>`<td><button data-drill="ALL" data-key="${n}" data-period="${i}">${valueText(E.value(t,n,i),n)}</button></td>`).join('')}
  <td><span class="numrank heat${ranking(E.rank(t,n,w))}">#${E.rank(t,n,w)}</span></td>
 </tr>`).join('');
 const section=(name,keys,hint,fix=false)=>`<section class="detailsplit"><h3>${name}</h3><p class="micro">${hint}</p><table class="split ${fix?'fixed':'win'+w}"><thead><tr><th>Allowed</th><th>Season</th>${fix?'<th>NBA avg</th><th>Gap</th>':'<th>Last 10</th><th>Last 5</th>'}<th>Rank</th></tr></thead><tbody>${rows(keys,fix)}</tbody></table></section>`;
 const allsplit=section('Shooting & rebounding',['pm','pa','pct','reb','or','dr'],`Ranks by ${windows[w].toLowerCase()} · ${def.gp} games through ${dateText(D.boxDate)}. Select a value to change the window.`);
 const shotblock=section('Open threes',tracked,`Through ${dateText(D.trackingDate)}. Open 4 to under 6 ft · Wide 6+ ft. Tracked games by window ${def.windows[0].n} / ${def.windows[1].n} / ${def.windows[2].n}.`);
 const playblock=section('Pick & roll',pnrs,`Ball handler (BH) and roll man · ${def.ng} games through ${dateText(D.playDate)} · Season only.`,true);
 const pieces=p!=='ALL'||E.split(k)?[roleBreakdown,allsplit,shotblock,playblock]:tracked.includes(k)?[shotblock,allsplit,roleBreakdown,playblock]:pnrs.includes(k)?[playblock,allsplit,roleBreakdown,shotblock]:[allsplit,roleBreakdown,shotblock,playblock];
 $('drawerInner').innerHTML=`<div class="drawerbar"><span>${ico('rank')}Defense profile</span><div>${pin(t)}<button class="x" data-close aria-label="Close profile">${ico('close')}</button></div></div>
 <div class="teamhero" style="--club:${hue(t)}">${logo(t)}<div><h2 id="profileTitle">${full(t)}</h2><p>${slate()?`${matchupLabel({t,opp:o})} · ${dateText(state.date)}`:o?'Custom matchup vs '+full(o):D.season+' regular season'}</p></div></div>
 <div class="pad">
  ${o?`<div class="twosides" role="group" aria-label="Choose defense">${[drawer.base,drawer.rival].map(code=>`<button data-side="${code}" aria-pressed="${code===t}">${logo(code)}${code} defense</button>`).join('')}</div>`:''}
  ${breakdown(t,p,k,w,o)}
  ${D.dv?`<div class="quickroles">${Object.keys(roles).map(role=>`<button class="quick" data-role="${role}" title="${roles[role]}" aria-pressed="${role===p}">${role==='ALL'?'Team':roles[role]}</button>`).join('')}</div>`:''}
  ${positionChart(t,p,k)}
  ${pieces.join('')}
  <p class="micro endnote">Position, shot tracking and play-type numbers can have different cutoffs. Ranks use all 30 defenses.</p>
 </div>`;
 if(!$('profile').open)$('profile').showModal();
 if(reset)$('profile').scrollTop=0;
 $('drawerInner').querySelector('.x').focus({preventScroll:true});
}
function openProfile(t,key,element,position){
 const o=oppOf(t),selected=topFor(t);
 drawer={t,o,base:t,rival:o,p:position||selected.p,k:key||selected.k,w:sampleWind()};
 lastOpener=element;showProfile()
}
function guide(){
 const a=(url,text)=>`<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
 const nba='https://www.nba.com/stats/teams/';
 const shot=nba+'opponent-shots-closest-defender?CloseDefDistRange=';
 const model=E.model,rules={raw:'the rules below, using the raw allowance, and need an adjusted gap in the same direction',strict:'the adjusted gap. A Target needs at least +5% that is at least 90% likely real, a Watch needs +2% and 75%, and Tough mirrors Target'};
 const position=model?`<h3>Position ratings</h3>
 <p>Each position view shows two numbers. The raw allowance is what opponents have averaged. The <b>adjusted gap</b> removes the offenses a defense has faced and home court, then shrinks what is left when the evidence is thin. <b>Likely real</b> is the chance that the gap has the sign shown. It says nothing about one player’s night.</p>
 <p>${model.rule.stats===model.rule.fp?`Target, Watch and Tough follow ${rules[model.rule.fp]}.`:`For single stats, Target, Watch and Tough follow ${rules[model.rule.stats]}. For fantasy points, they follow ${rules[model.rule.fp]}.`} A large raw gap often shrinks once opponents are accounted for, so read a label together with its adjusted gap.</p>
 <p>Weekly picks compare the best game with the next best. <b>Edge</b> means a typical starter does better in the pick at least 60% of the time, <b>Lean</b> at least 55% and <b>Toss-up</b> less than that. These chances cover fantasy points only. Adjusted gaps, pick chances and position Targets each have to pass a test in Form’s report card.${model.waiting?' Still under review: '+model.waiting+'.':''}</p>
 `:'';
 $('guideContent').innerHTML=`<div class="drawerbar"><span>${ico('help')}Scoutboard guide</span><button class="x" data-close aria-label="Close guide">${ico('close')}</button></div>
 <div class="pad guidebody">
 <h2 id="guideTitle">How to read the board</h2>
  <p>The headline names the team to watch in a scheduled or custom matchup. With no team selected, it shows the strongest category against a defense. Each row shows what opponents recorded against the named team.</p>
  ${D.dv?`<p>Position numbers cover all opposing guards, forwards or centers. ESPN’s box scores list no finer position, so PG and SG share one number, and so do SF and PF. Choose <b>All 3</b> to compare the groups. Overview selects the best of points, rebounds, assists and threes for each. Choose a category to compare the same stat, including steals and blocks. Select a cell for a chart of all three against their own NBA averages. The center line marks average. Bars to the right mean opponents record more.</p>
  <p>For steals and blocks, read the matchup with the listed team on offense. Opposing players get credit for stealing the ball from that team or blocking its shots. These events are infrequent, so check the per-game gap alongside the percentage. Assists depend on who creates shots and whether teammates convert them.</p>`:'<p>This edition has no position numbers, so only team totals can be selected.</p>'}
 <p>In All teams, choose an offense to test a custom matchup. Use the star to save defenses locally. The watchlist stays on this device when your browser supports local storage.</p>
 <h3>Fantasy scoring</h3>
 <p>Choose a scoring format in Fantasy. Start with ${a('https://support.sleeper.com/en/articles/4644860-league-formats-game-modes','Sleeper Lock-In')} or choose another points or category format. You can change seven stat weights and the number of games that count. Use the values in your own league.</p>
 <p>Fantasy points (FP) combine all opposing guards, forwards or centers, using available stats only. Individual bonuses, fouls and shooting adjustments are excluded. Category formats show one counting stat at a time. Select a game for the supporting numbers. See ${a('https://github.com/VascoEsquivel/scoutboard#scoring-formats','scoring sources and coverage')}.</p>
 <p>Connect Sleeper in Fantasy to read a team from your NBA league. Your browser requests public league and roster data from Sleeper. The linked team is stored separately from your local roster. Use Manage to change the auto-refresh preference or disconnect.</p>
 ${position}<h3>Recommendation rules</h3>
 <p>For allowances, rank #1 gives up the most. Equal averages share a rank. The league baseline is the simple mean of the 30 team rates. The thresholds use relative gaps, even where the displayed gap is in percentage points (pp).</p>
 <div class="rule"><span class="tier target">Target</span><p>At least 5% above the mean and top five allowed. Top ten also qualifies at that same gap if the offense is above average and top ten in the same stat.</p></div>
 <div class="rule"><span class="tier watch">Watch</span><p>Top ten and at least 2% above the mean. A sample under eight games caps the rating here.</p></div>
 <div class="rule"><span class="tier tough">Tough</span><p>Among the ten lowest allowances and at least 5% below average.</p></div>
 <div class="rule"><span class="tier neutral">Neutral</span><p>No clear signal under those rules. Turnovers are shown as a risk and never recommended.</p></div>
 <p>Recommendations prioritize the rating, then ${model?'the adjusted gap for positions and the defensive rank for team totals':'the defensive rank'}. A matching top-ten offense can add two rank places for sorting, and the relative gap breaks close ties. The cards show the top category for each defense in the current view. Team offense is compared only for the same box-score metric. Positions are ranked against the same position. Individual production also depends on playing time and role.</p>
 <h3>Coverage &amp; sources</h3>
 <p>${D.calendarSource?a('https://www.espn.com/nba/schedule','ESPN schedule'):a('https://www.nba.com/schedule','NBA schedule')} for ${dateText(dates[0])} to ${dateText(dates.at(-1),false,true)}. Times are Eastern. Check the ${a('https://www.nba.com/schedule','NBA calendar')} before locking a score. Matchups uses ${D.sources.box?a(D.sources.box,'ESPN completed team box scores'):a(nba+'opponent','NBA opponent box scores')+' and '+a(D.sources.attack.pm,'StatRankings offense')} through ${dateText(D.boxDate)}. A team's last five can be noisy.</p>
 <h3>Team form</h3>
 <p>Ratings compare points scored (ORtg) and allowed (DRtg) per 100 estimated possessions. Net rating is the difference. #1 is best for all three, so a lower DRtg ranks higher. The colored bars show rank. Box scores keeps the fantasy convention, where #1 allows the most.</p>
 <p>Form compares team totals from ${a('https://www.espn.com/nba/scoreboard','ESPN final scores')} in the same window for offense and opponent. Historical dates stop before that day’s games. The NBA Cup championship is excluded. Form and the other tabs have separate cutoffs.</p>
 <p>Court compares guards, forwards and centers. Lock-In uses actual or hypothetical scores you enter. Sleeper roster labels show a snapshot only. Lock-In cannot confirm eligibility, injuries or previous locks. Confirm every move in ${a('https://support.sleeper.com/en/articles/6522833-lock-in-mode-details','Sleeper')}.</p>
 <p>${D.dv?`Position numbers add up ${a(D.sources.positions,'ESPN’s box-score lines')} for opposing guards, forwards and centers per game through ${dateText(D.positionDate)}. `:''}PTS = points, REB = rebounds, AST = assists, 3PM = threes made, STL = steals, BLK = blocks and TOV = turnovers. OREB and DREB are offensive and defensive rebounds.</p>
 <p>${a(shot+'4-6+Feet+-+Open','Open threes')} have a defender 4 to under 6 feet away. ${a(shot+'6%2B+Feet+-+Wide+Open','Wide-open threes')} have a defender 6 or more feet away. 3PA counts attempts. 3P% measures accuracy. Tracking through ${dateText(D.trackingDate)} can cover fewer games than the box scores.</p>
 <p>Synergy through ${dateText(D.playDate)} reports defensive pick &amp; rolls finished by the ${a(nba+'ball-handler?TypeGrouping=defensive','ball handler (BH)')} and ${a(nba+'roll-man?TypeGrouping=defensive','roll man')} separately. PPP measures points allowed per possession, poss counts possessions per game and freq is the share of classified plays.</p>
 <p class="micro">Team marks from NBA.com identify each team. Matchup ratings do not adjust for injuries, lineup changes or pace.${model?' Only the adjusted gaps account for the opponents each defense has faced.':''}</p></div>`;
 $('guide').showModal();$('guide').scrollTop=0
}
function exportCsv(){
 const w=sampleWind(),p=state.p,cols=category()[1];
 const extra=E.model&&!teamView(),size=a=>a.adj?[+a.adj.lift.toFixed(2),a.adj.sized?a.adj.sure??'':'']:['',''];
 const byPosition=groups.flatMap(pos=>['stat','per game','rank','league mean','rating','gap per game','gap percent',...(extra?['adjusted gap percent','likely real percent']:[])].map(part=>roles[pos]+' '+part));
 const headerStat=cols.flatMap(k=>[m[k][1]+' ('+windows[seasonal(k,p)?0:w]+')',m[k][0]+' rank',m[k][0]+' league mean']);
 const headers=['Edition','Box scores through','Position stats through','Game date ET','Time ET','Defense','Opposing offense','Scope','Position','Rating','Recommended stat','Allowance rank','Gap vs mean','Matching offense','Offense rank','Offense window','Tracked games','Play type games','Tracking through','Play types through',...(extra?['Adjusted gap percent','Likely real percent']:[]),...(three()?byPosition:headerStat)];
 const matrix=orderList().map(t=>{
   const opp=oppOf(t),r=topFor(t);
   const values=three()?roleRows(t).flatMap(a=>[m[a.k][0],valueText(a.v,a.k),a.rank,a.avg.toFixed(2),a.adj?.label??a.tier,+a.delta.toFixed(2),+a.lift.toFixed(2),...(extra?size(a):[])])
    :cols.flatMap(k=>[valueText(E.value(t,k,w,p),k),E.rank(t,k,w,p),positionMeanText(E.mean(k,w,p),k,p)]);
   return [D.date,D.boxDate,D.positionDate??'',slate()?state.date:'',slate()?time(matchOf(t)[2]):'',full(t),opp?full(opp):'',slate()?'Schedule':listing()?(opp?'Watchlist · custom':'Watchlist'):opp?'Custom matchup':'All defenses',subject(),r.adj?.label??r.tier,three()?label(r):m[r.k][1],r.rank,+r.delta.toFixed(isPpp(r.k)?3:2),r.offValue!=null?valueText(r.offValue,r.k):'',r.offRank??'',windows[r.offWindow]||'',teamView()?box[t].windows[w].n:'',teamView()?box[t].ng:'',D.trackingDate,D.playDate,...(extra?size(r):[]),...values]
 });
 const data=[headers,...matrix].map(line=>line.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
 const ref=URL.createObjectURL(new Blob(['\uFEFF'+data],{type:'text/csv;charset=utf-8'}));
 const b=document.createElement('a');b.href=ref;b.download=`Scoutboard_${slate()?state.date:state.scope}_${subject().replace(/\W+/g,'_')}_${category()[0].replace(/\W+/g,'_')}.csv`;document.body.append(b);b.click();b.remove();setTimeout(()=>URL.revokeObjectURL(ref),2000);
}
function resetRank(){
 state.sort='rating';state.desc=true;state.q=''
}
function pinTeam(t){
 const yes=saved.has(t);yes?saved.delete(t):saved.add(t);
 try{localStorage.setItem('scoutboard.favorites.v2',JSON.stringify([...saved]))}catch{persistent=false}
 notify(`${nick(t)} ${yes?'removed from':'added to'} watchlist${persistent?'':' for this session'}.`);
 render();
 if($('profile').open)showProfile(false);
 else $('tableBox').querySelector('[data-pin="'+t+'"]')?.focus({preventScroll:true})
}
function activatePosition(p){
 // Carry the current stat across views when it exists in both sets of tabs.
 if(teamView()&&p!=='ALL'&&[1,2].includes(state.teamCat)) state.posCat=state.teamCat===1?4:2;
 if(!teamView()&&p==='ALL'&&[2,4].includes(state.posCat)&&state.teamCat!==4) state.teamCat=state.posCat===4?1:2;
 state.p=p;
 resetRank();render(true)
}
function moveDate(d){
 if(!dates.includes(d))return;
 state.date=d;state.game='*';state.q='';render(true)
}
function openNewScope(scope){
 state.scope=scope;state.game='*';state.att='';resetRank();render(true)
}
function switchCat(i){
 if(teamView())state.teamCat=i;else state.posCat=i;
 resetRank();render(true);
 const a=$('tabs').querySelector('[aria-pressed=true]');a?.focus({preventScroll:true});a?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function orderBy(k){
 state.desc=state.sort===k?!state.desc:k!=='name';state.sort=k;makeTable();
 $('tableBox').querySelector('[data-sort="'+k+'"]')?.focus({preventScroll:true})
}
function drill(role,key,window){
 // Keep a selected position metric when moving between roles in the drawer.
 if(!key&&role!=='ALL'){
   if(drawer.p!=='ALL'&&positionStats.includes(drawer.k))key=drawer.k;
   else key=E.split(drawer.k)?.[1]??(drawer.k==='reb'?'reb':undefined);
 }
 drawer.p=role;drawer.w=window??drawer.w;
 drawer.k=key||E.recommend(drawer.t,drawer.o,drawer.w,role)[0].k;
 showProfile()
}
function interact(e){
 const b=e.target.closest('button,.brand');if(!b||b.disabled)return;
 if(['courtView','lockView','formView'].some(id=>$(id).contains?.(b)))return;
 const a=b.dataset;
 if(b.classList.contains('brand')){e.preventDefault();state=initial();render(true);return}
 if('close'in a){b.closest('dialog').close();return}
 if('help'in a||b.id==='notes'){guide();return}
 if(b.id==='release'){showRelease();return}
 if(b.id==='export'){state.scope==='fantasy'?exportFantasy():exportCsv();return}
 if(a.leader){
   leaderStat=a.leader;renderLeaders();
   $('leaders').querySelector('[data-leader="'+leaderStat+'"]')?.focus({preventScroll:true});return
 }
 if('compareLeaders' in a){
   state.p='THREE';state.posCat=positionStats.indexOf(leaderStat)+1;
   state.sort='rating';state.desc=true;render(true);
   $('tabs').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
   $('board').scrollIntoView({block:'nearest'});return
 }
 if(a.pin){pinTeam(a.pin);return}
 if(a.open){openProfile(a.open,a.key,b,a.pick);return}
 if(a.side){drawer.t=a.side;drawer.o=drawer.base===drawer.t?drawer.rival:drawer.base;showProfile();return}
 if(a.role){drill(a.role);return}
 if(a.drill){drill(a.drill,a.key,a.period!=null?+a.period:undefined);return}
 if(a.scope){openNewScope(a.scope);return}
 if(a.position){activatePosition(a.position);$('positions').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});return}
 if(a.dateStep){moveDate(dates[dates.indexOf(state.date)+Number(a.dateStep)]);return}
 if(a.w!=null){state.range=Number(a.w);render();$('windows').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});return}
 if(a.category!=null){switchCat(Number(a.category));return}
 if(a.mode){state.mode=a.mode;renderControls();if(inScope().length)makeTable();return}
 if(a.sort){orderBy(a.sort);return}
 if('resetSearch'in a){state.q='';$('search').value='';summary();makeTable();$('search').focus();return}
 if('next'in a){moveDate(dates.find(d=>d>state.date&&games[d].length)||D.date);return}
 if('allOff'in a){state.att='';render()}
}
function start(){
 $('nfl-link')?.addEventListener('click',()=>{try{sessionStorage.setItem('scoutboard.return',location.hash)}catch{}});
 $('jumpPicks').addEventListener('click',()=>{
   $('propWatch').focus({preventScroll:true});
   $('propWatch').scrollIntoView({block:'start'});
 });
 $('propWatch').addEventListener('click',e=>{
   if(e.target.closest('[data-pw-back]')){
     $('jumpPicks').focus({preventScroll:true});
     $('heading').scrollIntoView({block:'start'});
   }
 });
 document.querySelectorAll('[data-icon]').forEach(i=>i.innerHTML=ico(i.dataset.icon));
 $('date').innerHTML=dates.map(d=>`<option value="${d}">${dateText(d,true)}</option>`).join('');
 $('attack').innerHTML=`<option value="">Any offense</option>`+league.map(t=>`<option value="${t}">${t} · ${nick(t)}</option>`).join('');
 $('date').addEventListener('change',e=>moveDate(e.target.value));
 $('game').addEventListener('change',e=>{state.game=e.target.value;state.q='';render(true)});
 $('attack').addEventListener('change',e=>{state.att=e.target.value;state.q='';render(true)});
 $('search').addEventListener('input',e=>{state.q=e.target.value;summary();makeTable()});
 document.addEventListener('click',interact);
 document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d)d.close()}));
 $('profile').addEventListener('close',()=>{lastOpener?.focus({preventScroll:true});drawer=null;lastOpener=null});
 if(typeof window!=='undefined' && window.location){
   applyBookmark();window.addEventListener('hashchange',()=>{applyBookmark();render(true)})
 }
 render(true)
}
start();
if(typeof liveGrades!=='undefined')liveGrades.start(D.propHistory);


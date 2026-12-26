// The URL only identifies a public view. Player names, searches and saved teams never leave the browser.
const bookmarkStats={assists:'ast',steals:'stl',blocks:'blk',points:'pts',rebounds:'reb',threes:'pm'};
let leaderStat='ast';
function compareVersions(left,right){
 const parts=right.split('.').map(Number);
 return left.split('.').reduce((order,v,i)=>order||Number(v)-parts[i],0);
}
async function showRelease(){
 const status=$('releaseStatus'), link=$('latestRelease'), pop=$('versionDialog');
 const rows=[['Schedule',dateText(dates[0])+' – '+dateText(dates.at(-1),false,true)],
   ['Calendar checked',dateText(D.date,false,true)+' ET'],
   ...(D.history?[['Form through',dateText(D.history.through,false,true)],['Adjusted gaps through',E.model?dateText(D.positionDate,false,true):'Model paused']]:[]),
   ['Team ratings through',dateText(D.boxDate,false,true)],['Positions through',D.dv?dateText(D.positionDate,false,true):'Unavailable'],
   ['Shot tracking through',dateText(D.trackingDate,false,true)],['Pick and roll through',dateText(D.playDate,false,true)]];
 $('editionInfo').innerHTML=rows.map(([label,value])=>`<div><span>${label}</span><b>${value}</b></div>`).join('');
 status.textContent='Checking GitHub Pages…';
 status.classList.toggle('current',false);link.hidden=true;link.textContent='Open latest version';
 pop.showModal();
 if(window.location.protocol!=='https:'||window.location.hostname!=='vascoesquivel.github.io'){
   status.textContent='Local copy. Visit GitHub Pages to check the published release.';
   link.hidden=false;return;
 }
 try{
   const res=await fetch('./version.json?check='+Date.now(),{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
   if(!res.ok)throw Error('Version unavailable');
   const {version}=await res.json();
   if(!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version))throw Error('Unexpected release');
   const newer=compareVersions(version,VERSION);
   if(newer===0){
     status.textContent='App version v'+VERSION+' is current. Check the data dates below.';
     status.classList.toggle('current',true)
   }else if(newer>0){
     status.textContent='New version available · v'+version;
     link.href='./?release='+version+window.location.hash;link.hidden=false;
   }else status.textContent='Deployment in progress. GitHub Pages reports v'+version+'.';
 }catch{
   status.textContent='Couldn’t reach the version file. Reopen this panel to try again.';
 }
}
function applyBookmark(){
 const route=window.location.hash.slice(1);
 state=initial();
 if(['league','fantasy','saved','court','lock','form'].includes(route)) state.scope=route;
 else if(D.dv&&Object.hasOwn(bookmarkStats,route)){
   const key=bookmarkStats[route];
   state.p='THREE';state.posCat=positionStats.indexOf(key)+1;
   if(['ast','blk','stl'].includes(key))leaderStat=key;
 }
}
function syncBookmark(){
 if(typeof window==='undefined'||!window.history||!/^https?:$/.test(window.location.protocol))return;
 const stat=three()&&state.posCat?positionStats[state.posCat-1]:null;
 const page=slate()?Object.keys(bookmarkStats).find(k=>bookmarkStats[k]===stat)||'':state.scope;
 const path=window.location.pathname+window.location.search+(page?'#'+page:'');
 if(window.location.hash.slice(1)!==page){
   try{window.history.replaceState(null,'',path)}catch{}
 }
}
function renderLeaders(){
 const el=$('leaders'), ids=filtered();
 el.hidden=!D.dv||!teamView()||!ids.length||state.scope==='fantasy';
 if(el.hidden){el.innerHTML='';return}
 const k=leaderStat;
 const short=m[k][0];
 const cards=groups.map(p=>{
   const rated=ids.map(t=>E.recommend(t,oppOf(t),0,p,k)[0]).filter(Boolean)
      .sort((a,b)=>b.v-a.v||a.t.localeCompare(b.t));
   const a=rated[0];
   if(!a)return `<span class="lead-na">${roles[p]} · No split</span>`;
   const ties=league.filter(t=>E.rank(t,k,0,p)===a.rank).length;
   const rank=`${ties>1?'T':''}#${a.rank}`;
   const val=valueText(a.v,k),gap=liftText(a.lift);
   const accessible=`${a.opp?full(a.opp)+' · ':''}${roles[p]} against ${full(a.t)}. ${val} ${m[k][2]} per game, ${rank} allowed. NBA average ${valueText(a.avg,k)}. ${a.adj?adjNote(a)+'. '+a.adj.label:a.tier}.${ties>1?' '+ties+' defenses tied league-wide.':''}`;
   const focus=a.opp||a.t;
   return `<button class="lead-item" ${pickAttrs(a)} aria-label="${accessible}" title="${accessible}" style="--club:${hue(focus)}">
      <span class="lead-side">${logo(focus)}<span><b>${focus}</b><em>${roles[p]}</em></span></span>
      <span class="lead-num"><b>${val}</b><small>${short}</small></span>
      <span class="lead-note"><span>${a.opp?'vs '+a.t+' · '+rank:rank+' allowed'}</span><strong class="${a.lift>0?'warm':'cool'}">${gap}</strong></span>
   </button>`
 }).join('');
 el.innerHTML=`<div class="lead-bar">
  <h2>${slate()||state.att?'Matchups':'Most allowed'} <span>by position</span></h2>
  <div class="lead-toggle" role="group" aria-label="Stat allowed by position">${['ast','stl','blk'].map(x=>`<button data-leader="${x}" aria-pressed="${x===k}">${m[x][1]}</button>`).join('')}</div>
  <span class="lead-cutoff">${E.model?'Raw allowance':'Season'} through ${dateText(D.positionDate)}</span>
  <button class="lead-link" data-compare-leaders aria-label="Compare ${m[k][2]} allowed to guards, forwards and centers">Compare all 3 ${ico('next')}</button></div>
  <div class="lead-list">${cards}</div>`
}

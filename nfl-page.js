'use strict';
(async()=>{
 const root=document.getElementById('nfl'),notice=document.getElementById('nf-alert');
 try{
   const hash=sessionStorage.getItem('scoutboard.return');
   if(hash?.startsWith('#'))document.getElementById('nba-return').hash=hash;
 }catch{}
 async function get(file){
   const r=await fetch(file,{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('Unavailable');
   return r.json();
 }
 let base,data,signature,busy=false,nextBoundary=Infinity;
 const hour=3600000;
 const map=v=>v && typeof v==='object' && !Array.isArray(v);
 function boundary(d,now){
   let next=Infinity;
   function consider(t){if(t>now && t<next)next=t}
   consider(Date.parse(d.asOf)+24*hour);
   consider(Date.parse(d.checked)+hour/2);
   if(d.injury?.listed){
     consider(Date.parse(d.injury.at));
     consider(Date.parse(d.injury.at)+6*hour);
   }
   for(const g of d.games){
     consider(Date.parse(g.checkedAt||d.asOf)+hour/2);
     if(!g.timeTBD)consider(Date.parse(g.kick));
   }
   return next;
 }
 async function edition(){
   const d=await get('nfl.json');
   if(d?.season===2026 && Array.isArray(d.games) && !d.games.length)throw Error('Empty schedule');
   if(d?.season!==2026 || !Array.isArray(d.games) || !d.games.length ||
      !d.games.every(g=>g?.id) || !map(d.records) ||
      !(Date.parse(d.checked)>=Date.parse(d.asOf)))throw Error('Invalid edition');
   return d;
 }
 async function refresh(){
   if(!base)data=base=await edition();
   const live=await get('nfl-live.json');
   if(live?.season!==2026 || !map(live.updates) || !map(live.records) ||
      !(Date.parse(live.edition)>=Date.parse(base.asOf)) ||
      !(Date.parse(live.checked)>=Date.parse(data.checked)))throw Error('Invalid refresh');
   const key=JSON.stringify(live);
   if(key===signature)return;
   const source=live.edition===base.asOf?base:await edition();
   if(source.asOf!==live.edition || Date.parse(live.checked)<Date.parse(source.checked))
     throw Error('Mismatched edition');
   const games=new Map(source.games.map(g=>[String(g.id),g]));
   const prior=new Map(data.games.map(g=>[String(g.id),g]));
   for(const [id,u] of Object.entries(live.updates)){
     const g=games.get(id);
     if(!g || !u?.status || (u.checkedAt && !(Date.parse(u.checkedAt)<=Date.parse(live.checked))))
       throw Error('Invalid game update');
     const checkedAt=u.checkedAt||source.asOf;
     const old=prior.get(id);
     if(old && Date.parse(checkedAt)<Date.parse(old.checkedAt||data.asOf))
       throw Error('Older game update');
     games.set(id,{...g,status:u.status,scores:u.scores,checkedAt});
   }
   for(const [id,old] of Object.entries(data.records)){
     const next=live.records[id];
     if(!next||['gameId','team','id','line','stat','at','cut','kick'].some(k=>next[k]!==old[k]))
       throw Error('Missing or altered record');
   }
   data={...source,games:[...games.values()],checked:live.checked,records:live.records,injury:live.injury};
   base=source;
   signature=key;
 }
 async function poll(){
   if(busy||document.hidden)return;
   busy=true;
   const previous=data;
   let message='';
   try{
     await refresh();
   }catch(error){
     message=data?'Live update unavailable. Showing the last edition with its original timestamps.':error.message==='Empty schedule'?'Schedule unavailable. No matchups were returned. Retrying automatically.':'NFL data unavailable. Retrying automatically.';
     if(!data && root.textContent)root.textContent='';
   }finally{
     busy=false;
     if(notice.textContent!==message)notice.textContent=message;
     const now=Date.now();
     if(data && (previous!==data || now>=nextBoundary)){
       nextBoundary=boundary(data,now);
       window.renderNFL(root,data);
     }
   }
 }
 document.addEventListener('visibilitychange',poll);
 setInterval(poll,120000);
 await poll();
})();
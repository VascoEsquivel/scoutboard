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
 let data,busy=false;
 async function poll(){
   if(busy||document.hidden)return;
   busy=true;
   try{
     if(!data)data=await get('nfl.json');
     const live=await get('nfl-live.json');
     if(live.edition!==data.asOf)data=await get('nfl.json');
     if(live.edition!==data.asOf||data.season!==2026||live.season!==2026||!live.updates||!live.records)throw Error('Mismatched refresh');
     if(Date.parse(live.checked)>=Date.parse(data.checked)){
       data={...data,records:live.records,checked:live.checked,injury:live.injury,
         games:data.games.map(g=>{
           const update=live.updates[g.id];
           return update?{...g,status:update.status,scores:update.scores}:g;
         })};
     }
     notice.textContent='';
   }catch{
     notice.textContent=data?'Live update unavailable. Showing the last edition with its original timestamps.':'NFL data unavailable. Retrying automatically.';
     if(!data)root.textContent='';
   }finally{
     busy=false;
     if(data)window.renderNFL(root,data);
   }
 }
 document.addEventListener('visibilitychange',poll);
 setInterval(poll,120000);
 await poll();
})();

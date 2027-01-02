const liveGrades=(()=>{
let finals={},games={};
const key=p=>[p.date,p.a,p.b,p.at,p.id,p.stat,p.line].join('/');
function view(rows){
 return rows.map(p=>{
   const v=finals[key(p)],info=games[key(p)];
   if(info&&v&&info.checked>v.checked)return p;
   if(p.result!=='Ungraded'||!v||!/^\d+$/.test(v.id)||!Number.isSafeInteger(v.checked)||
     !(v.value===null||Number.isSafeInteger(v.value)&&v.value>=0))return p;
   const result=v.value===null?'Void':v.value>p.line?'Win':v.value===p.line?'Push':'Loss';
   return {...p,value:v.value??undefined,result,live:true};
 });
}
function phase(p,now=Date.now()){
 const info=games[key(p)];
 if(!info)return '';
 if(info.checked>now+60000||now-info.checked>20*60000)return 'stale';
 return info.state;
}
function accept(data,rows){
 let changed=false;
 for(const p of rows){
   if(p.result!=='Ungraded')continue;
   const k=key(p),v=data[k],game=data._games?.[k];
   const valid=x=>x&&typeof x.id==='string'&&/^\d+$/.test(x.id)&&Number.isSafeInteger(x.checked)&&x.checked>Date.parse(p.at)&&x.checked<=Date.now()+60000;
   if(valid(game)&&(!finals[k]||finals[k].id===game.id)&&['live','checking'].includes(game.state)&&(!games[k]||game.id===games[k].id&&game.checked>games[k].checked)){
     games[k]=game;changed=true;
   }
   if(valid(v)&&(!games[k]||games[k].id===v.id&&games[k].checked<=v.checked)&&(!finals[k]||v.id===finals[k].id&&v.checked>finals[k].checked)&&
      (v.value===null||Number.isSafeInteger(v.value)&&v.value>=0)){
     finals[k]=v;changed=true;
   }
 }
 return changed;
}
function start(rows){
 if(!rows?.length||!globalThis.window?.fetch||!globalThis.document?.addEventListener)return;
 function update(){
   const old=document.querySelector('#propWatch .pw-report');
   if(!old)return;
   const opened=[...old.querySelectorAll('details')].map(d=>d.open);
   const template=document.createElement('template');
   template.innerHTML=propReport();
   const fresh=template.content.firstElementChild;
   fresh.open=old.open;
   fresh.querySelectorAll('details').forEach((d,i)=>d.open=!!opened[i]);
   const focused=[...old.querySelectorAll('summary')].indexOf(document.activeElement);
   old.replaceWith(fresh);
   if(focused>=0)fresh.querySelectorAll('summary')[focused]?.focus({preventScroll:true});
 }
 let busy=false;
 async function poll(){
   if(document.hidden||busy||!/^https?:$/.test(location.protocol))return;
   busy=true;
   try{
     const r=await fetch('./finals.json',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});
     if(!r.ok)return;
     const data=await r.json();
     if(!data||typeof data!=='object'||Array.isArray(data))return;
     if(accept(data,rows))update();
   }catch{}finally{busy=false;refreshPropBadges()}
 }
 if(!rows.some(r=>r.result==='Ungraded'))return;
 document.addEventListener('visibilitychange',poll);
 setInterval(poll,120000);
 poll();
}
function checked(p){
 const ms=games[key(p)]?.checked;
 return ms?new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'}).format(new Date(ms))+' ET':'';
}
return {start,view,phase,accept,checked};
})();

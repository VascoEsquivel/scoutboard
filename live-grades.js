const liveGrades=(()=>{
let finals={};
const key=p=>[p.date,p.a,p.b,p.at,p.id,p.stat,p.line].join('/');
function view(rows){
 return rows.map(p=>{
   const v=finals[key(p)];
   if(p.result!=='Ungraded'||!v||!/^\d+$/.test(v.id)||!Number.isSafeInteger(v.checked)||
     !(v.value===null||Number.isSafeInteger(v.value)&&v.value>=0))return p;
   const result=v.value===null?'Void':v.value>p.line?'Win':v.value===p.line?'Push':'Loss';
   return {...p,value:v.value??undefined,result,live:true};
 });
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
     let changed=false;
     for(const p of rows){
       if(p.result!=='Ungraded')continue;
       const k=key(p),v=data[k];
       if(v&&(!finals[k]||v.checked>finals[k].checked)){
         finals[k]=v;changed=true;
       }
     }
     if(changed)update();
   }catch{}finally{busy=false}
 }
 if(!rows.some(r=>r.result==='Ungraded'))return;
 document.addEventListener('visibilitychange',poll);
 setInterval(poll,120000);
 poll();
}
return {start,view};
})();

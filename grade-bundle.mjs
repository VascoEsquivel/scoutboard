import {matchup,easternTime,scheduleSource} from './refresh-schedule.mjs';
import {finalStats} from './refresh-history.mjs';
import {fromSummary,playerLines,summarySource} from './final-box.mjs';
import {grade} from './prop-records.mjs';
const cols={PTS:2,REB:3,AST:4,'3PM':5,STL:7,BLK:8};
function check(ok,message){if(!ok)throw Error(message)}
const five=300000,dayMs=86400000;
function findFinal(events,p,record){
 const stamp=easternTime(new Date(p.at));
 if(stamp.date!==p.date||stamp.time>=p.tip||p.cut>=p.date||![p.a,p.b].includes(p.team)||
    !Object.hasOwn(cols,p.stat)||!Number.isSafeInteger(p.id)||!Number.isFinite(p.line))return;
 const matches=[];
 for(const event of events){
   try{
     const [a,b,tip]=matchup(event,p.date,new Set());
     if(a===p.a&&b===p.b)matches.push({event,tip});
   }catch{} // A postponed or malformed unrelated game must never block this final.
 }
 if(matches.length!==1)return;
 const [{event:e,tip}]=matches,c=e.competitions[0];
 if(tip!==p.tip||events.filter(v=>v?.id===e.id).length!==1||e.id==='401909456'||
    e.season?.year!==2027||e.season.type!==2||e.season.slug!=='regular-season')return;
 const status=e.status.type.name;
 if(status!=='STATUS_FINAL'){
   if([e,c].every(v=>v.status.type.completed===false)&&['STATUS_IN_PROGRESS','STATUS_HALFTIME','STATUS_END_PERIOD'].includes(status))record(e.id,'live');
   return;
 }
 if(![e,c].every(v=>v.status.type.completed===true))return;
 record(e.id,'checking');
 const a=finalStats(c,'away'),h=finalStats(c,'home');
 if(!a.pts||!h.pts||a.pts===h.pts||!a.reb||!h.reb)return;
 return {id:e.id,date:p.date,away:p.a,home:p.b,a,h};
}
function verify(p,g,raw){
 check(raw.header.competitions.length===1&&raw.header.competitions[0].id===g.id,'Competition mismatch');
 const box=playerLines(g,raw,fromSummary(g,raw));
 check(box.players[p.id]?.[0]===p.name,'Player mismatch');
 const [row]=grade({pick:p},{games:[g]},{games:{[g.id]:box}});
 check(row.result!=='Ungraded','Missing appearance');
 return row;
}
async function request(url){
 const r=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(12000)});
 check(r.ok&&/^application\/json/i.test(r.headers.get('content-type')),'Unavailable feed');
 return r.json();
}
export function tracker(get=request,previous={}){
 const verified=new Map(),next=new Map(),ids=new Map();
 const states={};
 let busy=false;
 const key=p=>[p.date,p.a,p.b,p.at,p.id,p.stat,p.line].join('/');
 const view=rows=>rows.map(p=>verified.get(key(p))||p);
 const snapshot=()=>Object.fromEntries([...verified].map(([k,p])=>[k,{id:ids.get(k),value:p.value??null,checked:p.checked}]));
 function restore(rows){
   for(const p of rows){
     const k=key(p),v=previous[k],phase=previous._games?.[k];
     if(phase&&/^\d+$/.test(phase.id)){
       ids.set(k,phase.id);
       if(v&&(v.id!==phase.id||v.checked<phase.checked))continue;
     }
     if(p.result!=='Ungraded'||!v||!/^\d+$/.test(v.id)||!Number.isSafeInteger(v.checked)||
       !(v.value===null||Number.isSafeInteger(v.value)&&v.value>=0))continue;
     const result=v.value===null?'Void':v.value>p.line?'Win':v.value===p.line?'Push':'Loss';
     verified.set(k,{...p,value:v.value??undefined,result,live:true,checked:v.checked});
     ids.set(k,v.id);
     next.set(k,v.checked+6*five);
   }
 }
 async function tick(rows,now){
   if(busy)return;
   const {date,time}=easternTime(new Date(now)),due=new Map();
   for(const p of rows){
     const age=(Date.parse(date)-Date.parse(p.date))/dayMs;
     if(!(age>=0&&age<=3)||age===0&&time<p.tip||now<(next.get(key(p))||0))continue;
     if(p.result!=='Ungraded')continue; // daily history already rechecks archived finals
     if(!due.has(p.date))due.set(p.date,[]);
     due.get(p.date).push(p);
   }
   if(!due.size)return;
   busy=true;
   try{
     for(const [date,picks] of [...due].reverse()){
       for(const p of picks)next.set(key(p),now+five);
       let events;
       try{({events}=await get(scheduleSource+'?dates='+date.replaceAll('-','')))}catch{continue}
       await Promise.all(picks.map(async p=>{
         const k=key(p);
         try{
           const g=findFinal(events,p,(id,state)=>{
             if(!ids.has(k)||ids.get(k)===id)states[k]={id,state,checked:now};
           });
           if(!g||ids.has(k)&&ids.get(k)!==g.id)return;
           const row=verify(p,g,await get(summarySource+'?event='+g.id));
           ids.set(k,g.id);
           verified.set(k,{...row,live:true,checked:now});
           next.set(k,now+6*five);
         }catch{} // Keep only a previously verified result, never a partial update.
       }));
     }
   }finally{busy=false}
 }
 return {tick,view,restore,snapshot,states};
}

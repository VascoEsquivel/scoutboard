import {certify,crosswalk,injuries,load,schedule,weekGames} from './nfl-source.mjs';
import {analyze} from './nfl-model.mjs';
import {captureNFL,gradeNFL} from './nfl-records.mjs';
import assert from 'node:assert/strict';
const hour=3600000;
const visible=({a,h,...game})=>game;
const same=(a,b)=>a.id===b.id&&a.away===b.away&&a.home===b.home&&a.week===b.week&&a.phase===b.phase&&Date.parse(a.kick)===Date.parse(b.kick);
const iso=()=>new Date().toISOString();
function relevant(injury,analysis){
 if(!injury)return null;
 const group=new Set(Object.values(analysis).flatMap(a=>a.candidates.map(c=>c.id)));
 return {at:injury.at,listed:Object.fromEntries(Object.entries(injury.listed).filter(([k])=>group.has(k)))};
}
// ESPN rounds its timestamp to a second. Wait out small positive clock
// skew instead of moving the source timestamp back to make a pick qualify.
async function alignClock(report,get){
 const ahead=Date.parse(report?.at)-Date.now();
 if(get===load&&ahead>0&&ahead<=3000)await new Promise(r=>setTimeout(r,ahead+5));
}
export async function daily(cache={},get=load){
 const {games,teams}=await schedule(get);
 const refs=await crosswalk(games,get);
 const prior=new Map((cache.games||[]).map(g=>[g.id,g]));
 const queue=games.filter(g=>g.status==='checking');
 const total=queue.length;
 let failures=0;
 async function worker(){
   while(queue.length&&failures<5){
     const g=queue.shift(),old=prior.get(g.id);
     const good=old?.a&&old.h&&same(g,old)&&g.scores[0]===old.a.pts&&g.scores[1]===old.h.pts;
     if(good)Object.assign(g,{a:old.a,h:old.h,status:'final'});
     // Revisit a rotating older week in addition to the last four days.
     const rotating=1+Math.floor(Date.now()/(24*hour))%18;
     if(good&&g.week!==rotating&&Date.now()-Date.parse(g.kick)>96*hour)continue;
     try{
       Object.assign(g,certify(g,await get('summary?event='+g.id),refs));
     }catch(e){
       console.warn('NFL box held',g.id,e.message);
       if(/429|403/.test(e.message))failures=5;else failures++;
     }
     await new Promise(resolve=>setTimeout(resolve,300));
   }
 }
 await Promise.all([worker(),worker()]);
 const finals=games.filter(g=>g.status==='final');
 assert(finals.length>=total*.98,'Insufficient verified NFL coverage');
 console.log('NFL boxes',finals.length,'of',total);
 const injury=await injuries(get).catch(()=>null);
 await alignClock(injury,get);
 return {season:2026,teams,games,asOf:iso(),boxAsOf:finals.at(-1)?.kick,injury};
}
export function edition(facts,records={},now=new Date()){
 const {analysis,backtest}=analyze(facts);
 const saved=gradeNFL({...facts,games:facts.games.filter(g=>g.status==='final')},captureNFL(facts,analysis,records,now));
 const injury=relevant(facts.injury,analysis);
 const games=facts.games.map(visible);
 return {season:2026,asOf:facts.asOf,checked:facts.asOf,boxAsOf:facts.boxAsOf,teams:facts.teams,
   games,analysis,backtest,injury,records:saved};
}
export function stateOf(data){
 return {season:2026,edition:data.asOf,checked:data.checked,records:data.records,injury:data.injury,updates:{}};
}
// Keep the tested daily edition immutable. This independent document has no
// training boxes and cannot alter model projections.
export async function refreshLive(data,previous,get=load,clock=()=>new Date()){
 assert.equal(previous.edition,data.asOf);
 const start=+clock(),records=previous.records;
 const active=data.games.filter(g=>!g.timeTBD&&
   (((previous.updates[g.id]?.status||g.status)!=='final'&&Date.parse(g.kick)<=start+6*hour&&Date.parse(g.kick)>start-12*hour)||
   (records[g.id]&&start-Date.parse(g.kick)<72*hour&&start>=Date.parse(g.kick)&&
    (records[g.id].result==='Ungraded'||clock().getUTCMinutes()<12))));
 if(!active.length)return previous;
 const matching=[],verified=[],updates={...previous.updates},analysis={};
 for(const slot of new Set(active.map(g=>g.phase+'/'+g.week))){
   const [phase,w]=slot.split('/'),week=+w;
   const raw=await get('scoreboard?dates=2026&seasontype='+(phase==='REG'?2:3)+'&week='+week);
   const games=weekGames(raw,week,phase,{});
   const checkedAt=clock().toISOString();
   for(const g of active.filter(g=>g.phase===phase&&g.week===week)){
     const fresh=games.find(v=>same(v,g));
     if(!fresh||fresh.timeTBD){updates[g.id]={status:'unavailable',checkedAt};continue}
     matching.push(fresh);
     if(fresh.status==='checking'){
       try{
         const final=certify(fresh,await get('summary?event='+g.id),{positions:{}});
         verified.push(final);
         fresh.status='final';
       }catch{ /* Wait for reconciled totals, never turn a missing row into zero. */ }
     }
     const last=updates[g.id]?.status||g.status;
     if(last!=='final'||fresh.status==='final'){
       const before=updates[g.id];
       // Reuse the existing schedule stamp between checks that warrant a publication.
       if(!before||before.status!==fresh.status||['live','checking'].includes(fresh.status)||
          JSON.stringify(before.scores)!==JSON.stringify(fresh.scores)||
          (fresh.status==='scheduled'&&start-Date.parse(before.checkedAt||data.asOf)>=20*60000))
         updates[g.id]={status:fresh.status,scores:fresh.scores,checkedAt};
     }
   }
 }
 let injury=previous.injury;
 const upcoming=matching.filter(g=>g.status==='scheduled'&&Date.parse(g.kick)>start&&!records[g.id]);
 if(upcoming.length&&start-Date.parse(data.asOf)<24*hour){
   const report=await injuries(get).catch(()=>null);
   if(report){
     await alignClock(report,get);
     injury=relevant(report,data.analysis);
     for(const g of upcoming){
       const a=data.analysis[g.id];
       analysis[g.id]={pick:a?.candidates.find(c=>c.eligible&&(!Object.hasOwn(report.listed,c.id)||report.listed[c.id]==='Active'))};
     }
   }
 }
 const now=clock();
 const input={...data,screenedAt:now.toISOString(),games:matching,injury};
 const captured=captureNFL(input,analysis,records,now);
 const grades=gradeNFL({season:2026,games:verified},captured);
 for(const g of verified){
   const before=records[g.id];
   if(before?.value===0&&grades[g.id]?.result==='Ungraded')grades[g.id]=before;
 }
 const changed=JSON.stringify(grades)!==JSON.stringify(records)||JSON.stringify(updates)!==JSON.stringify(previous.updates);
 if(!changed&&!matching.some(g=>['live','checking'].includes(g.status))&&
    (!upcoming.length||start-Date.parse(previous.checked)<hour))return previous;
 return {...previous,records:grades,checked:now.toISOString(),injury,updates};
}

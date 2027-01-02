import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {tracker} from './grade-bundle.mjs';
const site='https://vascoesquivel.github.io/scoutboard/';
const fast=process.argv.includes('--fast');
const html=readFileSync('public/index.html','utf8');
const data=JSON.parse(html.split('id="payload" type="application/json">')[1].split('</script>')[0]);
const rows=data.propHistory||[];
const now=Date.now();
const get=file=>fetch(site+file+'?run='+now,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
let previous={};
if(!process.argv.includes('--offline-seed')){
 try{
   const r=await get('finals.json');
   if(r.ok)previous=await r.json();
   else if(fast||r.status!==404)throw Error('Finals unavailable '+r.status);
 }catch(e){
   if(fast)throw e;
   console.warn('::warning::Could not restore prior live overlay. Rechecking pending picks.');
 }
}
const board=tracker(undefined,previous);
board.restore(rows);
// Once a grade is stable, spread correction checks across half-hour windows.
const due=rows.filter(p=>{
 const v=previous[[p.date,p.a,p.b,p.at,p.id,p.stat,p.line].join('/')];
 return !v||!fast||Math.floor(now/600000)%3===0;
});
await board.tick(due,now);
const fresh=board.snapshot();
// Keep already-open tabs synchronized when daily history takes over or is corrected.
if(!fast)for(const p of rows){
 if(p.result==='Ungraded')continue;
 const game=data.history.games.find(g=>g.date===p.date&&g.away===p.a&&g.home===p.b);
 if(!game||!(Number.isSafeInteger(p.value)||p.result==='Void'))continue;
 const key=[p.date,p.a,p.b,p.at,p.id,p.stat,p.line].join('/');
 fresh[key]={id:game.id,value:p.value??null,checked:now};
}
// Keep the first verification timestamp until the value actually changes.
// Older results are retained for already-open tabs across the daily rollover.
const output={...previous};
let changed=false;
for(const [k,v] of Object.entries(fresh)){
 const old=previous[k];
 if(old&&v.id===old.id&&v.value===old.value)continue;
 changed=true;
 output[k]=v;
 console.log(k,v.value??'DNP');
}
// Never put an unfinished game in the verified result map.
const states={...previous._games};
for(const [k,v] of Object.entries(board.states)){
 if(output[k])continue;
 const old=states[k];
 if(old&&old.id!==v.id)continue;
 if(!old||old.state!==v.state||v.checked-old.checked>=5*60000){
   states[k]=v;
   changed=true;
 }
}
for(const k of Object.keys(states))if(output[k])delete states[k];
if(Object.keys(states).length)output._games=states;
else delete output._games;
if(fast&&changed){
 // A stale cache can never roll the site back to a different edition.
 const r=await get('index.html');
 if(!r.ok||await r.text()!==html)throw Error('Published edition changed. Skipping replacement.');
}
writeFileSync('public/finals.json',JSON.stringify(output)+'\n');
console.log(Object.keys(output).filter(k=>k!=='_games').length,'verified final records. Changes:',changed);
if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'changed='+changed+'\n');

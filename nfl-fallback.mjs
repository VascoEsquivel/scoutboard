// The last published pair is authoritative for captured records. Never mix
// editions or send any downloaded HTML into the public directory.
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const site='https://vascoesquivel.github.io/scoutboard/';
const fast=process.argv.includes('--fast');
async function remote(file){
 const r=await fetch(site+file+'?run='+Date.now(),{redirect:'error',signal:AbortSignal.timeout(12000)});
 assert(r.ok);
 return r.json();
}
const cached=f=>JSON.parse(readFileSync(f,'utf8'));
const write=(data,live)=>{
 assert(data.season===2026&&data.games.length>=272&&data.asOf===live.edition&&live.season===2026&&live.records);
 writeFileSync('public/nfl.json',JSON.stringify(data)+'\n');
 writeFileSync('public/nfl-live.json',JSON.stringify(live)+'\n');
};
try{
 const live=await remote('nfl-live.json');
 write(fast?cached('public/nfl.json'):await remote('nfl.json'),live);
 console.warn('::warning::NFL refresh incomplete. Retaining the published football edition.');
}catch(e){
 if(fast)throw e;
 if(existsSync('.nfl/edition.json')){
   const {data,live}=cached('.nfl/edition.json');
   write(data,live);
 }else write(cached('nfl.json'),cached('nfl-live.json'));
 console.warn('::warning::NFL sources unavailable. Using a saved edition with its original cutoff.');
}

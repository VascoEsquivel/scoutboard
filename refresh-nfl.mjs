import {readFileSync,writeFileSync,existsSync,mkdirSync,copyFileSync,appendFileSync} from 'node:fs';
import {daily,edition,refreshLive,stateOf} from './nfl-pipeline.mjs';
import assert from 'node:assert/strict';
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const write=(file,obj)=>writeFileSync(file,JSON.stringify(obj)+'\n');
const fast=process.argv.includes('--fast'),dir='public/',cache='.nfl/facts.json';
const remote=async file=>{
 const res=await fetch('https://vascoesquivel.github.io/scoutboard/'+file+'?run='+Date.now(),{redirect:'error',signal:AbortSignal.timeout(16000)});
 if(res.status===404&&!fast&&!existsSync('.nfl/edition.json'))return null;
 assert(res.ok);
 return res.text();
};
const old=JSON.parse(await remote('nfl-live.json'));
if(old)assert(old.season===2026&&old.records&&old.updates);
if(fast){
 const data=read(dir+'nfl.json');
 const next=await refreshLive(data,old);
 if(next!==old){
   assert.equal(await remote('index.html'),readFileSync(dir+'index.html','utf8'),'Different NBA edition');
   assert.equal(JSON.parse(await remote('nfl.json')).asOf,data.asOf,'Different NFL edition');
 }
 write(dir+'nfl-live.json',next);
 console.log('NFL changed',next!==old,'saved',Object.keys(next.records).length);
 if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'changed='+(next!==old)+'\n');
}else{
 mkdirSync('.nfl',{recursive:true});
 const prior=existsSync(cache)?read(cache):{};
 const facts=await daily(prior);
 const data=edition(facts,{...prior.records,...old?.records});
 const state=stateOf(data);
 write(cache,{...facts,records:data.records});
 write('.nfl/edition.json',{data,live:state});
 write(dir+'nfl.json',data);
 write(dir+'nfl-live.json',state);
 for(const f of ['nfl.html','nfl.css','nfl-ui.js','nfl-page.js'])copyFileSync(f,dir+f);
 console.log('NFL',data.games.length,'games,',Object.keys(data.records).length,'original picks');
}

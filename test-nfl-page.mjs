import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const script=readFileSync(new URL('./nfl-page.js',import.meta.url),'utf8');
const start=Date.parse('2027-01-02T00:00Z');
const stamp=m=>new Date(start+m*60000).toISOString();
async function setup(failed=false){
 const base={season:2026,asOf:stamp(0),checked:stamp(0),records:{},games:[
   {id:'a',kick:stamp(120),status:'scheduled'},{id:'b',kick:stamp(-60),status:'live'}]};
 const live={season:2026,edition:base.asOf,checked:stamp(10),records:{},injury:{at:stamp(0),listed:{}},
   updates:{a:{status:'scheduled',checkedAt:stamp(10)},b:{status:'live'}}};
 const state={base,live,failed,minute:10,renders:[],notice:{textContent:''},root:{}};
 const document={hidden:false,getElementById:id=>id==='nfl'?state.root:state.notice,
   addEventListener:(name,fn)=>{assert.equal(name,'visibilitychange');state.show=fn}};
 state.doc=document;
 await vm.runInNewContext(script,{document,AbortSignal,
   Date:class extends Date{static now(){return start+state.minute*60000}},
   setInterval:(fn,ms)=>{assert.equal(ms,120000);state.tick=fn},
   fetch:async file=>({ok:!state.failed||file==='nfl.json',json:()=>structuredClone(file==='nfl.json'?state.base:state.live)}),
   window:{renderNFL(root,d){assert.equal(root,state.root);state.renders.push(d)}}});
 return state;
}
test('unchanged polls and visibility preserve DOM, changed feed renders once',async()=>{
 const s=await setup();
 await s.tick();await s.show();
 assert.equal(s.renders.length,1);
 s.live.records.a={line:50};
 s.doc.hidden=true;await s.show();await s.tick();
 assert.equal(s.renders.length,1);
 s.doc.hidden=false;await s.show();await s.tick();
 assert.equal(s.renders.length,2);
 assert.equal(s.renders.at(-1).records.a.line,50);
});
test('per-game clocks, kickoff, injury and model expire once even offline',async()=>{
 const s=await setup();
 assert.equal(s.renders[0].games[1].checkedAt,stamp(0));
 assert.equal(s.renders[0].games[0].checkedAt,stamp(10));
 s.failed=true;
 for(const minute of [30,40,120,360,1440]){
   const count=s.renders.length;
   s.minute=minute-1;await s.tick();assert.equal(s.renders.length,count);
   s.minute=minute;await s.show();await s.tick();
   assert.equal(s.renders.length,count+1);
   assert.equal(s.renders.at(-1),s.renders[0]);
 }
});
test('initial overlay outage keeps base and retries',async()=>{
 const s=await setup(true);
 assert.equal(s.renders[0].checked,stamp(0));
 assert.match(s.notice.textContent,/unavailable/);
 s.failed=false;await s.tick();
 assert.equal(s.renders.at(-1).checked,stamp(10));
 assert.equal(s.notice.textContent,'');
});
test('rejects rollback, wrong season, unknown game and torn edition then swaps atomically',async()=>{
 const s=await setup();
 const original=s.live;
 for(const change of [{checked:stamp(9)},{edition:stamp(-1)},{season:2025},{updates:{bad:{status:'live'}}},
   {edition:stamp(11),checked:stamp(12)}]){
   s.live={...original,...change};await s.tick();
   assert.match(s.notice.textContent,/unavailable/);
   assert.equal(s.renders.length,1);
 }
 s.base={...s.base,asOf:stamp(11),checked:stamp(11)};
 await s.tick();await s.show();
 assert.equal(s.renders.length,2);
 assert.equal(s.renders[1].asOf,stamp(11));
});
test('new global check cannot roll back an individual game',async()=>{
 const s=await setup();
 s.live.checked=stamp(15);
 s.live.updates.a.checkedAt=stamp(8);
 await s.tick();
 assert.equal(s.renders.length,1);
 assert.match(s.notice.textContent,/unavailable/);
 s.live.updates.a.checkedAt=stamp(15);
 await s.tick();
 assert.equal(s.renders.length,2);
 assert.equal(s.renders[1].games[1].checkedAt,stamp(0));
});

test('temporary archive loss and changed original lines do not erase or replace records',async()=>{
 const s=await setup();
 s.live.records={a:{id:'12',stat:'rush',line:50,result:'Ungraded'}};
 await s.tick();
 for(const records of [{},{a:{...s.live.records.a,line:40}}]){
   s.live={...s.live,records};
   await s.tick();
   assert.equal(s.renders.at(-1).records.a.line,50);
   assert.match(s.notice.textContent,/unavailable/);
 }
});

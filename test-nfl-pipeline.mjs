import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {weekGames,injuries} from './nfl-source.mjs';
import {refreshLive,stateOf} from './nfl-pipeline.mjs';
const seed=JSON.parse(readFileSync('nfl.json','utf8'));
const game=seed.games.find(g=>g.id==='401873160');
const time=Date.parse(game.kick)-3600000,clock=()=>new Date(time);
const injury=()=>({season:{year:2026},status:'success',timestamp:clock().toISOString(),
 injuries:Array.from({length:32},(_,i)=>({id:String(i+1),injuries:[{athlete:{links:[{href:'/nfl/player/_/id/'+(100000+i)}]},status:'Out'}]}))});
function scoreboard(g=game,name='STATUS_SCHEDULED'){
 const date=g.kick,status={type:{name,completed:name==='STATUS_FINAL'}},id=g.id;
 return {season:{year:2026,type:2},week:{number:g.week},events:[{
   id,date,status,season:{year:2026,type:2},week:{number:g.week},
   competitions:[{id,date,timeValid:true,status,competitors:['away','home'].map(homeAway=>({
     homeAway,score:'21',team:{displayName:g[homeAway],abbreviation:g[homeAway]}}))}]
 }]};
}
const data={...seed,games:[game],asOf:new Date(time-7200000).toISOString()};
test('release data has isolated 2026 NFL schedule, 32 teams, 241 finals, no raw player tables',()=>{
 assert.equal(seed.games.length,272);
 assert.equal(new Set(seed.games.map(g=>g.id)).size,272);
 assert.equal(Object.keys(seed.teams).length,32);
 assert.equal(seed.games.filter(g=>g.status==='final').length,241);
 assert.ok(seed.games.every(g=>!g.a&&!g.h));
 assert.ok(seed.games.filter(g=>g.week===18).every(g=>g.timeTBD&&!seed.analysis[g.id].pick));
 assert.ok(seed.backtest.every(t=>t.n>0&&Number.isFinite(t.mae)&&Number.isFinite(t.recent)&&Number.isFinite(t.season)));
 assert.equal(seed.season,2026);
 assert.equal(Object.keys(seed.records).length,0);
});
test('fast screen uses original model cutoff and freezes first pick before kickoff',async()=>{
 const get=async path=>path==='injuries'?injury():scoreboard();
 const live=await refreshLive(data,stateOf(data),get,clock);
 const pick=live.records[game.id];
 assert.equal(pick.cut,data.asOf);
 assert.equal(pick.at,clock().toISOString());
 assert.equal(pick.result,'Ungraded');
 const updated=await refreshLive(data,live,get,clock);
 assert.deepEqual(updated.records,live.records);
 const late=await refreshLive(data,stateOf(data),get,()=>new Date(game.kick));
 assert.deepEqual(late.records,{});
});
test('moved kickoff, bad status flags and failed reports never create pre-kick records',async()=>{
 for(const get of [async()=>scoreboard({...game,kick:new Date(time).toISOString()}),
   async path=>{if(path==='injuries')throw Error('offline');return scoreboard()},
   async()=>scoreboard(game,'STATUS_IN_PROGRESS')]){
   const live=await refreshLive(data,stateOf(data),get,clock);
   assert.deepEqual(live.records,{});
 }
 const wrong=scoreboard();wrong.events[0].season.year=2027;
 assert.throws(()=>weekGames(wrong,17,'REG',{}));
 const bad=injury();bad.injuries[2].id=bad.injuries[0].id;
 await assert.rejects(injuries(async()=>bad));
});
test('a final signal with an unverified summary stays pending',async()=>{
 const board=scoreboard(game,'STATUS_FINAL');
 const live=await refreshLive(data,stateOf(data),async()=>board,()=>new Date(Date.parse(game.kick)+4*3600000));
 assert.equal(live.updates[game.id].status,'checking');
 assert.deepEqual(live.records,{});
});

test('a fast game update stamps only the game checked, leaving another timestamp intact',async()=>{
 const previous=stateOf(data)
 previous.updates['991']={status:'live',checkedAt:data.asOf}
 const live=await refreshLive(data,previous,async()=>scoreboard(game,'STATUS_IN_PROGRESS'),clock)
 assert.equal(live.updates[game.id].checkedAt,clock().toISOString())
 assert.equal(live.updates['991'].checkedAt,data.asOf)
 assert.notEqual(live.updates['991'].checkedAt,live.checked)
})

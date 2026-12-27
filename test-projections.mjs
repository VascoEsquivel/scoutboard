import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {playerProfiles} from './player-profiles.mjs';
import {fpWeights} from './player-log.mjs';
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const {createPlayerForecasts,createSleeperClient,createFantasyEngine,createScoutEngine}=runInNewContext(
  ['engine.js','sleeper.js','projections.js','fantasy-engine.js'].map(read).join('\n')+
  '\n;({createPlayerForecasts,createSleeperClient,createFantasyEngine,createScoutEngine})');
const {teams}=JSON.parse(read('snapshot.json'));
const plus=n=>'2026-12-'+String(n).padStart(2,'0');
const games=Array.from({length:6},(_,i)=>({id:String(i+1),away:'MIA',home:'BOS',date:plus(i+1)}));
const log={season:2027,players:{11:['Róbin Player Jr.','F'],12:['Alex Reserve','C']},games:{}};
for(const {id} of games)log.games[id]={a:[
  [11,id<4?20:30,50,12,11,4,7,1,2,3,32,10,1,3,20,2],
  [12,10,8,3,0,0,1,0,1,2,6,1,0,1,4,0]
],h:[],dnp:[]};
const fouls={season:2027,through:plus(6),players:{11:[6,1,2],12:[6,0,0]}};
const playerForm=playerProfiles({games,through:plus(6)},log,fouls);
const data={playerForm,teams,boxDate:plus(6),date:plus(7),games:{
  [plus(7)]:[['MIA','BOS','19:30']],[plus(8)]:[['MIA','ATL','20:00']],[plus(9)]:[['MIA','PHI','19:00']]
}};
const client=createSleeperClient(teams);
const player={name:'Robin Player',pos:'C',team:'MIA'};
const game={date:plus(7),time:'19:30',opp:'BOS'};
const config={weights:fpWeights,leagueRules:{season:'2026',extra:{oreb:1.5,dd:2,td:4,bonus_pt_40p:1,bonus_pt_50p:5,
  tf:-1,ff:-4,bonus_ast_15p:1,bonus_reb_20p:2}}};
const forecast=createPlayerForecasts(data,null);
const close=(v,expected)=>assert.ok(Math.abs(v-expected)<1e-8,v+' vs '+expected);
test('league importer keeps decimal weights, extra penalties and unknown rules, even through reload',()=>{
  const settings=client.scoring({pts:.7,reb:0,dd:3,tf:-2,bonus_ast_15p:1,extra_unmapped:7,oreb:Math.fround(1.2)});
  assert.deepEqual({...settings.extra},{bonus_ast_15p:1,dd:3,extra_unmapped:7,oreb:1.2,tf:-2});
  assert.equal(settings.weights.ast,0);
  const key='112233445566',entry={leagueId:key,member:key,owner:key,rosterId:2,season:'2026',syncedAt:1,directoryAt:1,
    players:[{...player,pid:'1',positions:['C'],slot:'Bench'}],missing:[],mode:'gamepick',scoring:settings};
  const restored=createSleeperClient(teams,{store:{getItem:()=>JSON.stringify(entry)}}).restore();
  assert.deepEqual({...restored.scoring.extra},{...settings.extra});
  const p=forecast(player,game,{weights:settings.weights,leagueRules:{season:'2026',...settings}});
  assert.deepEqual([...p.missing],['extra_unmapped']);
  assert.ok(p.partial);
});
test('role never swaps players, milestones score per game and a triple-double stacks',()=>{
  const p=forecast(player,game,config);
  assert.equal(p.n,6);close(p.minutes,27);
  close(p.base,(25+12+11+2+2+4-3+4.5)*27/25);
  close(p.bonuses,12);close(p.penalties,-1);
  close(p.value,p.base+11);
  assert.equal(p.group,'F');
  assert.equal(forecast({...player,pos:'PF'},game,config).value,p.value);
  assert.ok(forecast({...player,name:'Alex Reserve'},game,config).value<15);
  assert.equal(forecast(player,game,{...config,weights:{...fpWeights,pts:1}}).value-p.value,27);
});
test('the adjustment uses only supported, tested effects and is capped',()=>{
  const p=forecast(player,game,config);
  for(const sized of [true,false])for(const lift of [-500,500]){
    const get=createPlayerForecasts(data,{rate:(opp,group)=>{assert.equal(group,'F');return {lift,sized}}});
    const s=get(player,game,config);
    close(s.adjustment,sized?(p.base-4.5*27/25)*.03*Math.sign(lift):0);
  }
});
test('unknown, out, stale scoring and ambiguous rows have no projected FP',()=>{
  const dup={...data,playerForm:{...playerForm,players:[...playerForm.players,playerForm.players[0]]}};
  const limited={...data,playerForm:{...playerForm,players:[{...playerForm.players[0],min:29}]}};
  for(const p of [forecast({...player,team:'CHI'},game,config),forecast({...player,status:'Out'},game,config),
    forecast(player,game,{...config,localOverride:true}),forecast(player,game,{...config,leagueRules:{season:'2025'}}),
    forecast(player,game,{...config,leagueRules:{season:'2026',excluded:['dd']}}),
    createPlayerForecasts(dup,null)(player,game,config),createPlayerForecasts(limited,null)(player,game,config)]){
    assert.ok(p.reason);assert.equal(p.value,undefined);
  }
});
test('a restored cache takes splits only when every player and the team still agree',()=>{
  const team={pts:100,reb:30,ast:10,pm:10,pa:20,stl:5,blk:5,fga:80,fta:10,tov:10,or:10};
  const history={through:plus(2),games:[{...games[0],a:team}]};
  const lines=Array.from({length:5},(_,i)=>[11+i,48,20,6,2,2,4,1,1,2,16,2,1,2,8,2]);
  const players=Object.fromEntries(lines.map(([id])=>[id,['Test '+id,'C']]));
  const cached={players,games:{1:{a:lines.map(r=>r.slice(0,13)),h:[]}}};
  const release={games:{1:{a:[...lines].reverse()}}};
  const stat=()=>playerProfiles(history,cached,null,release).players[0].totals.oreb;
  assert.equal(stat(),2);
  lines[1][12]=0;
  assert.equal(stat(),undefined);
  lines[1][12]=1;
  team.or=11;
  assert.equal(stat(),undefined);
  assert.ok(cached.games[1].a.every(r=>r.length===13));
});
test('a later box score or a future foul snapshot cannot change an earlier player history',()=>{
  const history={games,through:plus(5)};
  const one=playerProfiles(history,log,fouls);
  const other=structuredClone(log);other.games['6'].a[0][2]=120;
  assert.deepEqual(playerProfiles(history,other,fouls),one);
  assert.equal(one.players[0].n,5);
  assert.equal(one.players[0].totals.ff,undefined);
});
test('past tips, injured players and unverified names are ineligible, ties go to the earlier tip',()=>{
  const engine=createFantasyEngine(data,createScoutEngine(data));
  const list=[{...player,name:'No One'},player,{...player,name:'Alex Reserve',status:'Out'}];
  const plan=engine.plan(list,plus(7),7,'fp',{...config,weekly:true,clock:{day:plus(7),time:'19:30'}});
  const [leader,...rest]=plan.rows;
  assert.equal(leader.best.date,plus(8));
  assert.equal(leader.games[0].projection.past,true);
  assert.equal(leader.countedGames.length,1);
  assert.ok(rest.every(r=>!r.best&&!r.countedGames.length));
  const prior=engine.plan([player],plus(7),7,'fp',{...config,weekly:false,clock:{day:plus(7),time:'19:29'}});
  assert.equal(prior.rows[0].countedGames.length,3);
});
test('league role exclusions and verified extra scoring support incomplete split history',()=>{
  const partial=structuredClone(log);partial.games['1'].a[0].length=13;
  const x=playerProfiles({games,through:plus(6)},partial,null);
  const estimate=createPlayerForecasts({...data,playerForm:x},null)(player,game,config);
  close(estimate.parts.find(t=>t.key==='oreb').amount,15*27/130);
  assert.deepEqual([...estimate.missing],['tf','ff']);
  assert.equal(estimate.splits,5);
  const injury=client.profile({team:'MIA',full_name:player.name,position:'C',injury_status:'Out'});
  assert.equal(injury.status,'Out');
});

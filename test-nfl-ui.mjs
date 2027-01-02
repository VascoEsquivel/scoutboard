import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const source=readFileSync('nfl-ui.js','utf8')
const helpers=vm.runInNewContext(source.replace('window.renderNFL=function','window.test={teamMark,reason,currentGame,phaseOf,outcome,validRecord,roundName,explore};window.renderNFL=function')+';window.test',{window:{}})
const now=Date.parse('2027-01-02T18:00Z')
const iso=minutes=>new Date(now+minutes*60000).toISOString()
const g={id:'1',away:'BUF',home:'NYJ',phase:'REG',week:17,status:'scheduled',kick:iso(120),checkedAt:iso(-5)}
const d={season:2026,asOf:iso(-60),checked:iso(-1),injury:{at:iso(-15),listed:{}}}
const p={stat:'pass',id:'123',name:'Player',eligible:true,line:200,team:'BUF',at:iso(-10),cut:iso(-60),gameSeason:2026,
  gameId:'1',kick:g.kick,away:g.away,home:g.home,week:17,phase:'REG',result:'Win',value:225}
test('a new global check cannot make old live or checking games current',()=>{
 for(const status of ['live','checking']){
   const old={...g,status,checkedAt:iso(-31),kick:iso(-180)}
   assert.equal(helpers.phaseOf(old,d,now),'Stale')
   assert.equal(helpers.currentGame([old,g],d,now),g)
 }
 assert.equal(helpers.phaseOf({...g,status:'live'},d,now),'Live')
 assert.equal(helpers.roundName('POST',4),'Super Bowl')
})
test('no unlocked promotion on stale model, stale report, old game, uncertain player or Week 18',()=>{
 const a={pick:{...p,eligible:undefined},candidates:[p]}
 assert.equal(helpers.reason(g,a,d,now),'')
 for(const data of [{...d,asOf:iso(-1440)},{...d,injury:{at:iso(-400),listed:{}}},{...d,injury:null},
   {...d,injury:{at:iso(-5),listed:{123:'Questionable'}}}])assert.ok(helpers.reason(g,a,data,now))
 assert.ok(helpers.reason({...g,checkedAt:iso(-35)},a,d,now))
 assert.ok(helpers.reason({...g,week:18},a,d,now))
})
test('archive identity is independent of schedule and stale data, only matching results settle',()=>{
 const game={...g,status:'final'}
 assert.ok(helpers.validRecord(p,'1',2026))
 assert.equal(helpers.validRecord({...p,at:g.kick},'1',2026),false)
 assert.equal(helpers.outcome(game,p),'Win')
 for(const change of [{kick:iso(130)},{status:'checking'},{status:'unavailable'},{home:'NE'},{timeTBD:true}])
   assert.equal(helpers.outcome({...game,...change},p),'Ungraded')
 for(const [result,value] of [['Push',200],['Loss',0],['Loss',-1],['Void',null]])assert.equal(helpers.outcome(game,{...p,result,value}),result)
 for(const value of [null,undefined,199])assert.equal(helpers.outcome(game,{...p,value}),'Ungraded')
 assert.equal(helpers.outcome(undefined,p),'Ungraded')
})
test('strict over and inclusive historical counts differ on ties',()=>{
 const html=helpers.explore({...p,values:[175,200,225]},'200')
 assert.match(html,/1\/3 above · 1 tied/)
 assert.match(html,/200\+<\/small><strong>2 \/ 3/)
})

test('NFL scoreboard marks use known ESPN codes only and leave names to the adjacent text',()=>{
  for(const code of 'ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WSH'.split(' ')){
    const mark=helpers.teamMark(code)
    assert.ok(mark.includes('scoreboard/'+code.toLowerCase()+'.png"'))
    assert.match(mark,/alt="" width="32" height="32"/)
  }
  for(const invalid of ['WAS','LA','../bad',null])assert.equal(helpers.teamMark(invalid),'')
})

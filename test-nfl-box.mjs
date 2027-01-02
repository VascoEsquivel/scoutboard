import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBox} from './nfl-box.mjs'

const g = {id:'401872656',kick:'2026-09-10T00:20:00Z',week:1,phase:'REG',away:'NE',home:'SEA'}
function fixture() {
  const competitors = ['NE','SEA'].map((abbreviation, i) => ({
    team:{abbreviation,id:i?'26':'17'}, homeAway:i?'home':'away', score:'10',
    linescores:['0','7','3','0','0'].map(displayValue => ({displayValue}))
  }))
  const game = {id:g.id,date:'2026-09-10T00:20Z',competitors,
    status:{type:{completed:true,state:'post',name:'STATUS_FINAL',detail:'Final/OT'}}}
  const teams = competitors.map(({team,homeAway}) => ({team:{...team},homeAway,
    statistics:Object.entries({totalYards:'12',netPassingYards:'14',rushingYards:'-2',
      rushingAttempts:'1',completionAttempts:'1/2',sacksYardsLost:'1-6',totalOffensivePlays:'4'})
      .map(([name,displayValue])=>({name,displayValue}))}))
  const players = competitors.map(({team}, i) => {
    const qb = {id:String(i+1),displayName:'Passer',position:{abbreviation:'QB'}}
    const wr = {id:String(i+3),displayName:'Receiver'}
    const group = (name,keys,athlete,stats,totals=stats) => ({
      name,keys,athletes:[{athlete,stats}],totals:[...totals]
    })
    return {team:{...team},statistics:[
      group('passing',['completions/passingAttempts','passingYards','passingTouchdowns',
        'sacks-sackYardsLost'],qb,['1/2','20','1','1-6'],['1/2','14','1','1-6']),
      group('rushing',['rushingAttempts','rushingYards'],qb,['1','-2']),
      group('receiving',['receptions','receivingYards','receivingTargets','receivingTouchdowns'],
        wr,['1','20','2','1'])
    ]}
  })
  return {header:{id:g.id,week:1,season:{year:2026,type:2},league:{slug:'nfl'},competitions:[game]},
    boxscore:{teams:teams.reverse(),players}}
}

test('OT tie, gross passing, negative rushing, mapped and embedded positions, unknowns',()=>{
  const {a,h} = parseBox(g,fixture(),{3:'WR'})
  assert.equal(a.pts,h.pts)
  assert.equal(a.yards,12)
  assert.deepEqual(a.players[0],{id:'1',name:'Passer',pos:'QB',att:2,cmp:1,pass:20,passTD:1,
    car:1,rush:-2,tgt:null,rec:null,yds:null})
  assert.equal(a.players[1].pos,'WR')
  assert.equal(h.players[1].pos,'OTHER')
  assert.equal(a.inactive,undefined)
})
test('reject mismatched schedule identities',()=>{
  for(const change of [{id:'99'},{week:2},{phase:'POST'},{kick:'2026-09-10T01:20Z'},
    {home:'SF'},{home:'NE',away:'SEA'}]) assert.throws(()=>parseBox({...g,...change},fixture()))
})

for(const [name,breakBox] of Object.entries({
  season:h=>h.season.year--,
  competition:(_,c)=>c.id='99',
  live:(_,c)=>c.status.type.name='STATUS_IN_PROGRESS',
  incomplete:(_,c)=>c.status.type.completed=false,
  score:(_,c)=>c.competitors[1].score='13',
  partial:(_,c)=>c.competitors[0].linescores.splice(3),
  opponent:(_,c)=>c.competitors[0].team.id='1',
  sides:(_,c,b)=>b.teams[0].homeAway='away',
  identity:(_,c,b)=>b.players[1].team.id='17',
  yards:(_,c,b)=>b.teams[0].statistics[0].displayValue='13',
  missing:(_,c,b,s)=>s.pop(),
  duplicate:(_,c,b,s)=>s[1].athletes.push(s[1].athletes[0]),
  crossTeam:(_,c,b,s)=>s[2].athletes[0].athlete.id='4',
  blank:(_,c,b,s)=>s[0].athletes[0].stats[1]='',
  sacks:(_,c,b,s)=>s[0].athletes[0].stats[3]='1-5',
  pass:(_,c,b,s)=>s[0].athletes[0].stats[1]='14',
  targets:(_,c,b,s)=>s[2].totals[2]='1',
  receiving:(_,c,b,s)=>s[2].totals[1]=s[2].athletes[0].stats[1]='19',
  rush:(_,c,b,s)=>s[1].athletes[0].stats[1]='0'
})) test('reject invalid NFL box: '+name,()=>{
  const raw=fixture()
  breakBox(raw.header,raw.header.competitions[0],raw.boxscore,raw.boxscore.players[0].statistics)
  assert.throws(()=>parseBox(g,raw))
})

import {refreshLive,stateOf} from './nfl-pipeline.mjs'
test('NFL overlay grades one final while the second is live, then corrects only the first',async()=>{
  const other={...g,id:'1234',away:'BAL',home:'IND',status:'scheduled'}
  const data={season:2026,asOf:'2026-09-09T22:20Z',games:[{...g,status:'scheduled'},other],
    records:{},analysis:{},checked:'2026-09-09T22:20Z'}
  const records=data.records
  for(const game of data.games)records[game.id]={id:'1',stat:'pass',gameId:game.id,
    kick:game.kick,cut:data.asOf,at:'2026-09-09T23:20Z',team:game.away,line:20,result:'Ungraded',value:null}
  const status=final=>({type:{name:final?'STATUS_FINAL':'STATUS_IN_PROGRESS',completed:final}})
  const board={season:{year:2026,type:2},week:{number:1},events:data.games.map((game,i)=>({
    season:{year:2026,type:2},week:{number:1},id:game.id,date:game.kick,status:status(!i),
    competitions:[{id:game.id,date:game.kick,status:status(!i),timeValid:true,competitors:['away','home'].map(side=>({
      homeAway:side,score:'10',team:{abbreviation:game[side],displayName:game[side]}}))}]
  }))}
  const box=fixture()
  const clock=()=>new Date('2026-09-10T04:06Z')
  const get=async path=>path.includes('scoreboard')?board:box
  const first=await refreshLive(data,stateOf(data),get,clock)
  assert.equal(first.records[g.id].result,'Push')
  assert.equal(first.updates[other.id].status,'live')
  assert.equal(first.records[other.id].result,'Ungraded')
  const players=box.boxscore.players.find(p=>p.team.abbreviation==='NE')
  players.statistics[0].athletes[0].stats[1]='22'
  const invalid=await refreshLive(data,first,get,clock)
  assert.equal(invalid.records[g.id].value,20)
  players.statistics[0].totals[1]='16'
  players.statistics[2].athletes[0].stats[1]='22'
  players.statistics[2].totals[1]='22'
  const team=box.boxscore.teams.find(p=>p.team.abbreviation==='NE')
  team.statistics.find(s=>s.name==='totalYards').displayValue='14'
  team.statistics.find(s=>s.name==='netPassingYards').displayValue='16'
  const corrected=await refreshLive(data,first,get,clock)
  assert.equal(corrected.records[g.id].result,'Win')
  assert.equal(corrected.records[g.id].value,22)
  assert.equal(corrected.records[g.id].line,20)
  assert.equal(corrected.records[other.id].result,'Ungraded')
  assert.equal(first.records[g.id].result,'Push')
})

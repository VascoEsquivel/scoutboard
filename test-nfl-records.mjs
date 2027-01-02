import test from 'node:test';
import assert from 'node:assert/strict';
import {captureNFL, gradeNFL} from './nfl-records.mjs';

const now = new Date('2027-01-17T17:30Z');
const asOf = '2027-01-17T17:20Z';
const game = {id:'10', week:2, phase:'POST', kick:'2027-01-17T18:00Z',
  away:'A', home:'B', status:'scheduled'};
const pick = {id:'21', team:'A', name:'Runner', stat:'rush', line:50, x:55, values:[52]};
const data = {season:2026, asOf, games:[game], injury:{at:asOf, listed:{}}};
const analysis = {10:{pick}};
const capture = (d=data, a=analysis, previous={}, date=now) => captureNFL(d,a,previous,date);
const saved = capture();
const a = {pts:13, yards:300, players:[{id:'21',rush:55}]};
const h = {pts:13, yards:240, players:[]};
const final = {...game,status:'final',a,h};
const grade = (changes={}, records=saved) =>
  gradeNFL({...data,asOf:'2027-01-17T23:30Z',games:[{...final,...changes}]},records)[10];

test('original qualified snapshot survives refresh and nested values are isolated',()=>{
  assert.equal(saved[10].cut,asOf);
  assert.equal(saved[10].at,now.toISOString());
  assert.notEqual(saved[10].values,pick.values);
  const again = capture(data,{10:{pick:{...pick,line:60}}},saved);
  assert.deepEqual(again,saved);
  again[10].values.push(9);
  assert.deepEqual(saved[10].values,[52]);
  assert.deepEqual(capture(data,{10:{pick:null,candidates:[pick]}}),{});
});

test('no retrospective, distant, stale, ambiguous or uncertain locks',()=>{
  for (const change of [{status:'live'},{status:'checking'},{status:'final'},
    {timeTBD:true},{phase:'REG',week:18},{kick:now.toISOString()},{kick:'2027-01-19T18:00Z'}])
    assert.deepEqual(capture({...data,games:[{...game,...change}]}),{});
  for (const change of [{games:[game,game]}, {asOf:game.kick}, {asOf:'2027-01-17T16:00Z'},
    {injury:null},{injury:{at:'2027-01-16T17:00Z',listed:{}}},
    {injury:{at:asOf,listed:{21:'Questionable'}}}])
    assert.deepEqual(capture({...data,...change}),{});
  assert.deepEqual(capture(data,analysis,{},new Date('2027-01-17T18:01Z')),{});
});

test('one verified final grades independently and absent weeks remain archived',()=>{
  const live = {...game,id:'11',away:'C',home:'D'};
  const records = capture({...data,games:[game,live]},
    {...analysis,11:{pick:{...pick,id:'22',team:'C'}}});
  const mixed = gradeNFL({...data,games:[final,{...live,status:'live'}]},records);
  assert.equal(mixed[10].result,'Win');
  assert.equal(mixed[10].value,55);
  assert.equal(mixed[11].result,'Ungraded');
  assert.equal(records[10].result,'Ungraded');
  assert.deepEqual(gradeNFL({...data,games:[]},mixed),mixed);
});

test('regrade after correction is idempotent and preserves line and timestamp',()=>{
  const won = grade();
  const corrected = {a:{...a,players:[{id:'21',rush:50}]}};
  const push = grade(corrected,{10:won});
  assert.deepEqual(push,{...saved[10],result:'Push',value:50});
  assert.deepEqual(grade(corrected,{10:push}),push);
  assert.equal(won.result,'Win');
  for (const rush of [0,-4]) assert.equal(grade({a:{...a,players:[{id:'21',rush}]}}).result,'Loss');
});

test('only explicit uncontested inactive voids, unknown or conflicting evidence stays pending',()=>{
  assert.equal(grade({a:{...a,players:[],inactive:['21']}}).result,'Void');
  for (const change of [{timeTBD:true},{status:'checking'},{week:3},{phase:'REG'},{home:'C'},{kick:asOf},
    {a:null},{h:null},{a:{...a,players:[]}},{a:{...a,inactive:['21']}},{h:a},
    {a:{...a,players:[...a.players,...a.players]}},{a:{...a,players:[{id:'21',rush:null}]}}])
    assert.deepEqual(grade(change,{10:grade()}),saved[10]);
  for (const change of [{at:game.kick},{gameId:'11'},{cut:game.kick}])
    assert.equal(grade({},{10:{...saved[10],...change}}).result,'Ungraded');
});

test('home player gross passing yards come from exact stat only',()=>{
  const records = capture(data,{10:{pick:{...pick,team:'B',stat:'pass',line:250,x:265}}});
  const result = grade({a:h,h:{...h,players:[{id:'21',pass:260}]}},records);
  assert.equal(result.value,260);
  assert.equal(result.result,'Win');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {capture,grade,withSeed} from './prop-records.mjs';
import {context,scout} from './props.mjs';
const date='2026-12-25',cut='2026-12-24';
const pick=['Player','B','G','AST',4.8,4,30,1,9,8,4,3,10,10,20,42,[2,3,4,5,6,7,8,4,3,2]];
const data={date,calendarFetchedAt:date+'T16:45:00Z',boxDate:cut,games:{[date]:[['A','B','12:00']]},props:{picks:{[date]:[pick]}}};
const before=new Date(date+'T16:50:00Z');
const saved=capture(data,{},before);
test('first pre-tip pick is immutable, stale and at-tip builds cannot enter',()=>{
 assert.equal(Object.keys(saved).length,1);
 assert.equal(Object.values(saved)[0].expected,.4);
 assert.deepEqual(capture(data,{},new Date(date+'T17:00:00Z')),{});
 assert.deepEqual(capture({...data,calendarFetchedAt:cut+'T16:45:00Z'},{},before),{});
 assert.deepEqual(capture(data,saved,new Date(date+'T16:55:00Z')),saved);
});
test('grading distinguishes a confirmed absence from unknowns and resolves both sides of an integer line',()=>{
 const history={games:[{date,away:'A',home:'B',id:1}]};
 for(const [v,expected] of [[5,'Win'],[4,'Push'],[3,'Loss'],[null,'Void'],[undefined,'Ungraded']]){
   const box={a:[],h:v==null?[]:[[42,30,0,0,v]],dnp:v===null?[[42,1,2]]:[]};
   assert.equal(grade(saved,history,{games:{1:box}})[0].result,expected);
 }
 assert.equal(grade(saved,history,{games:{}})[0].result,'Ungraded');
});
test('missing model and insufficient history abstain',()=>{
 assert.equal(context({}),undefined);
 assert.equal(scout({}).pick('A','B',date),undefined);
});
test('line explorer reports ties, nearby half steps and limits',()=>{
 const view=runInNewContext(readFileSync('prop-view.js','utf8')+'\nlineResults');
 const html=view(pick.at(-1),'4');
 assert.match(html,/Over 4<\/b> · 4\/10 \(40%\) · 2 tied/);
 assert.match(html,/Over 3.5/);
 assert.match(html,/Over 4.5/);
 assert.match(html,/95% interval/);
 assert.match(view([1],'2.75'),/whole or half/);
});
test('the same guard matchup supports assists independently of points, with status and rating vetoes',()=>{
 const log={players:{},games:{}},board=scout(log);
 for(let i=0;i<30;i++)log.players[i]=['Player '+i,'G'];
 for(let day=1;day<=17;day++){
   for(let i=0;i<30;i+=2){
     const id=day+'-'+i;
     const row=j=>[j,32,10,2,j===0&&day>10?8:4,0,0,0,0,0,10,0,1];
     log.games[id]={a:[row(i)],h:[row(i+1)]};
     board.learn({id,away:String(i),home:String(i+1),date:'2026-12-'+String(day).padStart(2,'0')});
   }
 }
 const choose=(allowed,blocked)=>board.pick('2','1','2026-12-18',()=>({value:5,minutes:32}),{rate:()=>({sized:allowed,lift:5})},blocked);
 const p=choose(true);
 assert.equal(p.i,2);
 assert.equal(p.id,2);
 assert.equal(p.n,8);
 assert.equal(p.actual,7.5);
 assert.ok(p.expected<p.actual);
 assert.equal(choose(false),undefined);
 assert.equal(choose(true,new Set([2])),undefined);
});

test('the original pre-tip records from both editions survive cache loss, re-capture and verified grading',()=>{
 const original=withSeed(),before=JSON.stringify(original);
 assert.equal(Object.keys(original).length,12);
 for(const [key,p] of Object.entries(original)){
   assert.equal(key,[p.date,p.a,p.b].join('/'));
   if(p.date==='2027-01-01'){assert.equal(p.at,'2027-01-01T20:11:50.990Z');assert.equal(p.cut,'2026-12-31');continue}
   assert.equal(p.at,'2026-12-31T15:46:07.427Z');
   assert.equal(p.cut,'2026-12-30');
 }
 const key='2026-12-31/SAS/CHA',first=original[key];
 const existing={...first,at:'2026-12-31T15:45:00.000Z'};
 assert.deepEqual(withSeed({[key]:existing})[key],existing);
 const today={...data,date:first.date,calendarFetchedAt:first.at,boxDate:first.cut,
   games:{[first.date]:[[first.a,first.b,first.tip]]},props:{picks:{[first.date]:[pick]}}};
 const again=capture(today,original,new Date('2026-12-31T16:00:00Z'));
 assert.deepEqual(again,original);
 const final={games:[{date:first.date,away:first.a,home:first.b,id:123}]};
 const results=grade(again,final,{games:{123:{a:[[first.id,32,12,2,3,1,3,2]],h:[],dnp:[]}}});
 assert.equal(results.find(p=>p.id===first.id).result,'Win');
 assert.equal(results.filter(p=>p.result==='Ungraded').length,11);
 assert.equal(JSON.stringify(again),before);
 assert.equal(JSON.stringify(withSeed()),before);
});

function statusUI(){
 return runInNewContext(readFileSync('live-grades.js','utf8')+'\n'+readFileSync('prop-view.js','utf8')+'\n;({liveGrades,propBadge,lockedPick})');
}
const savedProp=Object.values(withSeed())[0];
const pending={...savedProp,result:'Ungraded'};
const statusKey=[pending.date,pending.a,pending.b,pending.at,pending.id,pending.stat,pending.line].join('/');
test('scheduled, unavailable, live, stale and verifying are distinct from pick results',()=>{
 for(const [state,age,label] of [['live',0,'● Live'],['checking',0,'Final · verifying'],['live',26,'Status stale']]){
   const {liveGrades,propBadge}=statusUI();
   assert.match(propBadge(pending,'2026-12-31 10:00'),/Scheduled/);
   assert.match(propBadge(pending,'2026-12-31 14:00'),/Status unavailable/);
   liveGrades.accept({_games:{[statusKey]:{id:'9',state,checked:Date.now()-60000*age}}},[pending]);
   const badge=propBadge(pending,'2026-12-31 14:00');
   assert.ok(badge.includes(label));
   assert.doesNotMatch(badge,/✓ Hit|× Miss|= Push|Void/);
 }
});
test('verified badges compare the original line, handle DNP and never cross identities',()=>{
 for(const [value,label] of [[2,'✓ Hit'],[1,'= Push'],[0,'× Miss'],[null,'– Void']]){
   const {liveGrades,propBadge,lockedPick}=statusUI();
   const payload={[statusKey]:{id:'9',value,checked:Date.now()}};
   liveGrades.accept(payload,[pending]);
   const [p]=liveGrades.view([pending]);
   assert.ok(propBadge(p).includes(label));
   assert.match(propBadge(p),/Over 1 STL/);
   for(const edit of [{id:5},{b:'DET'},{line:4},{stat:'PTS'},{at:'2026-12-31T16:00Z'}])assert.equal(liveGrades.view([{...pending,...edit}])[0].result,'Ungraded');
   assert.equal(lockedPick([p,p],p.date,p.a,p.b),null);
   assert.equal(lockedPick([p],p.date,p.b,p.a),null);
 }
});
test('wrong event IDs, older corrections and malformed signals cannot replace a verified result',()=>{
 const {liveGrades}=statusUI(),now=Date.now();
 liveGrades.accept({_games:{[statusKey]:{id:'9',state:'live',checked:now}}},[pending]);
 for(const edit of [{id:'8'},{checked:now-1},{value:-1},{checked:now+90000}]){
   liveGrades.accept({[statusKey]:{id:'9',checked:now,value:2,...edit}},[pending]);
   assert.equal(liveGrades.view([pending])[0].result,'Ungraded');
 }
 for(const checked of [now,now-1000])liveGrades.accept({[statusKey]:{id:'9',checked,value:checked===now?0:4}},[pending]);
 assert.equal(liveGrades.view([pending])[0].result,'Loss');
});

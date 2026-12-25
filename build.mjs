import {readFileSync as read, writeFileSync as write} from "node:fs";
import {pathToFileURL} from 'node:url';
import {validateSchedule} from './refresh-schedule.mjs';
import {validateHistory,warning} from './refresh-history.mjs';
import {validatePositions} from './refresh-positions.mjs';
import {teamRates} from './final-box.mjs';
import {groupRows,logCoverage,validatePlayerLog} from './player-log.mjs';
import {scorecard,walkForward} from './model.mjs';
import assert from "node:assert/strict";
// Form's ratings report card. It needs a player log with history's cutoff,
// only history's games, at least 98% of them and every one exact; cov says how
// many of history's games are logged. Anything else hides the card and never
// stops the build. Only the build command reports why, so test runs add no
// duplicate annotations.
function reportCard(history,file,warn){
  try{
    const log=validatePlayerLog(JSON.parse(read(file,'utf8')),history,{coverage:true});
    const base=scorecard(walkForward(groupRows(history,log),{through:history.through}));
    assert.ok(base!==null,'fewer than two complete test weeks');
    const card={...base,cov:logCoverage(log,history)};
    const size=JSON.stringify(card).length;
    assert.ok(size<=3072,'scorecard is '+size+' characters, over the 3072 limit');
    return card;
  }catch(e){
    warn(warning('Ratings report card hidden ('+(e?.message??e)+').'));
    return null;
  }
}
// Tests that rely on exact December 19 rankings use the original bundled calendar.
// Each source keeps its own cutoff, including the dated tracking/PPP snapshot.
export function assembleData({fixture=false,playerLog='player-log.json',warn=()=>{}}={}){
const data=JSON.parse(read('snapshot.json','utf8'));
data.statsEdition=data.date;
data.trackingDate=data.playDate=data.boxDate;
if(!fixture){
  const ids=Object.keys(data.teams);
  const schedule=validateSchedule(JSON.parse(read('schedule.json','utf8')),ids);
  const history=validateHistory(JSON.parse(read('history.json','utf8')),ids);
  assert.ok(history.through < schedule.date, 'Game history must end before the ET calendar edition');
  const positions=validatePositions(JSON.parse(read('positions-current.json','utf8')),data.teams,schedule.date);
  const rates=teamRates(history.games,ids);
  data.date=schedule.date;
  data.games=schedule.games;
  data.calendarSource=schedule.source;
  data.calendarFetchedAt=schedule.fetchedAt;
  data.history=history;
  data.boxDate=data.offDate=history.through;
  data.dv=positions.data;
  data.positionDate=positions.asOf;
  const scoreboard='https://www.espn.com/nba/scoreboard';
  data.sources={positions:positions.source,attack:{pm:scoreboard},box:scoreboard};
  data.off={};data.off10={};data.off5={};
  for(const id of ids){
    const {attack,defense,gp}=rates[id];
    [data.off[id],data.off10[id],data.off5[id]]=attack;
    data.box[id].gp=gp;
    // Retain tracking sample n and the six defender-distance columns.
    defense.forEach((line,i)=>Object.assign(data.box[id].windows[i],line));
    const pg=data.dv[id].PG;
    data.pos[id]={pg:pg.ast,pg3:pg.pm,pgpts:pg.pts,pgto:pg.tov};
    for(const [role,line] of Object.entries(data.dv[id]))data.pos[id]['reb'+role.toLowerCase()]=line.reb;
  }
  data.scorecard=reportCard(history,playerLog,warn);
}else{
  const positions=JSON.parse(read('position.json','utf8'));
  const offense=JSON.parse(read('offense.json','utf8'));
  const recent=JSON.parse(read('offense_splits.json','utf8'));
  assert.equal(positions.asOf,data.positionDate);
  assert.equal(offense.asOf,data.boxDate);
  assert.equal(recent.asOf,data.boxDate);
  Object.assign(data,{dv:positions.data,off:offense.data,off10:recent.last10,off5:recent.last5,
    offDate:offense.asOf, sources:{positions:positions.source,attack:offense.sources}, scorecard:null});
}
return data;
}
export function assemble(options={}){
const data=assembleData(options);
const {teams,games,box,pos}=data, ids=Object.keys(teams);
assert.equal(ids.length,30);
const marks=JSON.parse(read('logos.json','utf8'));
const logos={};
for(const id of ids){
  const raw=Buffer.from(marks[teams[id][3]]);
  assert.ok(raw.toString().includes('<svg')&&!/<script|javascript:|onload=/.test(raw.toString()));
  logos[id]='data:image/svg+xml;base64,'+raw.toString('base64');
  const d=box[id]; assert.ok(d.gp>0 && d.ng>0 && d.ng<=d.gp);
  assert.ok(typeof pos[id].pg==='number'&&pos[id].pg>0);
  for(const p of ['PG','SG','SF','PF','C']){
    const line=data.dv[id][p];
    for(const key of ['pts','reb','ast','pm','stl','blk','tov']) assert.ok(Number.isFinite(line[key])&&line[key]>=0);
    assert.equal(line.reb,pos[id]['reb'+p.toLowerCase()]);
  }
  assert.equal(data.dv[id].PG.ast,pos[id].pg);
  for(const f of [data.off,data.off10,data.off5]){
    assert.ok(f[id].pm<=f[id].pa&&f[id].or<=f[id].reb);
    for(const key of ['pm','pa','pct','reb','or','pts','ast']) assert.ok(Number.isFinite(f[id][key])&&f[id][key]>=0)
  }
  assert.equal(d.windows.length,3);
  for(const [idx,row] of d.windows.entries()){
    const {pm,pa,pct,reb,or,dr,n,oa,om,op,wa,wm,wp}=row;
    assert.ok(Math.abs(or+dr-reb)<.11,id);
    assert.ok(n>0 && n<=[d.gp,10,5][idx]);
    for(const [m,a,p] of [[pm,pa,pct],[om,oa,op],[wm,wa,wp]]){
      assert.ok(a>=m && m>=0 && p<=100 && p>=0 && Math.abs(m-a*p/100)<.107,id);
    }
  }
}
for(const matches of Object.values(games)){
  const sides=matches.flatMap(m=>m.slice(0,2));
  assert.equal(new Set(sides).size,sides.length);
  assert.ok(sides.every(k=>ids.includes(k)));
}
const embed=x=>JSON.stringify(x).replaceAll('<','\\u003c');
const {version}=JSON.parse(read('version.json','utf8'));
assert.match(version,/^\d+\.\d+\.\d+$/);
const tpl=read("template.html","utf8").replaceAll('{{VERSION}}',version);
const assets=files=>files.map(file=>read(file,'utf8')).join('\n');
const final=tpl.replace('/*STYLE*/',()=>assets(['style.css','position.css','fantasy.css','dashboard.css','scoring.css','decision.css','polish.css','court.css','lock-coach.css','form.css','edition.css','sleeper.css']))
.replace('/*PAYLOAD*/',()=>embed(data)).replace('/*LOGOS*/',()=>embed(logos))
.replace('/*ENGINE*/',()=>read('engine.js','utf8'))
.replace('/*MODULES*/',()=>`const VERSION='${version}';\n`+assets(['roster-import.js','fantasy-engine.js','scoring.js','decision.js','sleeper.js','sleeper-panel.js','fantasy.js','dashboard.js','court.js','lock-coach.js','attempt-model.js','form.js']))
.replace('/*APP*/',()=>read('app.js','utf8'));
return final;
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const html=assemble({warn:message=>console.log(message)});
  write('index.html',html);
  console.log('Built Scoutboard • '+html.length+' characters');
}

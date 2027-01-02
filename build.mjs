import {grade,withSeed} from './prop-records.mjs';
import {existsSync} from 'node:fs';
import {watches} from './props.mjs';
import {readFileSync as read, writeFileSync as write} from "node:fs";
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {validateSchedule} from './refresh-schedule.mjs';
import {validateHistory,warning} from './refresh-history.mjs';
import {teamRates} from './final-box.mjs';
import {groupRows,logCoverage,positionTable,starterRows,validatePlayerLog} from './player-log.mjs';
import {scorecard,walkForward} from './model.mjs';
import {playerProfiles,portraitDirectory} from './player-profiles.mjs';
import {matchupModel,rateMatchups,withRatings} from './ratings.mjs';
import assert from "node:assert/strict";
const espn='https://www.espn.com/nba/scoreboard';
// Everything that needs the player log. Position numbers use its verified games and keep a
// cutoff of their own. Form's ratings report card and the opponent-adjusted ratings need
// history's cutoff, only history's games, at least 98% of them and every one exact; cov
// says how many of history's games are logged. Anything less hides the card and pauses the
// ratings, so the page follows its older rules. A failure in the ratings alone keeps the
// card. None of this ever stops the build. Only the build command reports why, so test
// runs add no duplicate annotations.
function playerData(history,file,warn,rateGames){
  const fits=(name,x,limit)=>{
    // JSON would turn NaN and Infinity into null without a word.
    const size=JSON.stringify(x,(k,v)=>{
      assert.ok(typeof v!=='number' || Number.isFinite(v),name+' holds a number that is not finite');
      return v;
    }).length;
    assert.ok(size<=limit,name+' is '+size+' characters, over the '+limit+' limit');
    return x;
  };
  const without=(what,e)=>warn(warning(what+' ('+(e?.message??e)+').'));
  let log, positions, rows, results, scores;
  try{
    log=JSON.parse(read(file,'utf8'));
    const {through,data}=positionTable(log,history);
    positions={dv:data,positionDate:through};
  }catch(e){
    without('Position numbers and ratings report card hidden and matchup model paused',e);
    return {dv:null,positionDate:null,scorecard:null,model:null};
  }
  try{
    validatePlayerLog(log,history,{coverage:true});
    let fouls=null;
    try{fouls=JSON.parse(read('foul-rates.json','utf8'))}catch{ /* report missing rules in the planner */ }
    let seed=null;
    // The Actions cache replaces player-log.json with the last daily edition.
    // Keep any newer games and only supplement matching older lines from this release.
    if(process.env.GITHUB_ACTIONS==='true' && file==='player-log.json' &&
      Object.values(log.games).some(g=>g.a[0]?.length===13||g.h[0]?.length===13)){
      try{
        seed=JSON.parse(execFileSync('git',['show','HEAD:player-log.json'],{encoding:'utf8',maxBuffer:4*1024*1024}));
      }catch{warn(warning('Release splits unavailable. Using verified daily player lines alone.'))}
    }
    positions.playerForm=playerProfiles(history,log,fouls,seed);
    positions.playerForm.portraits=portraitDirectory(history,log);
    rows=groupRows(history,log);
    results=walkForward(rows,{through:history.through});
    const base=scorecard(results);
    assert.ok(base!==null,'fewer than two complete test weeks');
    scores=fits('scorecard',{...base,cov:logCoverage(log,history)},3072);
  }catch(e){
    without('Ratings report card hidden and matchup model paused',e);
    return {...positions,scorecard:null,model:null};
  }
  try{
    const rated=rateGames(rows,starterRows(history,log),results);
    return {...positions,scorecard:fits('scorecard',withRatings(scores,rated),3072),model:fits('model',matchupModel(rated),15360)};
  }catch(e){
    without('Matchup model paused',e);
    return {...positions,scorecard:scores,model:null};
  }
}
// Tests that rely on exact December 19 rankings use the original bundled calendar.
// Each source keeps its own cutoff, including the dated tracking/PPP snapshot.
export function assembleData({fixture=false,playerLog='player-log.json',warn=()=>{},rateGames=rateMatchups}={}){
const data=JSON.parse(read('snapshot.json','utf8'));
data.statsEdition=data.date;
data.trackingDate=data.playDate=data.boxDate;
if(!fixture){
  const ids=Object.keys(data.teams);
  const schedule=validateSchedule(JSON.parse(read('schedule.json','utf8')),ids);
  const history=validateHistory(JSON.parse(read('history.json','utf8')),ids);
  assert.ok(history.through < schedule.date, 'Game history must end before the ET calendar edition');
  const rates=teamRates(history.games,ids);
  data.date=schedule.date;
  data.games=schedule.games;
  data.calendarSource=schedule.source;
  data.calendarFetchedAt=schedule.fetchedAt;
  data.history=history;
  data.boxDate=data.offDate=history.through;
  data.sources={positions:espn,attack:{pm:espn},box:espn};
  data.off={};data.off10={};data.off5={};
  for(const id of ids){
    const {attack,defense,gp}=rates[id];
    [data.off[id],data.off10[id],data.off5[id]]=attack;
    data.box[id].gp=gp;
    // Retain tracking sample n and the six defender-distance columns.
    defense.forEach((line,i)=>Object.assign(data.box[id].windows[i],line));
  }
  Object.assign(data,playerData(history,playerLog,warn,rateGames));
}else{
  const positions=JSON.parse(read('position.json','utf8'));
  const offense=JSON.parse(read('offense.json','utf8'));
  const recent=JSON.parse(read('offense_splits.json','utf8'));
  assert.equal(offense.asOf,data.boxDate);
  assert.equal(recent.asOf,data.boxDate);
  Object.assign(data,{dv:positions.data,positionDate:positions.through,off:offense.data,off10:recent.last10,off5:recent.last5,
    offDate:offense.asOf, sources:{positions:espn,attack:offense.sources}, scorecard:null,model:null});
}
return data;
}
export function assemble(options={}){
const data=assembleData(options);
if(data.model && data.playerForm){
  try{
    let status='';
    try{status=read('status-log.ndjson','utf8')}catch(e){if(e.code!=='ENOENT')throw e}
    const log=JSON.parse(read(options.playerLog??'player-log.json','utf8'));
    data.props=watches(data,log,status);
    if(!options.playerLog){
      const file='archive/props-2027.json';
      data.propHistory=grade(withSeed(existsSync(file)?JSON.parse(read(file,'utf8')):{}),data.history,log);
      if(existsSync('prop-replay.json'))data.propReplay=JSON.parse(read('prop-replay.json','utf8'));
    }
  }catch(e){options.warn?.(warning('Player watches unavailable: '+e.message))}
}
const {teams,games,box}=data, ids=Object.keys(teams);
assert.equal(ids.length,30);
const marks=JSON.parse(read('logos.json','utf8'));
const logos={};
for(const id of ids){
  const raw=Buffer.from(marks[teams[id][3]]);
  assert.ok(raw.toString().includes('<svg')&&!/<script|javascript:|onload=/.test(raw.toString()));
  logos[id]='data:image/svg+xml;base64,'+raw.toString('base64');
  const d=box[id]; assert.ok(d.gp>0 && d.ng>0 && d.ng<=d.gp);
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
const final=tpl.replace('/*STYLE*/',()=>assets(['style.css','position.css','fantasy.css','dashboard.css','scoring.css','decision.css','polish.css','court.css','lock-coach.css','form.css','edition.css','sleeper.css','projections.css','props.css']))
.replace('/*PAYLOAD*/',()=>embed(data)).replace('/*LOGOS*/',()=>embed(logos))
.replace('/*ENGINE*/',()=>read('engine.js','utf8'))
.replace('/*MODULES*/',()=>`const VERSION='${version}';\n`+assets(['model-runtime.js','roster-import.js','projections.js','fantasy-engine.js','scoring.js','decision.js','sleeper.js','sleeper-panel.js','fantasy.js','dashboard.js','court.js','lock-coach.js','attempt-model.js','form.js','prop-view.js','live-grades.js']))
.replace('/*APP*/',()=>read('app.js','utf8'));
return final;
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const html=assemble({warn:message=>console.log(message)});
  write('index.html',html);
  console.log('Built Scoutboard • '+html.length+' characters');
}

// Position numbers come from the player log's verified games. The build adds Form's ratings
// report card and the adjusted ratings only from a log with history's cutoff, only history's
// games, at least 98% of them and every logged game exact. Offline: the log here is
// synthetic, built from the saved history in a temporary folder. The repository's
// player-log.json is never read.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assemble, assembleData} from './build.mjs';
import {scorecard, walkForward} from './model.mjs';
import {coverageNeeded, emptyLog, groupRows, mergeLines, serializeLog, starterRows, validatePlayerLog} from './player-log.mjs';
import {allowance, calls, matchupModel, rateMatchups, withRatings} from './ratings.mjs';

const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const {createFormView}=vm.runInNewContext(read('attempt-model.js')+'\n'+read('form.js')+'\n;({createFormView})');
const {createMatchupModel,createScoutEngine,createFantasyEngine}=vm.runInNewContext(['model-runtime.js','engine.js','fantasy-engine.js'].map(read).join('\n')+
  '\n;({createMatchupModel,createScoutEngine,createFantasyEngine})');
const history=JSON.parse(read('history.json'));
const codes=Object.keys(JSON.parse(read('snapshot.json')).teams);
const roles=['G','G','F','F','C'];
// Five 48-minute players per side. One carries the whole shooting line, so every
// row is a possible box score, and the counting stats are shared out exactly.
function lines(g,n){
  const players={}, side=(code,line)=>roles.map((role,i)=>{
    const id=1000*(codes.indexOf(code)+1)+i, share=k=>Math.floor(line[k]/5)+(i<line[k]%5?1:0);
    const shot=i===n%5?line:{pts:0,pm:0,pa:0,fga:0,fta:0};
    players[id]=['Player '+id,role];
    return [id,48,shot.pts,share('reb'),share('ast'),shot.pm,shot.pa,share('stl'),share('blk'),share('tov'),shot.fga,shot.fta,1];
  });
  return {a:side(g.away,g.a),h:side(g.home,g.h),dnp:[],players};
}
let log=emptyLog(history.through);
history.games.forEach((g,n)=>{log=mergeLines(log,g.id,lines(g,n))});
validatePlayerLog(log,history);
// History also runs through days without games, so its cutoff can be later than its last game.
const total=history.games.length, needed=coverageNeeded(total), lastGame=history.games.map(g=>g.date).sort().at(-1);
// The log without the given number of games, spread over the season.
function thinned(count){
  const copy=structuredClone(log), step=Math.floor(total/count);
  for(let i=0;i<count;i++)delete copy.games[history.games[i*step+Math.floor(step/2)].id];
  assert.equal(Object.keys(copy.games).length,total-count);
  return copy;
}
// What each defense allowed, straight from the rows of the games given.
const statAt={pts:2,reb:3,ast:4,pm:5,stl:7,blk:8,tov:9}, empty=()=>Object.fromEntries(Object.keys(statAt).map(k=>[k,0]));
function allowedIn(games){
  const data=Object.fromEntries(codes.map(t=>[t,{n:0,G:empty(),F:empty(),C:empty()}]));
  for(const {id,away,home} of games)for(const [rows,def] of [[log.games[id].a,home],[log.games[id].h,away]]){
    data[def].n++;
    for(const row of rows)for(const [k,i] of Object.entries(statAt))data[def][roles[row[0]%1000]][k]+=row[i];
  }
  return data;
}
const hidden={dv:null,positionDate:null,scorecard:null,model:null};
const shown=/How good are the matchup ratings\?/, checked=/What each label has to pass/;
const payload=html=>JSON.parse(html.split('id="payload" type="application/json">')[1].split('</script>')[0]);
const draw=data=>{
  const host={addEventListener(){},querySelector(){return null}};
  createFormView(host,data,{}).render(data.date);
  return host.innerHTML;
};
async function folder(run){
  const dir=await mkdtemp(join(tmpdir(),'scoutboard-build-'));
  try{await run(dir)}finally{await rm(dir,{recursive:true,force:true})}
}
async function build(dir,text,options){
  const file=join(dir,'player-log.json'), warnings=[];
  if(text!==undefined)await writeFile(file,text);
  return {data:assembleData({playerLog:file,warn:m=>warnings.push(m),...options}),warnings,file};
}

test('a player log that matches history adds the report card and the ratings to the page and changes nothing else',()=>folder(async dir=>{
  const {data,warnings,file}=await build(dir,serializeLog(log)), {scorecard:card,model}=data;
  assert.deepEqual(warnings,[]);
  assert.equal(card.v,2);
  assert.deepEqual(Object.keys(card),['v','warmupEnd','from','to','weeks','games','base','stats','mae','pick','target','cov','adjPick','checks']);
  assert.ok(card.weeks>=2 && card.from>='2026-11-16' && card.to<=history.through && card.games>0);
  assert.deepEqual(card.cov,[total,total]);
  assert.ok(JSON.stringify(card).length<=3072);
  assert.equal(model.through,history.through);
  assert.deepEqual(model.on,card.checks.on);
  assert.ok(JSON.stringify(model).length<=15360);
  assert.ok(createMatchupModel(data).rate('LAL','G','ast'));
  // Both come from every game and every starter in the log.
  const rows=groupRows(history,log), results=walkForward(rows,{through:history.through}), rated=rateMatchups(rows,starterRows(history,log),results);
  assert.deepEqual([card,model],[withRatings({...scorecard(results),cov:[total,total]},rated),matchupModel(rated)]);
  assert.equal(data.positionDate,lastGame);
  assert.deepEqual(data.dv,allowedIn(history.games));
  assert.equal(data.sources.positions,'https://www.espn.com/nba/scoreboard');
  const {data:plain}=await build(join(dir,'none'));
  const {playerForm,...withoutPlayers}=data;
  assert.equal(playerForm.players.length,150);
  assert.equal(playerForm.through,history.through);
  assert.deepEqual({...withoutPlayers,...hidden},plain);
  assert.equal(createMatchupModel(plain),null);
  const html=assemble({playerLog:file});
  assert.equal(html,assemble({playerLog:file}));
  assert.deepEqual([payload(html).scorecard,payload(html).model],[card,model]);
  assert.match(draw(payload(html)),shown);
  assert.match(draw(payload(html)),checked);
  assert.doesNotMatch(draw(plain),shown);
  // Budget player summaries separately. The original position and model limits still apply.
  const summaries=JSON.stringify({playerForm}).length-1;
  assert.ok(summaries<=1024*playerForm.players.length);
  const added=html.length-assemble({playerLog:join(dir,'none','player-log.json')}).length-summaries, table=JSON.stringify(data.dv).length;
  assert.ok(table<=8192,table+' characters');
  assert.ok(added>table && added<=table+18432,added+' characters');
}));

test('labels on the page use the same raw allowances as the checks in the build',()=>folder(async dir=>{
  const {data}=await build(dir,serializeLog(log)), scout=createScoutEngine(data,createMatchupModel(data)), planner=createFantasyEngine(data,scout);
  const {allowed,codes:teams}=rateMatchups(groupRows(history,log),starterRows(history,log),walkForward(groupRows(history,log),{through:history.through}));
  const weights={ast:1,stl:2,blk:2,reb:1,pm:.5,pts:.5,tov:-1}, fp=new Map();
  for(const date of Object.keys(data.games))for(const r of planner.plan(codes.flatMap(team=>['G','F','C'].map(pos=>({team,pos}))),date,1,'fp',{weights}).rows)
    for(const g of r.games)fp.set(g.opp+r.player.pos,g.metrics.fp);
  assert.ok(fp.size>60);
  for(const [i,g] of ['G','F','C'].entries())for(const [k,w] of calls){
    const wanted=allowance(allowed,i,w);
    for(const [d,t] of teams.entries()){
      const row=k==='fp'?fp.get(t+g):scout.recommend(t,null,0,g,k)[0];
      if(!row){assert.equal(k,'fp');continue}
      // The page and the build add the 30 teams in a different order, so the last digits of the gap can differ.
      assert.deepEqual([row.v,row.rank],[wanted[d].v,wanted[d].rank],[t,g,k].join());
      assert.ok(Math.abs(row.lift-wanted[d].lift)<1e-6,[t,g,k].join());
      assert.ok(row.adj.tier);
    }
  }
}));

test('a failure in the ratings alone keeps the four-way report card, pauses the model and says why',()=>folder(async dir=>{
  let rated;
  const text=serializeLog(log), damaged=change=>(...input)=>{const copy=structuredClone(rated??=rateMatchups(...input));change(copy);return copy};
  for(const [rateGames,reason] of [
    [()=>{throw new Error('No shrinkage fits these results')},'No shrinkage fits these results'],
    [()=>null,null],
    [damaged(r=>{r.codes=r.codes.map(c=>c+'x'.repeat(600))}),/^model is \d+ characters, over the 15360 limit$/],
    // A number that went wrong is never published as 0 or left out.
    [damaged(r=>{r.ratings[0].effect[2][5]=NaN}),'model holds a number that is not finite'],
    [damaged(r=>{r.typical[2].spread[1][3]=Infinity}),'model holds a number that is not finite'],
    [damaged(r=>{r.last.A.ratio[1]=NaN}),'scorecard holds a number that is not finite']
  ]){
    const {data,warnings}=await build(dir,text,{rateGames});
    assert.equal(data.model,null);
    assert.equal(data.scorecard.v,1);
    assert.deepEqual(data.scorecard.base,['lg','off','def','both']);
    assert.match(draw(data),shown);
    assert.doesNotMatch(draw(data),checked);
    assert.equal(warnings.length,1);
    const said=warnings[0].match(/^::warning::Matchup model paused \((.+)\)\.$/)[1];
    if(reason)assert.ok(typeof reason==='string'?said===reason:reason.test(said),said);
  }
}));

test('a log with 98% of history’s games, each exact, still adds the card and says how many are logged',()=>folder(async dir=>{
  const thin=thinned(total-needed);
  validatePlayerLog(thin,history,{coverage:true});
  const {data,warnings,file}=await build(dir,serializeLog(thin)), card=data.scorecard;
  assert.deepEqual(warnings,[]);
  assert.ok(data.model);
  assert.deepEqual(card.cov,[needed,total]);
  assert.ok(card.games>0 && card.games<=needed);
  assert.ok(JSON.stringify(card).length<=3072);
  const page=draw(payload(assemble({playerLog:file})));
  assert.match(page,shown);
  // cov runs to history's cutoff, which can fall after the card's last test Sunday, so the page dates the count by it.
  const n=x=>x.toLocaleString('en-US'), through=new Date(history.through+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  assert.ok(page.includes(` Verified player lines cover ${n(needed)} of ${n(total)} games played through ${through}.</p>`));
}));

test('a missing, damaged, thin or stale log hides the card, pauses the model and keeps only verified position numbers, with one warning',()=>folder(async dir=>{
  const {data:plain}=await build(join(dir,'none'));
  const first=history.games[0].id, last=history.games.at(-1).id, edit=change=>{
    const copy=structuredClone(log);
    change(copy);
    return JSON.stringify(copy);
  };
  const few=/Player log has fewer than ten verified games for a team/, stale=new RegExp('Player log ends 2026-11-01 but history ends '+history.through);
  const but=id=>history.games.filter(g=>g.id!==id);
  // One game under the 98% floor. Position numbers stop at the last day by which 98% were in, and need ten games a team.
  // The warning escapes the percent sign.
  const under=thin=>{
    const by=date=>history.games.filter(g=>g.date<=date), logged=games=>games.filter(g=>g.id in thin.games);
    const {date}=logged(history.games).findLast(g=>logged(by(g.date)).length>=coverageNeeded(by(g.date).length)), games=logged(by(date));
    const enough=codes.every(t=>games.filter(g=>g.home===t||g.away===t).length>=10);
    return [JSON.stringify(thin),enough?new RegExp('Player log covers '+(needed-1)+' of '+total+' games, fewer than the '+needed+' \\(98%25\\) the report card needs'):few,enough?games:undefined];
  };
  const latest=structuredClone(log);
  for(const g of history.games.slice(needed-1))delete latest.games[g.id];
  assert.ok(under(latest)[2]);
  // The third entry lists the games behind the position numbers. Without one they are hidden too.
  for(const [text,reason,games] of [
    [undefined,/ENOENT/],
    ['{"season":2027,',/JSON/],
    ['null',/Player log must have exactly season, through, source, players and games/],
    [edit(l=>{l.games={};l.players={}}),few],
    // Every game of one team has a player without a position.
    [edit(l=>{l.players[l.games[first].h[0][0]][1]=''}),few],
    under(latest),
    under(thinned(total-needed+1)),
    [edit(l=>{l.through='2026-11-01'}),stale,history.games],
    [edit(l=>{delete l.games[last];l.through='2026-11-01'}),stale,but(last)],
    [edit(l=>{l.games['1']=l.games[first]}),/Player log game 1 is not in the history/,history.games],
    [edit(l=>{l.games[first].a[0][2]+=1}),new RegExp('Player log game '+first+': \\w+ player totals disagree on pts'),but(first)]
  ]){
    const {data,warnings}=await build(dir,text);
    assert.deepEqual([data.scorecard,data.model],[null,null]);
    assert.deepEqual({...data,...hidden},plain);
    if(games)assert.deepEqual([data.positionDate,data.dv],[games.at(-1).date,allowedIn(games)]);
    else assert.deepEqual([data.positionDate,data.dv],[null,null]);
    assert.equal(warnings.length,1);
    assert.ok(warnings[0].startsWith('::warning::'+(games?'Ratings':'Position numbers and ratings')+' report card hidden and matchup model paused ('),warnings[0]);
    assert.match(warnings[0],/\)\.$/);
    assert.match(warnings[0],reason);
    assert.doesNotMatch(warnings[0],/[\r\n]/);
  }
}));

test('fixture builds never read the player log',()=>{
  const warnings=[];
  const data=assembleData({fixture:true,playerLog:join(tmpdir(),'no-such-scoutboard-log.json'),warn:m=>warnings.push(m)});
  assert.deepEqual([data.scorecard,data.model],[null,null]);
  assert.deepEqual(warnings,[]);
  assert.equal(data.positionDate,'2026-12-18');
  assert.deepEqual(Object.keys(data.dv),[...codes].sort());
});

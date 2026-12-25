// The build adds Form's ratings report card only from a player log with
// history's cutoff, only history's games, at least 98% of them and every logged
// game exact. Offline: the log here is synthetic, built from the saved history in
// a temporary folder. The repository's player-log.json is never read.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assemble, assembleData} from './build.mjs';
import {coverageNeeded, emptyLog, mergeLines, serializeLog, validatePlayerLog} from './player-log.mjs';

const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const {createFormView}=vm.runInNewContext(read('attempt-model.js')+'\n'+read('form.js')+'\n;({createFormView})');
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
const total=history.games.length, needed=coverageNeeded(total);
// The log without the given number of games, spread over the season.
function thinned(count){
  const copy=structuredClone(log), step=Math.floor(total/count);
  for(let i=0;i<count;i++)delete copy.games[history.games[i*step+Math.floor(step/2)].id];
  assert.equal(Object.keys(copy.games).length,total-count);
  return copy;
}
const shown=/How good are the matchup ratings\?/;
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
async function build(dir,text){
  const file=join(dir,'player-log.json'), warnings=[];
  if(text!==undefined)await writeFile(file,text);
  return {data:assembleData({playerLog:file,warn:m=>warnings.push(m)}),warnings,file};
}

test('a player log that matches history adds the report card to the page and changes nothing else',()=>folder(async dir=>{
  const {data,warnings,file}=await build(dir,serializeLog(log)), card=data.scorecard;
  assert.deepEqual(warnings,[]);
  assert.equal(card.v,1);
  assert.deepEqual(Object.keys(card),['v','warmupEnd','from','to','weeks','games','base','stats','mae','pick','target','cov']);
  assert.ok(card.weeks>=2 && card.from>='2026-11-16' && card.to<=history.through && card.games>0);
  assert.deepEqual(card.cov,[total,total]);
  assert.ok(JSON.stringify(card).length<=3072);
  const {data:plain}=await build(join(dir,'none'));
  assert.deepEqual({...data,scorecard:null},plain);
  const html=assemble({playerLog:file});
  assert.equal(html,assemble({playerLog:file}));
  assert.deepEqual(payload(html).scorecard,card);
  assert.match(draw(payload(html)),shown);
  assert.doesNotMatch(draw(plain),shown);
}));

test('a log with 98% of history’s games, each exact, still adds the card and says how many are logged',()=>folder(async dir=>{
  const thin=thinned(total-needed);
  validatePlayerLog(thin,history,{coverage:true});
  const {data,warnings,file}=await build(dir,serializeLog(thin)), card=data.scorecard;
  assert.deepEqual(warnings,[]);
  assert.deepEqual(card.cov,[needed,total]);
  assert.ok(card.games>0 && card.games<=needed);
  assert.ok(JSON.stringify(card).length<=3072);
  const page=draw(payload(assemble({playerLog:file})));
  assert.match(page,shown);
  // cov runs to history's cutoff, which can fall after the card's last test Sunday, so the page dates the count by it.
  const n=x=>x.toLocaleString('en-US'), through=new Date(history.through+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  assert.ok(page.includes(` Verified player lines cover ${n(needed)} of ${n(total)} games played through ${through}.</p>`));
}));

test('a missing, damaged, thin or stale log hides the card with one warning and never stops the build',()=>folder(async dir=>{
  const {data:plain}=await build(join(dir,'none'));
  const first=history.games[0].id, last=history.games.at(-1).id, edit=change=>{
    const copy=structuredClone(log);
    change(copy);
    return JSON.stringify(copy);
  };
  for(const [text,reason] of [
    [undefined,/ENOENT/],
    ['{"season":2027,',/JSON/],
    ['null',/Player log must have exactly season, through, source, players and games/],
    // One game under the 98% floor. The warning escapes the percent sign.
    [JSON.stringify(thinned(total-needed+1)),
      new RegExp('Player log covers '+(needed-1)+' of '+total+' games, fewer than the '+needed+' \\(98%25\\) the report card needs')],
    [edit(l=>{l.games={};l.players={}}),new RegExp('Player log covers 0 of '+total+' games')],
    [edit(l=>{l.through='2026-11-01'}),new RegExp('Player log ends 2026-11-01 but history ends '+history.through)],
    [edit(l=>{delete l.games[last];l.through='2026-11-01'}),new RegExp('Player log ends 2026-11-01 but history ends '+history.through)],
    [edit(l=>{l.games['1']=l.games[first]}),/Player log game 1 is not in the history/],
    [edit(l=>{l.games[first].a[0][2]+=1}),new RegExp('Player log game '+first+': \\w+ player totals disagree on pts')],
    [edit(l=>{l.players[l.games[first].h[0][0]][1]=''}),new RegExp('Player log game '+first+': player \\d+ played without a G, F or C position')]
  ]){
    const {data,warnings}=await build(dir,text);
    assert.equal(data.scorecard,null);
    assert.deepEqual(data,plain);
    assert.equal(warnings.length,1);
    assert.match(warnings[0],/^::warning::Ratings report card hidden \(.+\)\.$/);
    assert.match(warnings[0],reason);
    assert.doesNotMatch(warnings[0],/[\r\n]/);
  }
}));

test('fixture builds never read the player log',()=>{
  const warnings=[];
  const data=assembleData({fixture:true,playerLog:join(tmpdir(),'no-such-scoutboard-log.json'),warn:m=>warnings.push(m)});
  assert.equal(data.scorecard,null);
  assert.deepEqual(warnings,[]);
});

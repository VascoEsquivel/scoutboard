import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parsePositions, positionSource, refreshPositions, validatePositions} from './refresh-positions.mjs';
import {assembleData} from './build.mjs';

const saved=JSON.parse(await readFile(new URL('positions-current.json',import.meta.url),'utf8'));
const {teams}=JSON.parse(await readFile(new URL('snapshot.json',import.meta.url),'utf8'));
const keys=Object.keys(teams);
const roles={PG:'Point guards',SG:'Shooting guards',SF:'Small forwards',PF:'Power forwards',C:'Centers'};
const columns=['Team','3-Pointers Made','Assists','Blocks','Points','Rebounds','Steals','Turnovers'];
const fields=['pm','ast','blk','pts','reb','stl','tov'];
const date='2026-12-24';
function page(asOf=date){
  const headers=columns.map(c=>'<th scope="col">'+c+'</th>').join('');
  const tables=Object.entries(roles).map(([p,title])=>{
    const rows=keys.map(code=>{
      const cells=fields.map(k=>'<td>21 <small>('+saved.data[code][p][k].toFixed(1)+')</small></td>').join('');
      return '<tr><th scope="row">'+teams[code][0]+'</th>'+cells+'</tr>';
    }).join('\n');
    return '<h2 id="'+p.toLowerCase()+'">'+title+'</h2><table><thead><tr>'+headers+'</tr></thead><tbody>'+rows+'</tbody></table>';
  });
  return '<p>Season 2026-2027 &middot; Last updated '+asOf+'</p>'+tables.join('\n');
}
test('all 150 positions use actual per-game allowances with no source rank substitution',()=>{
  const parsed=parsePositions(page(),teams,date);
  assert.equal(parsed.source,positionSource);
  assert.equal(parsed.asOf,date);
  assert.deepEqual(parsed.data,saved.data);
});
test('fail closed on changed columns, missing or repeated rows, malformed values and invalid dates',()=>{
  const html=page();
  for(const [before,after] of [
    ['2026-2027','2025-2026'],[date,'2026-12-25'],[date,'2026-11-31'],['>Points<','>PTS<'],
    ['Point guards','Forwards'],['Atlanta Hawks','Boston Celtics'],['Atlanta Hawks','Seattle'],
    ['<tr><th scope="row">','<tr><th>'],['<td>21 ','<td>31 '],['<small>','<small>-']
  ])assert.throws(()=>parsePositions(html.replace(before,after),teams,date));
  const bad=structuredClone(saved);
  delete bad.data.ATL.C.blk;
  assert.throws(()=>validatePositions(bad,teams,'2027-04-11'));
});
test('provider failures and an older source leave the last good position file untouched',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'scoutboard-positions-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const output=join(dir,'positions.json');
  const run=(html,status=200)=>refreshPositions({
    output,now:()=>new Date(date+'T17:00:00Z'),
    fetchImpl:async url=>{assert.equal(url,positionSource);return {status,text:async()=>html}}
  });
  await run(page());
  const before=await readFile(output,'utf8');
  await assert.rejects(run(page('2026-12-23')),/older/);
  await assert.rejects(run('maintenance'));
  await assert.rejects(run('',503),/503/);
  assert.equal(await readFile(output,'utf8'),before);
  assert.deepEqual(await readdir(dir),['positions.json']);
});
test('current position totals power both views while the original ranking fixture stays reproducible',()=>{
  const live=assembleData(), fixture=assembleData({fixture:true});
  assert.equal(fixture.positionDate,'2026-12-17');
  assert.equal(live.positionDate,saved.asOf);
  assert.deepEqual(live.dv,saved.data);
  for(const code of keys){
    assert.equal(live.pos[code].pg,live.dv[code].PG.ast);
    for(const role in roles)assert.equal(live.pos[code]['reb'+role.toLowerCase()],live.dv[code][role].reb);
  }
});

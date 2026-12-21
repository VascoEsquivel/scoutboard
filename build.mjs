import {readFileSync as read, writeFileSync as write} from "node:fs";
import assert from "node:assert/strict";
const data=JSON.parse(read('snapshot.json','utf8'));
const positions=JSON.parse(read('position.json','utf8'));
const offense=JSON.parse(read('offense.json','utf8'));
const recent=JSON.parse(read('offense_splits.json','utf8'));
assert.equal(positions.asOf,data.positionDate);
assert.equal(offense.asOf,data.boxDate);
assert.equal(recent.asOf,data.boxDate);
Object.assign(data,{dv:positions.data,off:offense.data,off10:recent.last10,off5:recent.last5,
  offDate:offense.asOf, sources:{positions:positions.source,attack:offense.sources}});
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
const final=tpl.replace('/*STYLE*/',()=>assets(['style.css','position.css','fantasy.css','dashboard.css','scoring.css','decision.css','polish.css']))
.replace('/*PAYLOAD*/',()=>embed(data)).replace('/*LOGOS*/',()=>embed(logos))
.replace('/*ENGINE*/',()=>read('engine.js','utf8'))
.replace('/*MODULES*/',()=>`const VERSION='${version}';\n`+assets(['roster-import.js','fantasy-engine.js','scoring.js','decision.js','fantasy.js','dashboard.js']))
.replace('/*APP*/',()=>read('app.js','utf8'));
write('index.html',final);
console.log('Scoutboard v'+version+' · '+ids.length+' teams, '+Object.values(games).flat().length+' games, '+final.length+' characters');

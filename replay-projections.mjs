// Rebuild each player's history before every date. Fit the opponent model
// once per week using only games before Monday. No saved league or network.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {playerProfiles} from './player-profiles.mjs';
import {groupRows,starterRows,validatePlayerLog,fpWeights} from './player-log.mjs';
import {walkForward} from './model.mjs';
import {matchupModel,rateMatchups} from './ratings.mjs';

const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const {createPlayerForecasts,createMatchupModel}=runInNewContext(
  read('projections.js')+'\n'+read('model-runtime.js')+'\n;({createPlayerForecasts,createMatchupModel})');
const shift=(d,n)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10);
const sum=a=>a.reduce((x,y)=>x+y,0);
const mean=a=>sum(a)/a.length;
const latest=(history,date)=>({through:shift(date,-1),games:history.games.filter(g=>g.date<date)});
export function replay({from='2026-12-08',through='2026-12-23',weights=fpWeights,extra={}}={}){
  const history=JSON.parse(read('history.json')),log=validatePlayerLog(JSON.parse(read('player-log.json')),history,{coverage:true});
  const {teams}=JSON.parse(read('snapshot.json'));
  const table=[],omitted=['tf','ff'].filter(k=>extra[k]);
  extra=Object.fromEntries(Object.entries(extra).filter(([k])=>!omitted.includes(k)));
  const config={weights,leagueRules:{extra,season:String(log.season-1)}};
  let monday=null,model=null;
  for(const date of [...new Set(history.games.map(g=>g.date))].sort()){
    if(date<from||date>through)continue;
    const week=shift(date,-((new Date(date).getUTCDay()+6)%7));
    if(week!==monday){
      monday=week;
      const prior=latest(history,week),rows=groupRows(prior,log);
      const results=walkForward(rows,{through:prior.through});
      model=new Set(results.rows.map(r=>r.week)).size>=2?
        createMatchupModel({teams,model:matchupModel(rateMatchups(rows,starterRows(prior,log),results))}):null;
    }
    const pre=latest(history,date),playerForm=playerProfiles(pre,log);
    const forecast=createPlayerForecasts({playerForm,boxDate:pre.through},model);
    for(const game of history.games.filter(g=>g.date===date&&log.games[g.id])){
      const one=playerProfiles({games:[game],through:date},log);
      for(const p of one.players){
        const g={date,opp:game.home===p.team?game.away:game.home};
        const x=forecast(p,g,config);
        if(!Number.isFinite(x.value)||x.partial||x.parts.some(t=>!Object.hasOwn(p.totals,t.key)))continue;
        const actual=sum(x.parts.map(t=>t.weight*p.totals[t.key]));
        const avg=x.base*x.season/x.minutes+x.bonuses;
        table.push({date,group:p.group,actual,avg,estimate:x.value,groupAdjusted:x.adjustment!==0});
      }
    }
  }
  const report=rows=>Object.fromEntries(['avg','estimate'].map(key=>{
    const error=rows.map(r=>r[key]-r.actual);
    return [key,{n:error.length,mae:mean(error.map(Math.abs)),bias:mean(error),rmse:Math.sqrt(mean(error.map(v=>v*v)))}];
  }));
  if(!table.length)throw Error('No eligible held-out appearances');
  return {from:table[0].date,through:table.at(-1).date,omitted,adjusted:table.filter(r=>r.groupAdjusted).length,all:report(table),
    ...Object.fromEntries(['G','F','C'].map(t=>[t,report(table.filter(r=>r.group===t))]))};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  console.log(JSON.stringify(replay(process.argv[2]?JSON.parse(process.argv[2]):{}),null,2));
}

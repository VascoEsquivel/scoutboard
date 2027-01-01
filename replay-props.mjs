import {readFileSync,writeFileSync} from 'node:fs';
import {playerProfiles} from './player-profiles.mjs';
import {groupRows,starterRows,validatePlayerLog} from './player-log.mjs';
import {walkForward} from './model.mjs';
import {matchupModel,rateMatchups} from './ratings.mjs';
import {scout,context,labels} from './props.mjs';

const read=f=>JSON.parse(readFileSync(new URL(f,import.meta.url)));
const history=read('history.json'),log=validatePlayerLog(read('player-log.json'),history,{coverage:true});
const {teams}=read('snapshot.json'),board=scout(log);
const results=[],counts={};
let games=0,missed=0;
for(const date of new Set(history.games.map(g=>g.date))){
  const today=history.games.filter(g=>g.date===date);
  if(date>='2026-12-08'){
    const prior={through:new Date(Date.parse(date)-86400000).toISOString().slice(0,10),games:history.games.filter(g=>g.date<date)};
    const rows=groupRows(prior,log);
    const model=matchupModel(rateMatchups(rows,starterRows(prior,log),walkForward(rows,{through:prior.through})));
    const ctx=context({teams,model,playerForm:playerProfiles(prior,log),boxDate:prior.through});
    for(const game of today){
      games++;
      if(!ctx)continue;
      const p=board.pick(game.away,game.home,date,ctx.forecast,ctx.model);
      if(!p)continue;
      const row=log.games[game.id]?.[game.away===p.team?'a':'h'].find(r=>r[0]===p.id);
      if(!row){missed++;continue}
      const stat=labels[p.i],actual=row[[2,3,4,5,7,8][p.i]];
      counts[stat]=(counts[stat]||0)+1;

      const previous=prior.games.filter(g=>[g.home,g.away].includes(p.team)&&log.games[g.id]).at(-1);
      const rows=log.games[previous.id].dnp.filter(r=>r[1]===Number(previous.home===p.team)&&r[2]===1).map(r=>[r[0],0]);
      const scenario=impact(prior,log,p,game.away===p.team?game.home:game.away,{rows});
      results.push({stat,actual,...p,scenario:shadow(p,scenario)});
    }
  }
  today.forEach(board.learn);
}
console.log('Dec 8 2026 through',history.through,{games,scored:results.length,missed,counts});
const rows=[];
for(const stat of Object.keys(counts)){
  const sample=results.filter(p=>p.stat===stat);
  const mae=k=>sample.reduce((s,p)=>s+Math.abs(p.actual-p[k]),0)/sample.length;
  console.log(stat,'prior DNP proxy MAE',mae('scenario').toFixed(4),'changed',sample.filter(p=>p.scenario!==p.projection).length);
  rows.push([stat,sample.length,+mae('base').toFixed(3),+mae('projection').toFixed(3)]);
  console.log(stat,'MAE, last ten vs forecast:',mae('base').toFixed(3),mae('projection').toFixed(3));
}
if(process.argv.includes('--save'))writeFileSync('prop-replay.json',JSON.stringify({through:history.through,games,missed,rows})+'\n');
console.log('Exploratory. Latest position mapping, no archived injury screens. Non-appearances excluded.');
import {impact,shadow} from './injury.mjs';

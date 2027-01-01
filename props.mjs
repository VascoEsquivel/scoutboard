import {parseStatusLog} from './refresh-status.mjs';
import {impact} from './injury.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const runtime=['model-runtime.js','projections.js'].map(f=>readFileSync(new URL(f,import.meta.url),'utf8')).join('\n');
const {createPlayerForecasts,createMatchupModel}=runInNewContext(runtime+'\n;({createPlayerForecasts,createMatchupModel})');
const keys=['pts','reb','ast','pm','stl','blk'];
const columns=[2,3,4,5,7,8], floors=[10,3,2,1,.8,.7];
export const labels=['PTS','REB','AST','3PM','STL','BLK'];
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const rounded=x=>Math.round(x*100)/100;
const starters=r=>r[12]===1;
const gap=(a,b)=>(Date.parse(a)-Date.parse(b))/86400000;

// Only last-ten appearances. Opponent comparisons are frozen before each game.
export function scout(log){
  const teams=new Map(), defenses=new Map(), latest=new Map();
  function learn(game){
    const box=log.games[game.id];
    if(!box){
      // Missing boxes break a consecutive-start streak.
      for(const team of [game.away,game.home]){
        const past=teams.get(team)||[];
        teams.set(team,[...past,{date:game.date,lines:[]}].slice(-15));
      }
      return;
    }
    for(const [t,d,lines] of [[game.away,game.home,box.a],[game.home,game.away,box.h]]){
      const past=teams.get(t)||[], games=defenses.get(d)||[];
      const totals={}, comparisons={};
      for(const row of lines){
        const id=row[0], group=log.players[id][1];
        const sum=totals[group]??=columns.map(()=>0);
        columns.forEach((k,i)=>sum[i]+=row[k]);
        const prior=history(past,id);
        if(prior.length>=6 && starters(row) && row[1]>=20 && prior.filter(starters).length>=4){
          const bucket=comparisons[group]??=[];
          bucket.push(columns.map(k=>[row[k],avg(prior.map(r=>r[k]))]));
        }
        latest.set(id,t);
      }
      games.push({totals,comparisons});
      defenses.set(d,games);
      past.push({date:game.date,lines});
      teams.set(t,past.slice(-15));
    }
  }
  function history(past,id){
    return past.flatMap(x=>x.lines.filter(r=>r[0]===id)).slice(-10);
  }
  function pick(a,b,date,forecast,model,blocked=new Set()){
    if(defenses.size!==30)return;
    let best;
    for(const [team,def] of [[a,b],[b,a]]){
      const past=teams.get(team)||[], games=defenses.get(def);
      if(past.length<10||games.length<10||gap(date,past.at(-1).date)>8)continue;
      for(const row of past.at(-1).lines){
        const id=row[0], [name,g]=log.players[id];
        if(latest.get(id)!==team||blocked.has(id))continue;
        const prior=history(past,id), five=prior.slice(-5);
        if(prior.length<8||!past.slice(-3).every(x=>x.lines.some(r=>r[0]===id&&starters(r)&&r[1]>=20)))continue;
        const minutes=avg(five.map(r=>r[1])), normal=avg(prior.map(r=>r[1]));
        if(minutes<25||Math.abs(minutes-normal)>4)continue;
        const samples=games.slice(-8).flatMap(x=>x.comparisons[g]||[]);
        if(samples.length<8)continue;
        columns.forEach((k,i)=>{
          const values=prior.map(r=>r[k]), base=avg(values);
          if(base<floors[i])return;
          const rate=ds=>avg(ds.map(x=>x.totals[g]?.[i]??0));
          const allowed=rate(games), league=avg([...defenses.values()].map(rate));
          const actual=avg(samples.map(x=>x[i][0])), expected=avg(samples.map(x=>x[i][1]));
          const lift=allowed/league-1, recent=actual/expected-1;
          if(!(league>0&&expected>0&&lift>=.04&&recent>=.05))return;
          const rating=model.rate(def,g,keys[i]);
          if(!rating?.sized||rating.lift<=0)return;
          // Reuse the gated stat effect once. Recent comparisons only rank candidates.
          const x=forecast({name,team},{date,opp:def},{weights:{[keys[i]]:1}});
          if(x.partial||x.small||x.stale||!Number.isFinite(x.value)||x.minutes<24)return;
          const projection=x.value;
          const sd=Math.sqrt(avg(values.map(v=>(v-base)**2)));
          const score=Math.min(lift,recent,.20)*base/Math.max(sd,1);
          if(rounded(projection)<=rounded(base)||score<.07||best&&score<=best.score)return;
          best={values,score,id,team,g,name,i,base,projection,minutes:x.minutes,sd,allowed,league,actual,expected,n:samples.length,count:prior.length,games:games.length};
        });
      }
    }
    return best;
  }
  return {learn,pick};
}

export function context(data){
  const model=createMatchupModel(data);
  if(!model||!data.model.on.targets.stats)return;
  // A one-stat prop uses the single-stat gate, independently of fantasy scoring.
  const forecast=createPlayerForecasts(data,{rate:(team,g,w)=>model.rate(team,g,Object.keys(w)[0])});
  return {model,forecast};
}

export function watches(data,log,status=''){
  const ctx=context(data);
  if(!ctx)return;
  const board=scout(log);
  for(const game of data.history.games)board.learn(game);
  const last=parseStatusLog(status).at(-1);
  // A clean checkout can recreate this edition without publishing the status log.
  const fallback=JSON.parse(readFileSync(new URL('./prop-exclusions.json',import.meta.url),'utf8'));
  const useFallback=data.date===fallback.date && (!last||last.ts<fallback.ts);
  const blocked=new Set(useFallback?fallback.ids:last?.rows.map(r=>r[0]));
  const ts=useFallback?fallback.ts:last?.ts;
  const age=Date.parse(data.calendarFetchedAt)-Date.parse(ts);
  const fresh=!useFallback&&age>=-3600000&&age<=6*3600000;
  const picks={};
  for(const [date,games] of Object.entries(data.games)){
    if(date<data.date||gap(date,data.history.through)>3)continue;
    picks[date]=games.map(([a,b])=>{
      const p=board.pick(a,b,date,ctx.forecast,ctx.model,blocked);
      if(!p)return null;
      return [p.name,p.team,p.g,labels[p.i],...[p.projection,p.base,p.minutes,p.sd,p.allowed,p.league,p.actual,p.expected].map(rounded),p.n,p.count,p.games,p.id,p.values,impact(data.history,log,p,p.team===a?b:a,fresh?last:null)];
    });
  }
  return {picks,status:ts,fresh};
}

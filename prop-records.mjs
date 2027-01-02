import {readFileSync} from 'node:fs';
// The release seed is read-only. Cached first picks take precedence for duplicate games.
export function withSeed(cached={}){
  const seed=JSON.parse(readFileSync(new URL('./prop-seed-2027.json',import.meta.url),'utf8'));
  const jan=JSON.parse(readFileSync(new URL('./prop-jan01.json',import.meta.url),'utf8'));
  return {...seed,...jan,...cached};
}
import {easternTime} from './refresh-schedule.mjs';
export const keyOf=(date,a,b)=>[date,a,b].join('/');
export function capture(data,previous,now){
  const {date,time}=easternTime(now),result={...previous};
  const age=+now-Date.parse(data.calendarFetchedAt);
  if(date!==data.date||!(age>=0&&age<3600000)||data.boxDate>=date)return result;
  data.games[date].forEach(([a,b,tip],i)=>{
    const key=keyOf(date,a,b),pick=data.props?.picks[date]?.[i];
    if(!pick||result[key]||time>=tip)return;
    const [name,team,,stat,x,base,,,,,,,,,,id,values]=pick;
    const line=Math.floor(x);
    result[key]={version:"4.6",date,a,b,tip,at:now.toISOString(),cut:data.boxDate,name,team,id,stat,x,base,line,
      expected:values.filter(v=>v>line).length/values.length};
  });
  return result;
}
const cols={PTS:2,REB:3,AST:4,'3PM':5,STL:7,BLK:8};
export function grade(saved,history,log){
  return Object.values(saved).map(p=>{
    const stamp=easternTime(new Date(p.at));
    if(stamp.date!==p.date||stamp.time>=p.tip||p.cut>=p.date)throw Error('Invalid pre-tip record');
    const game=history.games.find(g=>g.date===p.date&&g.away===p.a&&g.home===p.b);
    const box=log.games[game?.id],away=p.team===p.a;
    const value=box?.[away?'a':'h'].find(r=>r[0]===p.id)?.[cols[p.stat]];
    const dnp=box?.dnp.some(([id,side])=>id===p.id&&side===(away?0:1));
    const result=dnp?'Void':value==null?'Ungraded':value>p.line?'Win':value<p.line?'Loss':'Push';
    return {...p,result,value};
  });
}

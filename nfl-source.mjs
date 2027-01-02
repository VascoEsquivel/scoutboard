import assert from 'node:assert/strict';
import {parseBox} from './nfl-box.mjs';
export const base='https://site.api.espn.com/apis/site/v2/sports/football/nfl/';
export async function load(path){
 const r=await fetch(path.startsWith('https:')?path:base+path,{signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('NFL source HTTP '+r.status);
 return path.endsWith('.csv')?r.text():r.json();
}
export function weekGames(raw,week,phase,teams){
 const type=phase==='REG'?2:3;
 assert(raw.season.year===2026&&raw.season.type===type&&raw.week?.number===week);
 const games=[],seen=new Set();
 for(const e of raw.events){
   const c=e.competitions[0],s=e.status.type;
   assert(e.season.year===2026&&e.season.type===type&&e.week.number===week&&/^\d+$/.test(e.id)&&
     e.id===c.id&&e.competitions.length===1&&c.date===e.date&&Number.isFinite(Date.parse(e.date))&&
     s.name===c.status.type.name&&s.completed===c.status.type.completed&&c.competitors.length===2);
   const sides=['away','home'].map(side=>c.competitors.find(t=>t.homeAway===side));
   if(phase==='POST'&&sides.some(t=>!t?.team?.abbreviation||t.team.abbreviation==='TBD'))continue;
   const [away,home]=sides.map(t=>{
     const id=t.team.abbreviation;
     assert(/^[A-Z]{2,3}$/.test(id)&&id!=='TBD'&&!seen.has(id)&&!/[<>]/.test(t.team.displayName));
     seen.add(id);teams[id]=t.team.displayName;
     return id;
   });
   let status='unavailable';
   if(s.name==='STATUS_FINAL'&&s.completed===true)status='checking';
   if(s.completed===false&&s.name==='STATUS_SCHEDULED')status='scheduled';
   if(s.completed===false&&['STATUS_IN_PROGRESS','STATUS_HALFTIME','STATUS_END_PERIOD'].includes(s.name))status='live';
   const g={id:e.id,week,phase,kick:e.date,away,home,status,timeTBD:c.timeValid!==true};
   if(status==='checking'){
     assert(sides.every(t=>/^\d+$/.test(t.score)));
     g.scores=sides.map(t=>+t.score);
   }
   games.push(g);
 }
 return games;
}
export async function schedule(get=load){
 const teams={},games=[];
 for(const phase of ['REG','POST'])for(let week=1;week<=(phase==='REG'?18:4);week++){
   const raw=await get('scoreboard?dates=2026&seasontype='+(phase==='REG'?2:3)+'&week='+week);
   games.push(...weekGames(raw,week,phase,teams));
 }
 assert(Object.keys(teams).length===32&&games.filter(g=>g.phase==='REG').length===272&&new Set(games.map(g=>g.id)).size===games.length);
 return {teams,games:games.sort((a,b)=>Date.parse(a.kick)-Date.parse(b.kick))};
}
export async function injuries(get=load){
 const raw=await get('injuries'),listed={};
 assert(raw.status==='success'&&raw.season?.year===2026&&Number.isFinite(Date.parse(raw.timestamp)));
 assert(raw.injuries.length===32&&new Set(raw.injuries.map(t=>t.id)).size===32);
 const players=new Set();
 for(const team of raw.injuries)for(const row of team.injuries){
   const id=row.athlete.links.map(l=>l.href.match(/\/nfl\/player\/_\/id\/(\d+)/)?.[1]).find(Boolean);
   assert(id&&!players.has(id));
   players.add(id);
   listed[id]=['Active','Out','Doubtful','Questionable','Injured Reserve','Suspension','Probable'].includes(row.status)?row.status:'Listed';
 }
 assert(Object.keys(listed).length>0);
 return {at:raw.timestamp,listed};
}
// Stream CSV rows without retaining player biographies, prices or upstream prose.
function csv(text,fn){
 let keys,row=[],field='',quoted=false;
 for(let i=0;i<=text.length;i++){
   const c=text[i]??'\n';
   if(c==='"'){
     if(quoted&&text[i+1]==='"'){field+='"';i++}else quoted=!quoted;
   }else if(!quoted&&(c===','||c==='\n')){
     row.push(field);field='';
     if(c==='\n'){
       if(!keys)keys=row;
       else if(row.length>1){assert.equal(row.length,keys.length);fn(k=>row[keys.indexOf(k)])}
       row=[];
     }
   }else if(c!=='\r')field+=c;
 }
 assert(!quoted);
}
const code=t=>({LA:'LAR',WAS:'WSH'})[t]||t;
export async function crosswalk(games,get=load){
 const src='https://github.com/nflverse/nflverse-data/releases/download/';
 const ids=new Map(),positions={},gamesById=new Map(),weekly=new Map();
 csv(await get(src+'players/players.csv'),r=>{
   if(r('gsis_id')&&/^\d+$/.test(r('espn_id'))){
     ids.set(r('gsis_id'),r('espn_id'));
     positions[r('espn_id')]=r('position');
   }
 });
 csv(await get(src+'schedules/games.csv'),r=>{
   if(r('season')!=='2026')return;
   const g=games.find(g=>g.id===r('espn'));
   if(g&&g.away===code(r('away_team'))&&g.home===code(r('home_team'))&&
      (g.phase==='POST'||g.week===+r('week')))gamesById.set(r('game_id'),g);
 });
 assert(gamesById.size>=272,'Schedule crosswalk incomplete');
 csv(await get(src+'stats_player/stats_player_week_2026.csv'),r=>{
   const g=gamesById.get(r('game_id')),id=ids.get(r('player_id')),team=code(r('team'));
   if(!g||!id||![g.away,g.home].includes(team)||r('season')!=='2026')return;
   const row={pos:r('position')};
   for(const [i,k] of ['attempts','completions','passing_yards','passing_tds','carries','rushing_yards','targets','receptions','receiving_yards'].entries())
     row[['att','cmp','pass','passTD','car','rush','tgt','rec','yds'][i]]=r(k)===''?null:Number(r(k));
   weekly.set([g.id,team,id].join('/'),row);
 });
 return {positions,weekly};
}
export function certify(g,raw,refs){
 const box=parseBox(g,raw,refs.positions);
 assert.deepEqual([box.a.pts,box.h.pts],g.scores);
 for(const [team,side] of [[g.away,box.a],[g.home,box.h]])for(const p of side.players){
   const w=refs.weekly?.get([g.id,team,p.id].join('/'));
   if(!w)continue;
   if(['QB','RB','WR','TE'].includes(w.pos))p.pos=w.pos;
   // Missing category is zero only for a confirmed participant with
   // matching weekly totals and explicit zeroes in the other category.
   const keys=Object.keys(w).filter(k=>k!=='pos');
   if(keys.every(k=>p[k]==null?w[k]===0:w[k]===p[k]))for(const k of keys)p[k]??=0;
 }
 return {...g,...box,status:'final'};
}

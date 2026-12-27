// Only season summaries are shipped. The individual game log stays in the build.
// Called after validatePlayerLog. Keeping the cutoff explicit also permits replay.
import {extendedLength,verifyLines} from './final-box.mjs';

// Public ESPN profiles absent from the Dec 24 game log. Source on Dec 27
// https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries
// Keep name/team/athlete ID only. Newer game records supersede these IDs.
const supplemental=[
  ['ATL','Mouhamed Gueye',4712863],['ATL','Henri Veesaar',5105571],
  ['CLE',"Nae'Qwan Tomlin",5106268],['DAL','Dereck Lively II',4683688],
  ['GSW','Moses Moody',4432171],['GSW','Jimmy Butler III',6430],['GSW','Kristaps Porzingis',3102531],
  ['LAC','Bradley Beal',6580],['LAC','Jordan Miller',4396818],['MEM','Richie Saunders',5105462],
  ['MIN','Donte DiVincenzo',3934673],['OKC','Thomas Sorber',5061603],
  ['ORL','Noah Penda',5214637],['ORL','Jonathan Isaac',4065654],['ORL','Izaiyah Nelson',5107251],
  ['PHI','Ariel Hukporti',4871141],['PHX','Mark Williams',4701232],['POR','Shaedon Sharpe',4914336],
  ['SAC','Ben Simmons',3907387],['SAS','Jayden Quaintance',5101845],
  ['WAS','Tristan Vukcevic',4997537],['WAS','Jamir Watkins',4606840]
];
export function portraitDirectory(history,log){
  const directory=new Map(supplemental.map(row=>[row[2],row]));
  for(const g of [...history.games].sort((a,b)=>a.date.localeCompare(b.date))){
    const box=log.games[g.id];
    if(!box||g.date>history.through)continue;
    const record=(id,team)=>directory.set(id,[team,log.players[id][0],id]);
    for(const [id] of box.a)record(id,g.away);
    for(const [id] of box.h)record(id,g.home);
    for(const [id,side] of box.dnp)record(id,side?g.home:g.away);
  }
  return [...directory.values()];
}

// An older Actions cache can contain base-only boxes. Use a release split
// only if every field still agrees for every player on the same side.
function withSplits(rows,seed,team){
  if(rows[0]?.length===extendedLength||!Array.isArray(seed)||rows.length!==seed.length)return rows;
  try{
    const byId=new Map(seed.map(r=>[r[0],r]));
    const enriched=rows.map(r=>byId.get(r[0]));
    if(rows.every((r,i)=>enriched[i]?.length===extendedLength&&r.every((n,k)=>enriched[i][k]===n)))
      return verifyLines(enriched,team,'Release splits');
  }catch{ /* ignore a damaged supplement */ }
  return rows;
}
export function playerProfiles(history,log,fouls=null,seed=null){
  const records=new Map(), splitKeys=['oreb','dreb','fgm','fgmi','ftm','ftmi','pf'];
  for(const game of [...history.games].sort((a,b)=>a.date.localeCompare(b.date))){
    const box=log.games[game.id];
    if(!box||game.date>history.through)continue;
    for(const side of ['a','h']){
      const team=side==='a'?game.away:game.home;
      const rows=withSplits(box[side],seed?.games?.[game.id]?.[side],game[side]);
      for(const [id,min,pts,reb,ast,pm,pa,stl,blk,tov,fga,fta,,oreb,fgm,pf] of rows){
        if(!min)continue;
        const [name,group]=log.players[id];
        const p=records.get(id)??{name,group,team,n:0,min:0,recent:[],splitMin:0,splits:0,totals:{}};
        p.n++;p.min+=min;p.team=team;p.last=game.date;p.recent.push(min);
        if(p.recent.length>3)p.recent.shift();
        const double=[pts,reb,ast,stl,blk].filter(v=>v>=10).length;
        const counts={pts,reb,ast,pm,stl,blk,tov,tpa:pa,tpmi:pa-pm,fga,fta,
          dd:+(double>=2),td:+(double>=3),bonus_pt_40p:+(pts>=40),bonus_pt_50p:+(pts>=50),
          bonus_ast_15p:+(ast>=15),bonus_reb_20p:+(reb>=20)};
        if(oreb!=null){
          const ftm=pts-2*fgm-pm;
          Object.assign(counts,{oreb,dreb:reb-oreb,fgm,fgmi:fga-fgm,ftm,ftmi:fta-ftm,pf});
          p.splitMin+=min;p.splits++;
        }
        for(const [key,value] of Object.entries(counts))p.totals[key]=(p.totals[key]??0)+value;
        records.set(id,p);
      }
    }
  }
  // These are distinct data sources. Never fold full-season foul counts into a
  // replay of an earlier date or silently assume an unseen player had none.
  const rates=fouls&&fouls.season===log.season&&fouls.through<=history.through?fouls:null;
  for(const [id,p] of records){
    const sample=rates?.players?.[id];
    if(Array.isArray(sample)&&sample.length===3&&sample.every(n=>Number.isSafeInteger(n)&&n>=0)
      &&sample[0]>0&&sample[0]<=p.n){
      [p.foulGames,p.totals.ff,p.totals.tf]=sample;
    }
  }
  return {season:log.season,through:history.through,splitKeys,foulDate:rates?.through??null,players:[...records.values()]};
}

// Add game-level splits only after the final box agrees with the scoreboard.
// Verify appearance totals in memory. Persist only the two team box scores.
import assert from 'node:assert/strict';
import {easternTime} from './refresh-schedule.mjs';

export const summarySource='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary';
const canonical = code => ({GS:'GSW', NO:'NOP', NY:'NYK', SA:'SAS', UTAH:'UTA', WSH:'WAS'})[code] || code;
const natural = n => Number.isSafeInteger(n) && n >= 0;
function count(text){
  assert.ok(typeof text==='string' && /^\d{1,3}$/.test(text),'Missing count');
  return Number(text);
}
function attempts(s){
  const parts=s?.split('-');
  assert.equal(parts?.length,2,'Expected makes and attempts');
  const [made,total]=parts.map(count);
  assert.ok(made<=total,'More makes than attempts');
  return [made,total];
}
function verifyAppearances({labels,athletes},team,seen){
  const lines=athletes.filter(row=>row.didNotPlay===false);
  assert.ok(lines.length>=5 && lines.length<=20,'Incomplete team appearances');
  assert.equal(new Set(labels).size,labels.length,'Duplicate stat column');
  const totals={pts:0,reb:0,ast:0,stl:0,blk:0,pm:0};
  for(const {athlete,stats} of lines){
    const id=athlete.id;
    assert.ok(typeof id==='string' && /^\d+$/.test(id) && !seen.has(id),'Invalid or duplicate player');
    seen.add(id);
    const stat=label=>stats[labels.indexOf(label)];
    for(const k of ['pts','reb','ast','stl','blk'])totals[k]+=count(stat(k.toUpperCase()));
    totals.pm+=attempts(stat('3PT'))[0];
  }
  for(const [k,value] of Object.entries(totals))assert.equal(value,team[k],'Player totals disagree on '+k);
}
export const extraStats=['or','dr','stl','blk','tov','fga','fta'];
export function validateFinal(game){
  for(const team of [game.a,game.h]){
    assert.ok(extraStats.every(k=>natural(team[k])) &&
      team.or+team.dr===team.reb && team.fga>=team.pa && team.fga>=team.ast,
      'Invalid or incomplete team box for '+game.id);
  }
  return game;
}
export function fromSummary(g,raw){
  const {header,boxscore}=raw;
  const event=header?.competitions?.[0];
  assert.ok(header?.id===g.id && header.season?.type===2 && header.season.year===2027 &&
    event?.status?.type?.completed===true && event.status.type.name==='STATUS_FINAL' &&
    easternTime(new Date(event.date)).date===g.date,'Game ID, season, date or final status mismatch');
  const result={...g}, seen=new Set();
  for(const [field,side] of [['a','away'],['h','home']]){
    function find(list){
      const rows=list.filter(x=>canonical(x.team.abbreviation)===g[side]);
      assert.equal(rows.length,1,'Missing or duplicated '+side+' team');
      return rows[0];
    }
    const competitor=find(event.competitors);
    assert.ok(competitor.homeAway===side && count(competitor.score)===g[field].pts,'Score mismatch');
    const stats=find(boxscore.teams).statistics;
    const get=name=>{
      const matches=stats.filter(x=>x.name===name);
      assert.equal(matches.length,1,'Missing or duplicated '+name);
      return matches[0].displayValue;
    };
    const [fg,fga]=attempts(get('fieldGoalsMade-fieldGoalsAttempted'));
    const [ft,fta]=attempts(get('freeThrowsMade-freeThrowsAttempted'));
    const [pm,pa]=attempts(get('threePointFieldGoalsMade-threePointFieldGoalsAttempted'));
    const line=g[field];
    assert.ok(pm===line.pm && pa===line.pa && pm<=fg && line.ast<=fg && fg*2+pm+ft===line.pts &&
      count(get('assists'))===line.ast && count(get('totalRebounds'))===line.reb, 'Scoreboard mismatch '+g[side]);
    result[field]={...line,or:count(get('offensiveRebounds')),dr:count(get('defensiveRebounds')),
      stl:count(get('steals')),blk:count(get('blocks')),tov:count(get('turnovers')),fga,fta};
    verifyAppearances(find(boxscore.players).statistics[0],result[field],seen);
  }
  return validateFinal(result);
}
export async function loadBox(game){
  const url=summarySource+'?event='+game.id;
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw new Error('ESPN box response '+res.status);
  return res.json();
}
export async function addFinals(games,load=loadBox){
  const enriched=[];
  for(const game of games){
    try{
      const saved=extraStats.some(k=>Object.hasOwn(game.a,k)||Object.hasOwn(game.h,k));
      enriched.push(saved?validateFinal(game):fromSummary(game,await load(game)));
    }catch(e){throw new Error('Unverified final box '+game.id+' on '+game.date+' / '+e.message,{cause:e})}
  }
  return enriched;
}
export function teamRates(games,teams){
  const rows=Object.fromEntries(teams.map(t=>[t,{made:[],allowed:[]}]));
  for(const game of games){
    validateFinal(game);
    for(const [t,own,other] of [[game.away,game.a,game.h],[game.home,game.h,game.a]]){
      rows[t].made.push(own);
      rows[t].allowed.push(other);
    }
  }
  function windows(entries){
    assert.ok(entries.length>=10,'Need ten completed games per team');
    return [entries,entries.slice(-10),entries.slice(-5)].map(ls=>{
      const sum=k=>ls.reduce((n,row)=>n+row[k],0);
      // Match Form's full-precision ranking. Round only for display.
      const line=Object.fromEntries(['pm','pa','or','dr','reb','pts','ast','stl','blk'].map(k=>[k,sum(k)/ls.length]));
      assert.ok(sum('pa')>0,'No attempts in window');
      line.pct=100*sum('pm')/sum('pa');
      return line;
    });
  }
  return Object.fromEntries(teams.map(t=>[t,{gp:rows[t].made.length,attack:windows(rows[t].made),defense:windows(rows[t].allowed)}]));
}

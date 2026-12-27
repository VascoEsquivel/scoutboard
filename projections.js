// The public data contains no Sleeper users, IDs or settings. Resolve by team
// and normalized full name only. Never use a teammate's or group's FP as a fallback.
const playerRuleNames=Object.freeze({
  pts:'Points',reb:'Rebounds',ast:'Assists',pm:'Threes made',stl:'Steals',blk:'Blocks',tov:'Turnovers',
  oreb:'Offensive rebounds',dreb:'Defensive rebounds',dd:'Double-double',td:'Triple-double',
  bonus_pt_40p:'40+ points',bonus_pt_50p:'50+ points',bonus_ast_15p:'15+ assists',bonus_reb_20p:'20+ rebounds',
  tf:'Technical fouls',ff:'Flagrant fouls',pf:'Personal fouls',fga:'Field goal attempts',fgm:'Field goals made',
  fgmi:'Field goals missed',ftm:'Free throws made',fta:'Free throw attempts',ftmi:'Free throws missed',
  tpa:'Threes attempted',tpmi:'Threes missed'
});
function playerRuleLabel(k){return Object.hasOwn(playerRuleNames,k)?playerRuleNames[k]:k}

// Share the name and team checks across forecasts and portraits. A portrait
// match never makes someone eligible for a forecast.
function createPlayerLookup(players){
  const index=new Map();
  const normalize=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/[^a-z0-9]/g,'');
  const lookup=(p,loose=false)=>{
    const name=normalize(p.name);
    return p.team+'/'+(loose?name.replace(/(?:jr|sr|iii|ii|iv)$/,''):name);
  };
  for(const p of players??[]){
    for(const k of new Set([lookup(p),lookup(p,true)]))index.set(k,index.has(k)?null:p);
  }
  return player=>{
    const exact=lookup(player);
    return index.has(exact)?index.get(exact):index.get(lookup(player,true));
  };
}
function createPlayerForecasts(data,model){
  const form=data.playerForm,findPlayer=createPlayerLookup(form?.players);
  const hold=reason=>({reason});
  const validDate=(game,clock)=>!clock||game.date>clock.day||(game.date===clock.day&&game.time>clock.time);
  function forecast(player,game,config){
    const {weights,leagueRules:rules,clock}=config;
    if(config.localOverride)return hold('Select Sleeper league scoring to see player projections.');
    if(!form||form.through!==data.boxDate)return hold('Verified player history is unavailable.');
    if(rules&&String(form.season-1)!==rules.season)return hold('The league and the player log cover different seasons.');
    if(rules?.excluded?.length)return hold('Use Refresh to import all league multipliers.');
    if(game.date<=form.through||!validDate(game,clock))return {past:true,reason:'Tip time has passed. Check the result and lock status in Sleeper.'};
    const p=findPlayer(player);
    if(!p)return hold('No unique match for this name and NBA team.');
    if(/^(out|injured reserve|ir|suspended|inactive|out for season)$/i.test(player.status||''))
      return hold('Listed '+player.status+' in the synced player directory. Check Sleeper before using this player.');
    if(p.n<3||p.min<30)return hold('Needs three appearances and at least 30 minutes played.');
    const season=p.min/p.n,recent=p.recent.reduce((sum,x)=>sum+x,0)/p.recent.length;
    const minutes=Math.min(48,season*.6+recent*.4);
    const parts=[],missing=[];
    for(const [key,weight] of Object.entries({...weights,...rules?.extra})){
      if(weight===0)continue;
      if(!Number.isFinite(weight)||!Object.hasOwn(p.totals,key)){missing.push(key);continue}
      const bonus=key==='dd'||key==='td'||key.startsWith('bonus_');
      const foul=key==='ff'||key==='tf',split=form.splitKeys.includes(key);
      // Estimate threshold events from actual box scores. A triple-double
      // earns both bonuses. Never test the threshold on a fractional mean.
      const divisor=foul?p.foulGames:bonus?p.n:split?p.splitMin:p.min;
      if(!(divisor>0)){missing.push(key);continue}
      const amount=p.totals[key]/divisor*(bonus||foul?1:minutes);
      parts.push({key,amount,weight,fp:amount*weight,bonus,foul,split});
    }
    if(!parts.length)return hold('No supported league rules for this player.');
    const total=rows=>rows.reduce((a,b)=>a+b.fp,0);
    const base=total(parts.filter(x=>!x.bonus&&!x.foul)),bonuses=total(parts.filter(x=>x.bonus));
    const penalties=total(parts.filter(x=>x.foul));
    // Matchup adjustment uses the player's ESPN box-score role, never a
    // Sleeper eligibility toggle. Only tested group effects enter the estimate.
    const rating=model?.rate(game.opp,p.group,weights);
    const pct=rating?.sized&&Number.isFinite(rating.lift)?Math.max(-3,Math.min(3,rating.lift*.35)):0;
    const adjustment=total(parts.filter(x=>Object.hasOwn(weights,x.key)))*pct/100;
    const value=base+bonuses+penalties+adjustment;
    if(!Number.isFinite(value))return hold('Player inputs could not be verified.');
    return {value,minutes,season,recent,base,bonuses,penalties,adjustment,pct,group:p.group,
      n:p.n,last:p.last,splits:p.splits,foulGames:p.foulGames,foulDate:form.foulDate,
      parts,missing,partial:missing.length>0,small:p.n<8||p.min<100,
      stale:(Date.parse(form.through)-Date.parse(p.last))>7*86400000};
  }
  return forecast;
}

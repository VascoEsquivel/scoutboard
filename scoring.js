// Values and scope of each template are documented in README.md.
// Only categories present in all 30 position tables can contribute to FP.
function createLeagueScoring() {
  const keys=['pts','reb','ast','pm','stl','blk','tov'];
  const weights=(...values)=>Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
  const sleeper=weights(.5,1,1,.5,2,2,-1);
  const standard=weights(1,1.2,1.5,0,3,3,-1);
  const coverage='Excludes individual bonuses and fouls.';
  const categories='Choose a category to prioritize. FG% and FT% are unavailable by position.';
  const presets={
    sleeper:{name:'Sleeper points · Lock-In',weights:sleeper,weekly:true,
      summary:'One game per player each week. '+coverage,
      rule:'Start the player before tip. Decide whether to keep a performance after the game, before the player’s next tip. Lock your score in Sleeper.'},
    gamepick:{name:'Sleeper points · Game Pick',weights:sleeper,weekly:true,
      summary:'Pick one game in advance each week. '+coverage,
      rule:'For returning Game Pick leagues, select one game per player before tip in Sleeper. This planner highlights the best matchup within each week shown.'},
    yahoo:{name:'Yahoo points · NBA standard',weights:standard,weekly:false,
      summary:'Every active game counts. Six scoring stats, including the turnover penalty.',
      rule:'The NBA standard weights count points, rebounds, assists, steals, blocks and turnovers. A three gets its usual points without an extra bonus.'},
    highscore:{name:'Yahoo High Score',weights:weights(1,1,2,0,3,3,0),weekly:true,
      summary:'The highest score per starter counts each week. No turnover penalty.',
      rule:'Yahoo uses the best actual score automatically. We highlight a favorable opponent for each week before results are known.'},
    espn:{name:'ESPN points',weights:weights(1,1,2,1,4,4,-2),weekly:false,
      summary:'Every active game counts. Partial FP excludes field-goal and free-throw adjustments.',
      rule:'ESPN also uses made and attempted field goals and free throws. Those position splits are unavailable, so the FP subtotal omits all four.'},
    season:{name:'Season points',weights:standard,weekly:false,
      summary:'Season-long accumulation. The starting weights use NBA standard scoring.',
      rule:'Compare all available games in this window for season points. Set your league weights below if they differ.'},
    custom:{name:'Custom points',weights:{...sleeper},weekly:true,
      summary:'Set the seven supported weights and how many games count.',
      rule:'Use your commissioner’s values. Made threes receive any 3PM bonus in addition to the points scored. Turnovers may only reduce a score.'},
    h2h9:{name:'Head-to-head · 9 categories',risk:true,summary:'Each category is a result. '+categories,
      rule:'Focus on a category you can win this week. A game’s details also show turnover risk. Higher turnover totals work against your team.'},
    h2h8:{name:'Head-to-head · 8 categories',risk:false,summary:'Turnovers excluded. '+categories,
      rule:'Target the counting categories your team needs this week. Each category is scored separately. Turnovers do not affect this format.'},
    most:{name:'Head-to-head · One win',risk:true,summary:'Win the most categories for one weekly result. '+categories,
      rule:'Pick a close category that could swing the weekly matchup. Game details include turnover risk for nine-category leagues.'},
    roto9:{name:'Rotisserie · 9 categories',risk:true,summary:'Season rankings by category. '+categories,
      rule:'Target the category in which you can move up the standings. Check the turnover risk before adding games. League totals and games caps are not synced.'},
    roto8:{name:'Rotisserie · 8 categories',risk:false,summary:'Season rankings without turnovers. '+categories,
      rule:'Use the category controls to choose the standings gap to close. Turnovers are excluded. League totals and games caps are not synced.'}
  };
  const key='scoutboard.format.v1';
  let format='sleeper';
  const valid=w=>keys.every(k=>Number.isFinite(w?.[k])&&Math.abs(w[k])<=100&&
    (k==='tov'?w[k]<=0:w[k]>=0))&&keys.some(k=>w[k]>0);
  const clean=w=>Object.fromEntries(keys.map(k=>[k,w[k]]));
  const generic={...presets.custom};
  const modes={sleeper:'Lock-In',gamepick:'Game Pick',highscore:'High Score',
    yahoo:'Yahoo points',espn:'ESPN points',season:'Season points'};
  const activeMode=()=>format==='custom'?presets.custom.mode||'custom':format;
  // Keep the source rule with custom weights, unless the user explicitly
  // switches between a weekly pick and all games. Never modify a preset.
  function draft(w,weekly,mode=activeMode()){
    if(!valid(w)||typeof weekly!=='boolean')return null;
    const result={...generic,weights:clean(w),weekly};
    if(typeof mode==='string'&&Object.hasOwn(modes,mode)&&weekly===presets[mode].weekly){
      result.mode=mode;
      result.name='Custom · '+modes[mode];
      if(weekly||mode==='espn')result.rule=presets[mode].rule;
      result.summary=mode==='highscore'?'The highest score per starter counts each week.'
        :mode==='yahoo'?'Every active game counts. Custom weights apply.'
        :mode==='season'?'All active games count toward season points.':presets[mode].summary;
    }
    return result;
  }
  try {
    const saved=JSON.parse(localStorage.getItem(key));
    if(typeof saved?.format==='string'&&Object.hasOwn(presets,saved.format))format=saved.format;
    // Older custom presets have no recorded source. Do not infer a mode.
    presets.custom=draft(saved?.weights,saved?.weekly,saved?.mode??'custom')||presets.custom;
  } catch {}
  function choose(id){
    if(typeof id!=='string'||!Object.hasOwn(presets,id))return false;
    format=id;
    const {weights,weekly,mode}=presets.custom;
    try{localStorage.setItem(key,JSON.stringify({format,weights,weekly,mode}));return true}catch{return false}
  }
  function customize(w,weekly){
    const next=draft(w,weekly);
    if(!next)return null;
    presets.custom=next;
    return choose('custom');
  }
  return {presets,keys,choose,draft,customize,get id(){return format},get mode(){return activeMode()},get active(){return presets[format]}};
}

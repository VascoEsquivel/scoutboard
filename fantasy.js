// The roster, scoring and individual projections stay in this browser.
let fantasyPage;
function renderFantasy(){
  fantasyPage??=fantasyManager();
  fantasyPage.render();
  fantasyPage.onVisit();
}
function exportFantasy(){
  if(!fantasyPage)renderFantasy();
  fantasyPage.exportCsv();
}
// Photo requests contain only a public ESPN athlete ID. Keep the crest in the
// layout until a real image loads, including offline and blocked-image states.
function createRosterPortraits(host,players,logo,hue){
  const find=createPlayerLookup((players??[]).map(([team,name,id])=>({team,name,id})));
  const preference='scoutboard.photos.v1',failed=new Set();
  let visible=true;
  try{visible=localStorage.getItem(preference)!=='off'}catch{}
  function toggle(){
    visible=!visible;
    try{localStorage.setItem(preference,visible?'on':'off')}catch{}
  }
  function settled({target}){
    const id=target.dataset?.athlete;
    if(!id)return;
    if(target.naturalWidth>24&&target.naturalHeight>24){
      target.parentElement.classList.add('fy-loaded');
    }else{
      failed.add(id);
      target.remove();
    }
  }
  host.addEventListener('load',settled,true);
  host.addEventListener('error',settled,true);
  function portrait(p,large=false){
    const crest=logo(p.team);
    if(!visible||!p.name)return crest;
    const id=find(p)?.id;
    if(!Number.isSafeInteger(id)||id<=0||failed.has(String(id)))return crest;
    const src='https://a.espncdn.com/i/headshots/nba/players/full/'+id+'.png';
    return `<span class="fy-face" aria-hidden="true" style="--club:${hue(p.team)}">
      <img class="fy-photo" alt="" data-athlete="${id}" referrerpolicy="no-referrer" loading="${large?'eager':'lazy'}" decoding="async" draggable="false" width="600" height="436" src="${src}">${crest}</span>`;
  }
  return {portrait,toggle,enabled:()=>visible};
}
function fantasyManager(){
  const host = $('fantasy'), engine = createFantasyEngine(D,E);
  const photos=createRosterPortraits(host,D.playerForm?.portraits,logo,hue);
  const storageKey = 'scoutboard.roster.v1';
  const statKeys = ['ast','stl','blk','pm','reb','pts'];
  const formats=createLeagueScoring();
  const sync=createSleeperPanel({client:createSleeperClient(teams),esc:v=>esc(v),dialog,modal:()=>modal,
    changed:focus=>{if(focus){key=metrics()[0];shown=5;}render(focus?'[data-f="'+focus+'"]':focused())},
    notify,logo,portrait:photos.portrait,formats});
  const activeRoster=()=>sync.current()?sync.players():roster;
  // Background refreshes re-render the panel. Find the focused control again afterwards.
  function focused(){
    const a=globalThis.document?.activeElement;
    if(!a||a===host||!host.contains?.(a))return;
    if(a.id&&/^[\w-]+$/.test(a.id))return '#'+a.id;
    if(!a.dataset?.f)return;
    return ['f','v','role','date'].filter(k=>a.dataset[k]!=null&&/^[\w.:-]*$/.test(a.dataset[k]))
      .map(k=>`[data-${k}="${a.dataset[k]}"]`).join('');
  }
  const metrics=()=>sync.format().weights?['fp',...statKeys]:statKeys;
  const esc = val => String(val).replace(/[&<>"']/g, x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const clean = text => String(text||'').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim().replace(/\s+/g,' ');
  const duplicate = (a,b) => a.team===b.team && a.name.normalize('NFKC').toLowerCase()===b.name.normalize('NFKC').toLowerCase();
  const valid = p => p && typeof p.name==='string' && clean(p.name) && clean(p.name).length<=64 && league.includes(p.team) && positions.includes(p.pos);
  let roster=[], dayCount=7, useWeek=true, key=metrics()[0], position='Any', shown=5, local=true, sequence=0, plan, modal, rows, editing;
  function player(p){
    // v1 single-position entries keep their original shape. Only specific
    // roles are allowed through, even when reading an edited local store.
    const listed=Array.isArray(p.positions)?p.positions.filter(pos=>positions.includes(pos)):[];
    const options=[...new Set([...listed,p.pos])];
    return {name:clean(p.name),team:p.team,pos:p.pos,id:`p${++sequence}`,
      ...(options.length>1?{positions:options}:{})};
  }
  try {
    const stored=JSON.parse(localStorage.getItem(storageKey)||'[]');
    if(Array.isArray(stored))for(const p of stored)if(valid(p)){
      const next=player(p);
      if(!roster.some(o=>duplicate(o,next)))roster.push(next);
    }
  }catch{local=false}
  function save(message,focus='[data-f="add"]'){
    try{
      localStorage.setItem(storageKey,JSON.stringify(roster.map(({name,team,pos,positions})=>({name,team,pos,positions}))));
      local=true;
    }catch{local=false}
    if(modal.open)modal.close();
    render(focus);
    notify(message+(local?'':' Saved for this session only.'));
  }
  const day = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'});
  const gameAt = g => `${g.home?'vs':'@'} ${g.opp}`;
  const lift = a => `${a.lift>0?'+':''}${+a.lift.toFixed(1)}%`;
  const delta = a => `${a.delta>0?'+':''}${a.delta.toFixed(2)}`;
  const number = a => a.v.toFixed(1);
  const tier = a => a ? `<span class="tier ${a.tier.toLowerCase()}">${a.adj?.label??a.tier}</span>` : '<span class="tier neutral">Unrated</span>';
  const tag = (txt,code,n,active) => `<button type="button" data-f="${code}" data-v="${n}" aria-pressed="${active}">${txt}</button>`;
  const picker = (description,buttons) => `<div class="choices" role="group" aria-label="${description}">${buttons.join('')}</div>`;
  const actions = `<div class="fy-actions"><button class="plain" data-f="import"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="8" y="7" width="9" height="11" rx="2"/><path d="M5 14h-.5A2 2 0 0 1 2.5 12V5a2 2 0 0 1 2-2H6m6 0h1a2 2 0 0 1 2 2"/><rect x="6" y="1.5" width="6" height="3.5" rx="1"/></svg>Paste roster</button><button class="solid" data-f="add"><span>+</span> Add player</button></div>`;
  const court = `<svg class="fy-court" aria-hidden="true" viewBox="0 0 440 240" fill="none" stroke="currentColor" stroke-width="1.6">
    <g transform="rotate(-14 240 120)"><path d="M20 -100v440h372V-100M20 0h372M20 232h372M392 5h-74a171 171 0 0 0 0 222h74M392 60H230v112h162M20 48a68 68 0 0 1 0 136"/>
    <circle cx="230" cy="116" r="44"/><path d="M361 94v44M352 87a29 29 0 0 0 0 58"/><circle cx="352" cy="116" r="7"/>
    <g fill="currentColor" stroke="none"><circle cx="235" cy="34" r="6"/><circle cx="340" cy="158" r="6"/><circle cx="250" cy="213" r="6"/></g>
    <path d="m262 88 12 12m0-12-12 12m-87 65 12 12m0-12-12 12m149-154 12 12m0-12-12 12" stroke-width="3" stroke-linecap="round"/>
    <path d="M149 117q34-79 73-82M242 37q81 16 93 107" stroke-width="2" stroke-dasharray="5 6"/>
    <path d="m210 30 12 5-7 10m109-9 11 8 5-12" stroke-width="2"/></g></svg>`;
  function overview(){
    const count=activeRoster().length, linked=sync.current();
    if(linked&&!count)return '<p class="fy-explain">No active Sleeper players to plan. Check reserve and unmatched players in Manage.</p>';
    const note=`<span class="fy-privacy">${ico('lock')}${linked?'Check starter status and eligibility in Sleeper.':local?'Roster stored in this browser only':'Storage unavailable. Changes last for this session.'}</span>`;
    if(!count)return `<div class="fy-empty">${court}<div>
      <span class="fy-label">My roster</span><h2>Plan your next lineup</h2>
      <p>Compare your players by opponent and position. Spot extra games, back-to-backs and gaps in your schedule.</p>
      ${actions}${note}</div></div>`;
    const games=plan.rows.flatMap(r=>r.countedGames),played=plan.rows.filter(r=>r.games.length).length;
    return `<div class="fy-overview"><div><h2>${linked?esc(linked.label):"My roster"} <span class="fy-count">${count}</span></h2>${note}</div>
      <div class="fy-totals">${[[played,'With games'],[games.length,sync.format().weekly?'Weekly picks':'Player games'],[games.filter(g=>g.metric?.tier==='Target').length,'Targets'],[games.filter(g=>g.metric?.tier==='Tough').length,'Tough']].map(([n,text])=>`<div><b>${n}</b>${text}</div>`).join('')}</div>${linked?"":actions}</div>`;
  }
  const projected=()=>!!plan.rows[0]?.individual;
  const fpText=s=>s.value.toFixed(1)+(s.partial?'*':'');
  const signed=v=>(v>0?'+':'')+v.toFixed(2);
  function priority(){
    const r=plan.rows[0],g=r?.best,a=g?.metric;
    if(!r)return '';
    if(r.individual){
      const s=g?.projection;
      const reason=plan.rows.flatMap(row=>row.games).find(o=>!o.projection.past)?.projection.reason;
      if(!s)return `<p class="fy-priority">${ico('target')}${esc(reason||'No future games in this window. Select a later date.')}</p>`;
      return `<p class="fy-priority">${ico('target')}<span><b>${esc(r.player.name)} · ${fpText(s)} FP</b> ${gameAt(g)} on ${dateText(g.date,true)} · ${s.minutes.toFixed(1)} projected minutes. Select a game to see the calculation.</span></p>`;
    }
    if(!a)return D.dv?'<p class="fy-priority">No rated matchups for your roster in this window. Change the date or check the waiver targets below.</p>':'';
    const p=r.player;
    const copy=a.tier==='Target'||a.tier==='Watch'?
      `<b>${esc(p.name)}</b> has ${r.targets+r.watches} favorable ${m[key][0]} matchup${r.targets+r.watches===1?'':'s'}. On ${dateText(g.date,true)}, ${a.adj?`the ${nick(g.opp)} rate <b>${a.adj.text}</b> for ${a.adj.who} after adjusting for opponents (${a.adj.likely}). Raw allowance: ${number(a)} ${m[key][0]} per game.`:`${roles[a.p]} average <b>${number(a)} ${m[key][0]}</b> per game against the ${nick(g.opp)} (#${a.rank}, ${lift(a)} vs. average).`}`:
      `No Target or Watch matchups for ${m[key][0]} on your roster. Check waiver targets for a stronger schedule.`;
    return `<p class="fy-priority">${ico('target')}<span>${copy}</span></p>`;
  }
  // A pick against the next best game of the same week: "Toss-up with Thu" or "Lean 56% over Thu".
  const callText = g => `${g.call.text} ${g.call.label==='Toss-up'?'with':'over'} ${day(g.call.next.date)}`;
  function gameCell(g,idx,d){
    if(!g)return `<span class="fy-off" data-day="${day(d)}" aria-label="${dateText(d,true)}, off day">–</span>`;
    const a=g.metric;
    if(g.projection){
      const s=g.projection,p=rows[idx].player,ok=Number.isFinite(s.value),pick=sync.format().weekly&&g.counted;
      const desc=esc(`${p.name}, ${dateText(d,true)}, ${gameAt(g)}, ${time(g.time)} ET. ${pick?'Top remaining forecast this week. ':''}${ok?`${fpText(s)} projected FP over ${s.minutes.toFixed(1)} minutes.${s.partial?' Partial scoring.':''}` :s.reason}`);
      return `<button class="fy-game fy-player ${s.past?'fy-past':ok&&a?a.tier.toLowerCase():'neutral'}${pick?' fy-weekly':''}" data-f="game" data-v="${idx}" data-date="${d}" data-day="${day(d)}" title="${desc}" aria-label="${desc}">
        <b><small>${g.home?'vs':'@'} </small>${g.opp}${g.backToBack?'<sup>²</sup>':''}</b><span>${ok?`<strong>${fpText(s)}</strong> <small>FP</small>`:s.past?'Past':'—'}</span></button>`;
    }
    const desc=`${dateText(d,true)}, ${gameAt(g)}, ${time(g.time)} ET${g.backToBack?', back-to-back':''}. ${a?a.adj?`${adjNote(a)}. Raw allowance ${number(a)} ${m[key][0]} to ${roles[a.p].toLowerCase()}, #${a.rank}. ${a.adj.label}`:`${number(a)} ${m[key][0]} allowed to ${roles[a.p].toLowerCase()}, #${a.rank}, ${a.tier}`:'Unrated'}. See all categories.`;
    const pick=sync.format().weekly&&g.counted;
    const label=pick?(g.call?'Pick of the games shown this week. '+callText(g)+'. ':g.closeCall?g.closeCall+' among the games shown. ':plan.weekStart&&!plan.truncated?'Best matchup this week. ':'Best matchup among games shown for this week. '):'';
    return `<button class="fy-game ${a?a.tier.toLowerCase():'neutral'}${pick?' fy-weekly':''}" data-f="game" data-v="${idx}" data-date="${d}" data-day="${day(d)}" title="${label}${desc}" aria-label="${label}${desc}">
      <b><small>${g.home?'vs':'@'} </small>${g.opp}${g.backToBack?'<sup>²</sup>':''}</b><span>${a?(a.adj?a.adj.text:'#'+a.rank)+'<i> · </i><em>'+number(a)+'</em>':'–'}</span></button>`;
  }
  function roleSwitcher(r){
    if(!r.rolePicks)return '';
    const p=r.player;
    const options=r.rolePicks.map(({pos,positions:listed,best})=>{
      const label=best?`${day(best.date)} ${gameAt(best)}`:r.games.length?'Unrated':'Off';
      return `<button type="button" data-f="role" data-v="${p.id}" data-role="${pos}" aria-pressed="${pos===p.pos}">
        <b>${listed.join('/')}</b> ${label}${best?.call?.chance?' <small>'+best.call.text+'</small>':best?.closeCall?' <small>'+best.closeCall+'</small>':''}</button>`;
    });
    return `<div class="fy-roles" role="group" aria-label="Matchup role for ${esc(p.name)}">
      <span>Matchup role</span>${options.join('')}</div>`;
  }
  function forecastPick(r,idx){
    const g=r.best,s=g?.projection;
    if(!g)return `<span class="fy-none">${!r.games.length?'No games':r.games.every(g=>g.projection.past)?'No games left':'No estimate'}</span>`;
    return `<button class="fy-strong fy-forecast" data-f="game" data-v="${idx}" data-date="${g.date}">
      <span><b>${day(g.date)} ${gameAt(g)}</b> <strong>${fpText(s)} FP</strong></span>
      <span>${s.minutes.toFixed(1)} min · ${s.n} GP</span>
      ${s.stale||s.small||s.partial?`<span class="fy-check">${s.stale?'Check status':s.small?'Small sample':'Partial score'}</span>`:''}</button>`;
  }
  function calendar(list,waivers){
    const header=plan.dates.map(d=>`<span><b>${day(d)}</b> ${+d.slice(-2)}</span>`).join('');
    return `<div class="fy-calendar" style="--days:${plan.dates.length}">
      <div class="fy-columns fy-grid"><span>${waivers?'Team · Position':'Player'}</span><span>GP</span><div class="fy-days">${header}</div><span>${list[0]?.individual?'Top projection':`Best ${m[key][0]} matchup`}</span></div>
      ${list.map(r=>{
        const p=r.player,g=r.best,a=g?.metric,idx=rows.push(r)-1;
        const teamName=waivers?`${nick(p.team)} <em>${p.pos}</em>`:esc(p.name);
        const linked=sync.current();
        const action=linked?(g?'inspect':'sl-manage'):waivers?'pick':'edit';
        const games=plan.dates.map(d=>gameCell(r.games.find(o=>o.date===d),idx,d)).join('');
        const status=p.status?`<small class="fy-check">${esc(p.status)} · Sleeper</small>`:'';
        return `<article class="fy-grid fy-entry">
          <button class="fy-name" data-f="${action}" data-v="${idx}" title="${linked?(g?'View best matchup':'View roster'):waivers?'Add a player from '+full(p.team):'Edit '+esc(p.name)}">
            ${waivers?logo(p.team):photos.portrait(p)}<span><b>${teamName}</b><small>${linked?(waivers?"View matchup":p.team+" / "+p.pos+" / "+p.slot):waivers?"+ Add player":p.team+" / "+p.pos+" / Edit"}</small>${status}</span></button>
          <span class="fy-gp">${r.games.length}<small> GP</small></span>
          <div class="fy-days">${games}</div>
          ${r.individual?forecastPick(r,idx):a?`<button class="fy-strong" data-f="game" data-v="${idx}" data-date="${g.date}">
            ${g.closeCall?'<span class="fy-close">'+g.closeCall+'</span>':tier(a)}${a.adj?`<span><b>${day(g.date)} ${gameAt(g)}</b> <strong class="${a.tier.toLowerCase()}">${a.adj.text}</strong></span><span>${a.adj.likely.replace(/^./,c=>c.toUpperCase())}</span>${g.call?`<span class="fy-call">${callText(g)}</span>`:''}`:`<span><b>${day(g.date)} ${gameAt(g)}</b> · #${a.rank}</span><span>${number(a)} ${m[key][0]} <strong class="${a.tier.toLowerCase()}">${lift(a)}</strong></span>`}</button>`:`<span class="fy-none">${r.games.length?'No split':'No games'}</span>`}
          ${roleSwitcher(r)}
        </article>`;
      }).join('')}</div>`;
  }
  const names=codes=>codes.map(p=>roles[p].toLowerCase()).join(', ').replace(/, (?=[^,]*$)/,' and ');
  function shortlist(){
    return plan.streamers.filter(r=>position==='Any'||r.player.pos===position);
  }
  function scoringBar(){
    const custom=sync.current()?.mode;
    const options=Object.entries(formats.presets).map(([id,fmt])=>`<option value="${id}" ${!custom&&id===formats.id?'selected':''}>${fmt.name}</option>`);
    const f=sync.format();
    if(sync.current()&&!sync.current().scoring)return `<p class="fy-cutoff">${f.summary}</p>`;
    return `<section class="fy-format" aria-label="League scoring">
      <label for="fy-format">Scoring format</label>
      <div class="fy-dropdown"><select id="fy-format">
        <optgroup label="Points leagues">${sync.current()?.scoring?`<option value="linked" ${custom?"selected":""}>${custom?f.name:"Sleeper league · "+(sync.leagueMode()==="gamepick"?"Game Pick":"Lock-In")}</option>`:""}${options.slice(0,7).join('')}</optgroup>
        <optgroup label="Category leagues">${options.slice(7).join('')}</optgroup>
      </select>${ico('chev')}</div>
      <p>${f.localOverride?'Local scoring selected. Choose Sleeper league for player projections.':f.summary}</p>
      <button class="plain" data-f="rules">${ico(f.weights?'filter':'help')}${custom?'League settings':f.weights?'Edit weights':'Format guide'}</button>
    </section>`;
  }
  function scoreDialog(){
    if(sync.current()?.mode)return sync.click('manage');
    const f=sync.format();
    dialog(f.name,`<p>${f.rule}</p>
      ${f.weights?`<form data-action="score">
       <div class="fy-weights">${formats.keys.map(k=>`<label>${m[k][0]}<input type="number" required step="any" id="weight-${k}" min="${k==='tov'?-100:0}" max="${k==='tov'?0:100}" value="${f.weights[k]}"></label>`).join('')}</div>
       <label>Games included<select id="fy-week"><option value="one" ${f.weekly?'selected':''}>One per player each week</option><option value="all" ${!f.weekly?'selected':''}>All active games</option></select></label>
       <section class="fy-preview" aria-label="Weekly scoring preview" id="fy-preview" aria-live="polite" aria-atomic="true"></section>
       <p>Include any extra three-point bonus under 3PM. These local settings cover seven stats. Use league scoring on a connected Sleeper team to include bonuses and fouls.</p>
       <p>Save updates the custom preset on this device. The original presets stay available.</p>
       <div role="alert"></div>
       <div class="fy-bar"><button class="soft" type="button" data-f="cancel">Cancel</button><button class="solid" type="submit">Save custom scoring</button></div></form>`:
       `<p>${f.summary}</p><p>Use each stat separately. Team-level shooting splits cannot fill in position percentages. This planner does not calculate league standings.</p>`}`);
    if(f.weights)updatePreview();
  }
  const scoreInputs=()=>Object.fromEntries(formats.keys.map(k=>[k,$('weight-'+k).valueAsNumber]));
  function tipClock(){
    const now=new Date(),timeZone='America/New_York';
    return {day:new Intl.DateTimeFormat('sv-SE',{timeZone}).format(now),
      time:new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now)};
  }
  function updatePreview(){
    const draft=formats.draft(scoreInputs(),$('fy-week').value==='one');
    const current={...sync.format(),clock:tipClock()};
    const panel=$('fy-preview');
    const note=text=>panel.innerHTML=`<strong>Weekly FP preview</strong><p>${text}</p>`;
    if(!draft)return note('Enter all seven weights from 0 to 100, with at least one positive value. Turnovers range from −100 to 0.');
    if(draft.weekly!==current.weekly)return note('Saving changes the game rule. Weekly picks can only be compared when both settings count one game per player.');
    if(!draft.weekly)return note('Every active game counts in this format. There are no weekly picks to compare.');
    if(!activeRoster().length)return note('Add a player to compare weekly picks before saving a scoring change.');
    if(formats.keys.every(k=>draft.weights[k]===current.weights[k]))return note('Edit a weight to see which roster picks would change. Your scoring stays the same until you save.');
    const result=engine.previewWeek(activeRoster(),state.date,current,draft);
    const {weekStart,weekEnd,dates,truncated,changes,checked,unrated}=result;
    const title=checked?`${changes.length} of ${checked} weekly FP picks change`:'No weekly picks to compare';
    const warnings=[];
    if(truncated)warnings.push(`Only ${dates.length} of 7 days covered. Comparing available games only.`);
    if(unrated.length)warnings.push(D.playerForm?'Skipped players without a remaining estimate under both settings.':`Skipped ${names(unrated)}. Both settings need all 30 defenses and a positive position average.`);
    if(changes.some(x=>x.prior.closeCall||x.next.closeCall))warnings.push('Ties highlight the earlier game.');
    const pick=g=>`${day(g.date)} ${gameAt(g)}${g.closeCall?' ('+g.closeCall+')':''}`;
    const rows=changes.map(({player,prior,next,driver,labels})=>{
      const shift=driver?.shift<.005?'less than 0.01':driver?.shift.toFixed(2);
      const reason=labels?`<p>${labels.map(([opp,from,to])=>`${opp} goes from ${from} to ${to}`).join(' and ')}.</p>`:driver?`<p>${m[driver.k][0]} ${current.weights[driver.k]} → ${draft.weights[driver.k]} shifts the gap by ${shift} FP toward ${next.opp}.</p>`:'';
      return `<li><b>${esc(player.name)} · ${player.team} ${player.pos}</b>
        <div>${pick(prior)} → <strong>${pick(next)}</strong></div>${reason}</li>`;
    });
    panel.innerHTML=`<strong>${title}</strong><p>${dateText(weekStart)} – ${dateText(weekEnd)} ET · ${D.playerForm?'Upcoming games only':'Includes earlier games'}</p>
      ${rows.length?'<ul>'+rows.join('')+'</ul>':''}
      ${warnings.map(text=>`<p class="fy-caution">${text}</p>`).join('')}`;
  }
  function formatChanged(stored){
    key=metrics()[0];shown=5;render('#fy-format');
    notify(sync.format().name+(stored?' selected.':' selected for this session.'));
  }
  function render(focus){
    const fmt=sync.format();
    const fullWeek=fmt.weekly&&useWeek&&dayCount===7;
    const clock=tipClock();
    plan=engine.plan(activeRoster(),state.date,dayCount,key,{...fmt,fullWeek,clock});
    rows=[];
    const picks=shortlist();
    const controls=picker('Fantasy stat',metrics().map(k=>tag(`<span>${m[k][1]}</span><b>${m[k][0]}</b>`,'stat',k,k===key)))+
        picker('Calendar days',[
          ...[1,3,7].map(n=>tag(`${n} day${n===1?'':'s'}`,'days',n,!fullWeek&&n===dayCount)),
          ...(fmt.weekly?[tag('Week','days','week',fullWeek)]:[])
        ]);
    const warns=plan.truncated?`<p class="fy-cutoff">${ico('calendar')} Only ${plan.dates.length} of ${dayCount} days covered. Saved schedule spans ${dateText(dates[0])} to ${dateText(dates.at(-1))}. Picks use available games only.</p>`:'';
    const legend=`<div class="fy-key"><div>${['Target','Watch','Neutral','Tough'].map(t=>tier({tier:t})).join('')}</div>
      <span>² Second night of a back-to-back</span>
      ${activeRoster().length&&D.playerForm?.portraits?.length?`<button type="button" class="fy-photos" aria-pressed="${photos.enabled()}" data-f="photos" title="Show ESPN headshots using public player IDs. Turn off to show team logos only."><i aria-hidden="true"></i>Player photos</button>`:''}</div>`;
    const sharing='ESPN’s box scores list only guards, forwards and centers, so PG and SG share one number, and so do SF and PF.';
    const help=E.model?`<p class="fy-explain">Each game shows the gap adjusted for opponents, then the raw ${m[key][0]} allowed to that position per game. “Likely real” is the chance that the gap has the sign shown.${!fmt.weekly?'':key!=='fp'?' Pick chances cover fantasy points only, so these picks read Toss-up.':` Edge means a typical starter does better in the pick than in the next best game at least 60% of the time, Lean 55%, Toss-up less.${E.model.picks?'':' Pick chances are still under review, so every pick reads Toss-up.'}`} ${sharing} Select a matchup for all six categories.</p>`:!D.dv?'':`<p class="fy-explain">Each game shows opponent rank and ${m[key][0]} allowed to that position per game. #1 allows the most. Percentages compare to the 30-team average. ${sharing} Select a matchup for all six categories.</p>`;
    const individual=projected();
    const missing=[...new Set(plan.rows.flatMap(r=>r.best?.projection?.missing||[]))];
    const playerHelp=individual?`<p class="fy-explain">Projected FP assumes the player plays. Minutes blend the season (60%) with the last three appearances (40%). Colors describe the opponent at the selected position. Select any game for the stat breakdown. ${D.playerForm?'Box scores through '+dateText(D.boxDate)+'.':''} ${missing.length?'* Missing '+esc(missing.map(playerRuleLabel).join(', '))+'.':''}</p>`:'';
    const scope=fullWeek?`${dateText(plan.weekStart,true)} to ${dateText(plan.weekEnd,true)} ET. Includes earlier games.`:'Each week is limited to the dates shown.';
    const weekly=individual?`<p class="fy-weeknote"><i></i> <b>Player projections</b> · ${fmt.weekly?'One top remaining game per player per week. ':'Upcoming games only. '} ${fmt.leagueRules?'Check availability and locks in Sleeper.':''}</p>`:fmt.weekly?`<p class="fy-weeknote"><i></i> ${scope} Best ${m[key][0]} matchup per player among games shown each week. ${(sync.current()?.mode||formats.mode)==='sleeper'?'Check starter eligibility and lock in Sleeper before the next tip.':''}</p>`:'';
    const unavailable=key==='fp'&&D.dv&&plan.unratedPositions.length?`<p class="fy-cutoff">Position FP unavailable for ${names(plan.unratedPositions)}. Ratings need complete data and a positive league average. Adjust the weights to reduce the turnover penalty.</p>`:'';
    host.innerHTML=`${sync.banner()}${scoringBar()}<div class="fy-controls">${controls}</div>${warns}${unavailable}${weekly}
      <div class="fy-panel">${overview()}${activeRoster().length?priority()+legend+calendar(plan.rows,false)+(individual?playerHelp:help):''}</div>
      <div class="fy-panel">
        <div class="fy-stream">
          <div><h2>Waiver targets <span class="fy-count">${picks.length}</span></h2>
          <p>${key==='fp'?'<b>Combined position totals.</b> ':''}Look for ${m[key][2]} from these team and position combinations. Check minutes, injuries and league availability before adding anyone.</p></div>
          ${picker('Waiver position',['Any',...groups].map(p=>tag(roles[p]??p,'pos',p,p===position)))}
        </div>
        ${picks.length?`${activeRoster().length?'':legend}${calendar(picks.slice(0,shown),true)}${activeRoster().length?'':help}`:
          `<div class="fy-nopicks">${D.dv?'No Target or Watch matchups here. Try another category, position or date.':'Waiver targets need position numbers, and this edition has none.'}</div>`}
        ${picks.length>5?`<button class="fy-more" data-f="more">${shown>=picks.length?'Show top 5':`Show ${Math.min(10,picks.length-shown)} more`}${ico('chev')}</button>`:''}
      </div>
      <p class="fy-method">${individual?'The roster is ordered by each player’s top remaining estimate. Waiver groups are ordered by Target games, Watch games, ':'Ordered by Target games, Watch games, '} ${fmt.weekly?'':'neutral games, '}then best matchup. ${fmt.weekly?'Only the highlighted games affect this order. ':''}Position totals combine all opposing guards, forwards or centers. Check minutes and availability before setting a lineup.</p>
      <dialog id="fy-modal" aria-labelledby="fy-title"></dialog>`;
    modal=$('fy-modal');
    if(focus)host.querySelector(focus)?.focus({preventScroll:true});
  }
  function dialog(title,body){
    modal.innerHTML=`<div class="fy-form"><div class="fy-bar"><h2 id="fy-title" tabindex="-1">${title}</h2><button class="x" type="button" aria-label="Close" data-f="cancel">${ico('close')}</button></div>${body}</div>`;
    if(!modal.open)modal.showModal();
    modal.querySelector('[autofocus]')?.focus();
  }
  function editor(p={},edit=false){
    editing=edit?p.id:null;
    const select=(id,label,opts,str,selected)=>`<label>${label}<select required id="${id}"><option value="">Select</option>${opts.map(v=>`<option value="${v}" ${v===selected?'selected':''}>${str(v)}</option>`).join('')}</select></label>`;
    dialog(edit?'Edit player':'Add player',`<form data-action="player">
     <label>Player name<input required autofocus autocomplete="off" id="fy-name" maxlength="64" placeholder="First and last name"></label>
     <div class="fy-pair">${select('fy-team','NBA team',league,t=>`${t} · ${nick(t)}`,p.team)}${select('fy-position','Matchup role',positions,t=>t,p.pos)}</div>
     <fieldset class="fy-role-list"><legend>Roles to compare</legend>
       ${positions.map(pos=>`<label><input id="fy-role-${pos}" type="checkbox" ${pos===p.pos?'checked disabled':p.positions?.includes(pos)?'checked':''}>${pos}</label>`).join('')}
     </fieldset>
     <p>Choose the role you expect on court. Add other positions to compare matchups on the calendar. PG and SG share one number, and so do SF and PF.</p>
     <div role="alert"></div>
     <div class="fy-bar">${edit?'<button class="fy-danger" type="button" data-f="remove">Remove</button>':'<button type="button" class="soft" data-f="cancel">Cancel</button>'}
     <button class="solid" type="submit">${edit?'Save changes':'Add to roster'}</button></div></form>`);
    $('fy-name').value=edit?p.name:'';
  }
  function updateRoles(pos){
    // Selecting an existing alternative swaps roles. A new primary position
    // replaces the old one without silently turning a single into a dual.
    const swap=pos&&$('fy-role-'+pos).checked;
    for(const role of positions){
      const box=$('fy-role-'+role);
      if(box.disabled&&!swap)box.checked=false;
      box.disabled=pos===role;
      if(box.disabled)box.checked=true;
    }
  }
  function paste(){
    dialog('Paste roster',`<form data-action="paste">
      <p>Use one player per line. Paste from a spreadsheet or separate fields with commas. Existing players stay on your roster.</p>
      <label>Name, NBA team, position<textarea id="fy-paste" required autofocus rows="6" maxlength="16000" placeholder="Player name, BOS, PG" spellcheck="false"></textarea></label>
      <p>Use PG, SG, SF, PF or C. Enter SG/SF to keep both roles. The first specific position starts selected. Switch roles on the calendar.</p>
      <div role="alert"></div>
      <div class="fy-bar"><button class="soft" type="button" data-f="cancel">Cancel</button><button class="solid" type="submit">Add players</button></div>
    </form>`);
  }
  function playerBreakdown(g,fmt){
    const s=g.projection;
    if(!Number.isFinite(s.value))return `<p class="fy-check">${esc(s.reason)}</p>`;
    const warnings=[
      s.partial?'Partial estimate. Missing '+s.missing.map(playerRuleLabel).join(', ')+'.':'',
      s.stale?'Last appearance on '+dateText(s.last)+'. Check availability and minutes.':'',
      s.small?'Small sample. A change in playing time can move this estimate quickly.':'',
      s.parts.some(x=>x.split)&&s.splits<s.n?'Verified rebound and shooting splits cover '+s.splits+' of '+s.n+' appearances.':''
    ].filter(Boolean);
    const cell=(label,n)=>`<div><small>${label}</small><b>${n}</b></div>`;
    const fouls=s.parts.some(p=>p.foul);
    const groupFP=g.metrics.fp;
    const groupNote=groupFP?`<p class="fp-compare"><b>${number(groupFP)} FP</b> is the total ${nick(g.opp)} allow to all opposing ${roles[groupFP.p].toLowerCase()} per game under the seven base weights. It covers multiple players and does not set this player’s baseline.</p>`:'';
    const thresholds=s.parts.some(p=>p.key==='bonus_pt_40p')&&s.parts.some(p=>p.key==='bonus_pt_50p');
    return `<section class="fp-detail" aria-label="Player projection">
      <div class="fp-hero"><div><small>${s.partial?'Partial estimate':'Projected fantasy points'}</small>
      <strong>${fpText(s)} FP</strong></div><div>${s.minutes.toFixed(1)} min if active<br>${s.n} games through ${dateText(D.boxDate)}</div></div>
      <div class="fp-math">${cell('Box score',s.base.toFixed(2))}${cell('Bonuses',signed(s.bonuses))}${cell('Fouls',signed(s.penalties))}${cell('Opponent',signed(s.adjustment))}</div>
      ${warnings.map(w=>`<p class="fy-check">${esc(w)}</p>`).join('')}
      <p>Minutes average ${s.season.toFixed(1)} for the season and ${s.recent.toFixed(1)} in the last three games played. The estimate weights them 60% and 40%.</p>
      <details open><summary>How ${esc(fmt.name)} scores this game</summary>
        <table><thead><tr><th>Stat</th><th>Estimate</th><th>Weight</th><th>FP</th></tr></thead>
        <tbody>${s.parts.map(x=>`<tr><td>${esc(playerRuleLabel(x.key))}</td><td>${x.bonus?(100*x.amount).toFixed(1)+'%':x.amount.toFixed(2)}</td><td>× ${x.weight}</td><td>${x.fp.toFixed(2)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="3">Opponent adjustment · ${s.group}</td><td>${signed(s.adjustment)}</td></tr>
        <tr><td colspan="3">Projected FP</td><td>${s.value.toFixed(2)}</td></tr></tfoot></table>
        <p>Counting stats use this player’s season rates per minute. ${s.parts.some(p=>p.bonus)?'Each bonus uses the share of games that qualified. ':''}${thresholds?'A 50-point game is assumed to earn both scoring bonuses. ':''}${fouls?'Foul rates use '+s.foulGames+' games from CBS Sports through '+dateText(s.foulDate)+'. ':''}Totals use unrounded values.</p>
      </details>
      <p>Matchup change of ${signed(s.pct)}% on the seven base stats. We use 35% of the tested defensive gap for ${roles[s.group].toLowerCase()} (ESPN role), capped at ±3%. No change applies without a tested gap.</p>
    </section><h3 class="fp-context">Position totals · all players combined</h3>${groupNote}`;
  }
  function detail(r,d,idx){
    const p=r.player,g=r.games.find(g=>g.date===d);
    const fmt=sync.format();
    const who=roles[E.group(p.pos)],risk=E.value(g.opp,'tov',0,p.pos);
    const turnover=(fmt.risk||fmt.weights?.tov<0)&&risk!=null?`<p>Turnover risk · ${risk.toFixed(1)} per game for opposing ${who.toLowerCase()}. ${fmt.weights?`Each costs ${-fmt.weights.tov} FP.`:'Lower is better.'}</p>`:'';
    const adjusted=metrics().some(k=>g.metrics[k]?.adj);
    const values=fmt.weights&&!g.projection?`<p class="fy-formula"><b>${fmt.name}</b><br>${formats.keys.filter(k=>fmt.weights[k]).map(k=>m[k][0]+' × '+fmt.weights[k]).join(' · ')}</p>`:'';
    dialog(`${p.team} ${gameAt(g)}`,`<div class="fy-pitch" style="--team:${hue(p.team)}">
      ${photos.portrait(p,true)}<div><h3>${esc(p.name||nick(p.team))} · ${p.name?p.pos:who}</h3>
      <p>${dateText(d,true)} · ${time(g.time)} ET${g.backToBack?' · Back-to-back':''}</p></div></div>
      ${g.projection?playerBreakdown(g,fmt):''}
      ${D.dv&&!g.projection?.parts?`<p>What the ${nick(g.opp)} allow to all ${who.toLowerCase()}, through ${dateText(D.positionDate)}.${adjusted?' Adjusted removes the offenses they faced and home court.':' Rank and gap use all 30 defenses.'}</p>`:''}
      ${g.projection?'':decisionNote(r,g,fmt)}
      <div class="fy-splits">
       <div>${(adjusted?['Stat','Raw','Rank','Adjusted','Likely real','Rating']:['Stat','Allowed','Rank','Avg','Gap','Rating']).map(text=>`<span>${text}</span>`).join('')}</div>
       ${metrics().map(k=>{
         const a=g.metrics[k];
         return `<div class="${key===k?'fy-on':''}"><b>${m[k][0]}</b>${a?.adj?`<b title="Average ${a.avg.toFixed(2)}, gap ${lift(a)}">${number(a)}</b><span>#${a.rank}</span><span class="${adjTone(a)}">${a.adj.text}</span><span title="${a.adj.likely}">${adjSure(a)[0]}</span>${tier(a)}`:a&&adjusted?`<b title="Average ${a.avg.toFixed(2)}, gap ${lift(a)}">${number(a)}</b><span>#${a.rank}</span><span>–</span><span>–</span>${tier(a)}`:a?`<b>${number(a)}</b><span>#${a.rank}</span><span>${a.avg.toFixed(2)}</span><span title="${delta(a)} per game">${lift(a)}</span>${tier(a)}`:'<span>—</span>'.repeat(5)}</div>`;
       }).join('')}
      </div>
      ${turnover}${values}
      ${g.projection?.parts?'':`<p>These totals combine all opposing ${who.toLowerCase()}. ${fmt.leagueRules?'The position table uses seven base stats.':fmt.weights?fmt.summary:''} Check the player’s role and availability before setting a lineup.</p>`}
      <div class="fy-bar"><button class="soft" data-f="cancel">Close</button>
      ${sync.current()?'<button class="plain" data-f="sl-manage">Manage team</button>':`<button class="plain" data-f="${p.name?'edit':'pick'}" data-v="${idx}">${p.name?'Edit player':`Add a ${p.team} ${one[p.pos].toLowerCase()}`}</button>`}</div>`);
  }
  function submit(event){
    event.preventDefault();
    const form=event.target;
    const error=msg=>form.querySelector('[role="alert"]').textContent=msg;
    if(form.dataset.action==='sl-search')return sync.search($('sl-query').value);
    if(form.dataset.action==='sl-apply')return sync.apply($('sl-mode')?.value,$('sl-auto').checked);
    if(form.dataset.action==='score'){
      const saved=formats.customize(scoreInputs(),$('fy-week').value==='one');
      if(saved===null)return error('Use at least one positive weight. Only turnovers can be negative.');
      modal.close();return formatChanged(saved);
    }
    if(form.dataset.action==='paste'){
      const result=parseRosterInput($('fy-paste').value,teams);
      if(result.errors.length)return error(result.errors.slice(0,5).map(e=>`Line ${e.line} · ${e.message}`).join('\n'));
      const fresh=[];
      for(const p of result.players){
        if(!valid(p))return error('Check each name, NBA team and position.');
        const q=player(p);
        if(![...roster,...fresh].some(o=>duplicate(o,q)))fresh.push(q);
      }
      if(!fresh.length)return error('No new players found. Check for duplicates.');
      roster.push(...fresh);
      save(`Added ${fresh.length} player${fresh.length===1?'':'s'}.`);
      return;
    }
    const pos=$('fy-position').value;
    const p=player({name:$('fy-name').value,team:$('fy-team').value,pos,
      positions:[pos,...positions.filter(role=>$('fy-role-'+role).checked)]});
    if(!valid(p))return error('Enter a name, team and position.');
    if(roster.some(o=>o.id!==editing && duplicate(o,p)))return error('This player is already on your roster.');
    if(editing)roster=roster.map(o=>o.id===editing?p:o);
    else roster.push(p);
    save(editing?'Player updated.':'Player added.');
  }
  function click(e){
    const btn=e.target.closest('[data-f]');
    if(!btn){
      if(e.target===modal)modal.close();
      return;
    }
    const {f,v,date}=btn.dataset;
    if(f.startsWith('sl-'))return sync.click(f.slice(3),v);
    switch(f){
      case 'inspect':return detail(rows[v],rows[v].best.date,v);
      case 'rules':return scoreDialog();
      case 'game':return detail(rows[v],date,v);
      case 'add':return editor();
      case 'pick':return editor(rows[v].player);
      case 'edit':return editor(rows[v].player,true);
      case 'role':{
        const pos=btn.dataset.role;
        if(sync.current()){
          if(sync.selectRole(v,pos))render('[data-f="role"][data-v="'+v+'"][data-role="'+pos+'"]');
          return;
        }
        const p=roster.find(o=>o.id===v);
        if(!p?.positions?.includes(pos)||p.pos===pos)return;
        p.pos=pos;
        const focus=`[data-f="role"][data-v="${v}"][data-role="${pos}"]`;
        save(`${p.name} · ${pos} matchups selected.`,focus);
        host.querySelector(focus)?.scrollIntoView({block:'nearest'});
        return;
      }
      case 'remove':
        btn.dataset.f='confirm';
        btn.textContent='Confirm removal';
        return;
      case 'confirm':
        roster=roster.filter(o=>o.id!==editing);
        return save('Player removed.');
      case 'cancel':return modal.close();
      case 'import':return paste();
      case 'days':useWeek=v==='week';dayCount=useWeek?7:+v;break;
      case 'photos':photos.toggle();return render('[data-f="photos"]');
      case 'stat':key=v;break;
      case 'pos':position=v;break;
      case 'more':shown=shown>=shortlist().length?5:shown+10;return render('[data-f="more"]');
      default:return;
    }
    shown=5;
    render(`[data-f="${f}"][data-v="${v}"]`);
  }
  function exportCsv(){
    const lines=[['Group','Name','Team','Position','Date','Opponent','Court','Time ET','Back-to-back','Stat','Position allowed per game','Rank','League mean','Difference','Gap %','Rating','Positions through']];
    const fmt=sync.format();
    lines[0].push('Format','Games included','Weekly highlight','FP weights','Scoring scope','Roster positions');
    if(E.model)lines[0].push('Adjusted gap %','Likely real %','Pick vs next best game');
    if(projected())lines[0].push('Player FP','Expected minutes','Appearances','Box FP','Bonus FP','Foul FP','Matchup FP','Projection status','League extras','Player stats through');
    const breakdown=fmt.weights?formats.keys.map(k=>m[k][0]+' '+fmt.weights[k]).join(' / '):'';
    const extras=Object.entries(fmt.leagueRules?.extra??{}).map(([k,w])=>playerRuleLabel(k)+' '+w).join(' / ');
    function push(r,group){
      const p=r.player;
      for(const g of r.games.length?r.games:[null]){
        const a=g?.metric;
        lines.push([group,p.name,p.team,p.pos,g?.date||'',g?.opp||'',g?(g.home?'Home':'Away'):'Off',g?.time||'',
          g?.backToBack==null?'':g.backToBack?'Yes':'No',m[key][0],a?.v.toFixed(3),a?.rank,a?.avg.toFixed(3),a?.delta.toFixed(3),a?.lift.toFixed(2),a?.adj?.label??a?.tier,D.positionDate]);
        lines.at(-1).push(fmt.name,fmt.weekly?'One per week':'All active games',fmt.weekly&&g?(g.counted?'Yes':'No'):'',breakdown,fmt.summary,
          group==='Roster'?(p.positions||[p.pos]).join('/'):'');
        if(E.model)lines.at(-1).push(a?.adj?.lift.toFixed(2),a?.adj?.sized?a.adj.sure:'',g?.call?.text);
        if(projected()){
          const s=g?.projection;
          const status=s?.reason??(s?.partial?'Missing '+s.missing.join(', '):s?'If active':'');
          lines.at(-1).push(s?.value?.toFixed(3),s?.minutes?.toFixed(2),s?.n,s?.base?.toFixed(3),s?.bonuses?.toFixed(3),
            s?.penalties?.toFixed(3),s?.adjustment?.toFixed(3),status,s?extras:'',s?D.playerForm?.through:'');
        }
      }
    }
    for(const r of plan.rows)push(r,'Roster');
    for(const r of shortlist().slice(0,shown))push(r,'Waivers');
    const field=(value,index)=>{
      let str=String(value??'');
      if(index===1&&/^[\s\u200B-\u200F\uFEFF]*[=+@\-＝＋－＠]/u.test(str))str="'"+str;
      return `"${str.replaceAll('"','""')}"`;
    };
    const csv=lines.map(row=>row.map(field).join(',')).join('\r\n');
    const ref=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=ref;
    a.download=`Scoutboard_Fantasy_${plan.weekStart||state.date}_${plan.dates.length}d_${m[key][0]}.csv`;
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(ref),2000);
  }
  host.addEventListener('click',click);
  host.addEventListener('input',e=>{
    if(e.target.id.startsWith('weight-'))updatePreview();
  });
  host.addEventListener('change',e=>{
    if(e.target.id==='fy-format'){
      // No dialog on change: arrow keys fire change for every option.
      if(e.target.value==='linked')return formatChanged(sync.leagueScoring());
      sync.localScoring();
      formatChanged(formats.choose(e.target.value));
    }
    if(e.target.id==='fy-position')updateRoles(e.target.value);
    if(e.target.id==='fy-week')updatePreview();
  });
  host.addEventListener('submit',submit);
  const getRoster=()=>activeRoster().map(p=>({...p,...(p.positions?{positions:[...p.positions]}:{})}));
  return {render,exportCsv,getRoster,getScoring:sync.format,onVisit:sync.onVisit};
}

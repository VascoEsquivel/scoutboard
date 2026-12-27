// One linked team, always separate from the editable local roster and its scoring.
function createSleeperPanel({client,esc,dialog,modal,changed,notify,logo,portrait=p=>logo(p.team),formats}) {
  let link=client.restore(),draft=null,revision=0,lastCheck=0,notice='',sessionOnly=false;
  const current=()=>link?.selected?link:null;
  const planner=s=>s.players.filter(p=>p.slot!=='IR'&&p.slot!=='Taxi');
  const players=()=>current()?planner(link).map(p=>({...p,id:'sl-'+p.pid})):[];
  const format=()=>{
    const s=current();
    if(!s)return formats.active;
    if(!s.scoring)return {name:'Sleeper · scoring unavailable',weekly:true,
      summary:'Refresh the league to load its rules. Player FP is paused.'};
    if(!s.mode)return {...formats.active,localOverride:true};
    const base=formats.draft(s.scoring.weights,true,s.mode);
    const {extra={},excluded}=s.scoring;
    const ruleCount=Object.values(s.scoring.weights).filter(Boolean).length+Object.keys(extra).length;
    return {...base,name:'Sleeper league · '+(s.mode==='gamepick'?'Game Pick':'Lock-In'),
      leagueRules:{extra,excluded,season:s.season},
      summary:excluded.length?'Refresh to import the remaining league rules. Player FP is paused.':
        ruleCount+' active rules from Sleeper. Player FP includes supported bonuses. Position totals use the seven base stats.'};
  };
  const date=n=>new Date(n).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/New_York'})+' ET';
  const icon=`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 5a8 8 0 0 1 6 8l2-2m-2 2-2-2M10 19a8 8 0 0 1-6-8l-2 2m2-2 2 2"/><path d="m11 8-3 4h4l-1 4 5-6h-4l1-2"/></svg>`;
  const button=(action,label,cls='plain',other='')=>`<button type="button" data-f="sl-${action}" class="${cls}" ${other}>${label}</button>`;
  const back=button('connect','Start over','soft');
  const hint=`<p class="sl-info">Find the ID in Sleeper under league settings → Copy League ID. <a href="https://support.sleeper.com/en/articles/4121798-how-do-i-find-my-league-id" target="_blank" rel="noreferrer noopener">See instructions ↗</a></p>`;
  const privacy=`<p class="sl-info">Read-only. Requests go directly to Sleeper. Your selected team is saved in this browser. Make lineup moves and locks in Sleeper.</p>`;
  const title=(s)=>`<strong>${esc(s.name)}</strong> <small>${esc(s.season)}–${String(+s.season+1).slice(-2)}${s.complete?' · Completed':''}</small>`;
  function banner(){
    const badge=`<span class="sl-icon">${icon}</span>`;
    if(!link)return `<section class="sl-strip" aria-label="Sleeper connection">
      ${badge}<div class="sl-meta"><strong>Play on Sleeper?</strong><p>Sync your team, eligible positions and league scoring. No password needed.</p></div>
      ${button('connect','Connect Sleeper','sl-primary')}</section>`;
    return `<section class="sl-strip sl-linked" aria-label="Sleeper connection">
      ${badge}<div class="sl-meta">${title(link)}<p>${esc(link.label)} · ${link.auto?'Auto-check on':'Manual refresh'} · Synced ${esc(date(link.syncedAt))}</p></div>
      <div class="sl-buttons">${button('refresh','Refresh','sl-primary')}${button('manage','Manage')}</div>
      <div class="sl-below"><div class="sl-switch" role="group" aria-label="Roster source">
        ${button('linked','Sleeper team','',`aria-pressed="${link.selected}"`)}
        ${button('local','My local roster','',`aria-pressed="${!link.selected}"`)}</div>
        <span role="status">${esc(notice||summary(link))}${sessionOnly?' · Session only':''}</span></div></section>`;
  }
  function summary(s){
    const active=planner(s).length,held=s.players.length-active;
    return `${active} in planner${held?' · '+held+' on IR/taxi':''}${s.missing.length?' · '+s.missing.length+' unmatched':''}${s.mode?' · League weights':' · Local scoring'}`;
  }
  function persist(){
    revision++;
    if(link)sessionOnly=!client.save(link);
  }
  function present(heading,body){
    dialog(heading,`<div class="sl-dialog">${body}</div>`);
    const box=modal();
    box.scrollTop=0;
    if(!box.querySelector('[autofocus]'))(box.querySelector('.sl-choice')||box.querySelector('#fy-title'))?.focus();
  }
  function start(){
    revision++;draft=null;
    present(link?'Change Sleeper team':'Connect Sleeper',`<form data-action="sl-search">
      <p>Find an NBA league and choose the team to bring into your planner. Your local roster stays separate.</p>
      <label for="sl-query">Sleeper username, league ID or league link</label>
      <input id="sl-query" type="text" placeholder="@username or league ID" autocomplete="off" autocapitalize="none" spellcheck="false" autofocus maxlength="350" required>
      ${hint}
      <div class="fy-bar">${button('cancel','Cancel','soft')}<button class="sl-primary" type="submit">Find league →</button></div>
      ${privacy}</form>`);
  }
  async function run(message,task,done,retry=false){
    const token=++revision;
    present('Sleeper',`<div class="sl-loading" role="status">${icon} ${message}</div>${button('cancel','Cancel','soft')}`);
    const target=modal();
    const valid=()=>token===revision&&target===modal()&&target.open;
    try{
      const result=await task();
      if(valid())done(result);
    }catch(error){
      if(!valid())return;
      present('Couldn’t sync',`<p role="alert">${esc(error.message)}</p><p>No saved players or settings changed.</p>${hint}
        <div class="fy-bar">${button('cancel','Close','soft')}${retry?button('refresh','Retry','sl-primary'):back}</div>`);
    }
  }
  function search(value){
    return run('Finding your NBA leagues…',()=>client.discover(value),result=>{
      if(result.leagueId)return chooseLeague(result.leagueId);
      if(result.options.length===1)return chooseLeague(result.options[0].leagueId,result.member);
      draft=result;
      present('Choose a league',`<p>NBA leagues for this Sleeper username</p><div class="sl-list">${result.options.map((l,i)=>
        button('league',`<span>${title(l)}</span>→`,'sl-choice',`data-v="${i}"`)).join('')}</div>${back}`);
    });
  }
  function chooseLeague(id,member){
    return run('Loading NBA teams…',()=>client.league(id,member),info=>{
      draft=info;
      if(info.options.length===1)return chooseTeam(info.options[0].rosterId);
      present('Choose your team',`<div class="sl-squad">${title(info)}</div>
        <div class="sl-list">${info.options.map(o=>button('team',`<span><strong>${esc(o.label)}</strong>
          <small> #${o.rosterId}${o.manager&&o.manager!==o.label?' · '+esc(o.manager):''}</small></span>→`,'sl-choice',`data-v="${o.rosterId}"`)).join('')}</div>${back}`);
    });
  }
  function chooseTeam(num){
    const info=draft;
    const prior=link?.leagueId===info.leagueId&&link.rosterId===num&&link.member===info.options.find(o=>o.rosterId===num)?.member?link:null;
    return run('Matching players and positions…',()=>client.preview(info,num,prior),s=>review(s,prior));
  }
  const option=(v,label,selected)=>`<option value="${v}"${selected===v?' selected':''}>${label}</option>`;
  function weights(s,mode){
    if(!s.scoring)return '<p class="sl-warning">Sleeper scoring could not be verified. Player FP is paused.</p>';
    const {weights,extra={},excluded}=s.scoring;
    return `<label for="sl-mode">Scoring in this planner</label><select id="sl-mode">
       ${option('','Keep my local scoring',mode)}${option('sleeper','League weights · Lock-In',mode)}
       ${option('gamepick','League weights · Game Pick',mode)}</select>
       <div class="sl-weights">${Object.entries(weights).map(([k,v])=>`<div><small>${k==='pm'?'3PM':esc(k.toUpperCase())}</small><b>${v}</b></div>`).join('')}</div>
       ${Object.keys(extra).length?`<div class="sl-rules">${Object.entries(extra).map(([k,v])=>`<span>${esc(typeof playerRuleLabel==='function'?playerRuleLabel(k):k)} <b>${v>0?'+':''}${v}</b></span>`).join('')}</div>`:''}
       <p class="${excluded.length?'sl-warning':'sl-info'}">${excluded.length?'Refresh to load multipliers for '+esc(excluded.join(', '))+'. ':''}Choose your league mode. Only league weights enable linked player projections. Unavailable stats are marked in the planner.</p>`;
  }
  function review(s,prior,manage=false){
    draft=s;
    const added=prior?s.players.filter(p=>!prior.players.some(q=>q.pid===p.pid)):[];
    const removed=prior?prior.players.filter(p=>!s.players.some(q=>q.pid===p.pid)):[];
    const diff=[['Added',added],['No longer matched',removed]].filter(([,a])=>a.length)
      .map(([label,a])=>`<p><b>${label}</b> · ${a.map(p=>esc(p.name)).join(', ')}</p>`).join('');
    const list=s.players.map(p=>`<div class="sl-row">${portrait(p)}<span>${esc(p.name)}<small>${esc(p.team)} · ${esc(p.positions.join(' / '))}</small></span>
      <b class="sl-slot ${p.slot==='Starter'?'sl-active':''}">${esc(p.slot)}${p.status?' · '+esc(p.status):''}</b></div>`).join('');
    present(manage?'Sleeper settings':prior?'Review refresh':'Review your team',`<form data-action="sl-apply">
      <div class="sl-squad">${title(s)}<p>${esc(s.label)} · Team #${s.rosterId}</p></div>
      ${!prior&&link?'<p class="sl-warning">Connecting replaces the previous Sleeper link. Your manual roster stays separate.</p>':''}
      ${diff}${s.missing.length?`<p class="sl-warning">${s.missing.length} unmatched IDs omitted (${esc(s.missing.join(', '))}). A team or specific position may be missing.</p>`:''}
      <details class="sl-players" ${manage?'':'open'}><summary>${s.players.length} matched · ${planner(s).length} in planner</summary>
        <div>${list}</div></details>
      <p class="sl-info">Lineup snapshot only. IR and taxi players stay out of picks. Verify eligibility in Sleeper. Player data from ${esc(date(s.directoryAt))}.</p>
      ${weights(s,prior&&prior.scoring?prior.mode||'':'sleeper')}
      <label class="sl-consent"><input type="checkbox" id="sl-auto" ${prior?.auto?'checked':''}><span>Refresh when I open Fantasy<small>At most once every 15 minutes. Player directory updates daily.</small></span></label>
      <div class="fy-bar">${button('cancel','Cancel','soft')}<button class="sl-primary" type="submit">${manage?'Save settings':prior?'Apply refresh':'Connect team'}</button></div>
      ${manage?`<div class="sl-admin">${button('connect','Change team','soft')}${button('unlink','Disconnect','fy-danger')}</div>`:''}
      ${privacy}</form>`);
  }
  function apply(mode,auto){
    if(!draft?.players)return;
    const next=draft.scoring&&['sleeper','gamepick'].includes(mode)?mode:null;
    const last=next||draft.lastMode||(link?.leagueId===draft.leagueId?link.lastMode:null)||null;
    link={...draft,mode:next,lastMode:last,auto,selected:true};
    draft=null;notice='';lastCheck=Date.now();persist();modal().close();
    changed('sl-refresh');
    notify(sessionOnly?'Connected for this session only.':'Sleeper team saved on this device.');
  }
  function click(action,v){
    switch(action){
      case 'connect':return start();
      case 'cancel':revision++;draft=null;modal().close();return;
      case 'league':return chooseLeague(draft.options[Number(v)].leagueId,draft.member);
      case 'team':return chooseTeam(Number(v));
      case 'manage':return review(link,link,true);
      case 'refresh':return run('Checking for roster changes…',()=>client.refresh(link),s=>review(s,link),true);
      case 'linked':case 'local':
        link.selected=action==='linked';notice='';persist();changed('sl-'+action);return;
      case 'unlink':return present('Disconnect Sleeper?',`<p>Remove this synced team, its scoring and the saved connection from this browser. Your manual roster and Sleeper account stay unchanged.</p><div class="fy-bar">${button('manage','Go back','soft')}${button('forget','Disconnect','fy-danger')}</div>`);
      case 'forget':
        if(!client.clear()&&client.restore())return present('Storage unavailable','<p>Could not erase the saved connection. Allow browser storage, then try again.</p>');
        link=null;draft=null;notice='';revision++;modal().close();changed('sl-connect');notify('Sleeper disconnected.');return;
    }
  }
  function selectRole(playerId,pos){
    const p=link?.players.find(r=>'sl-'+r.pid===playerId);
    if(!p||!p.positions.includes(pos))return false;
    p.pos=pos;persist();return true;
  }
  function localScoring(){
    if(current()?.mode){link.lastMode=link.mode;link.mode=null;persist()}
  }
  // Selecting the league option restores the last league mode. Lock-In when none was chosen yet.
  const leagueMode=()=>current()?.lastMode==='gamepick'?'gamepick':'sleeper';
  function leagueScoring(){
    const s=current();
    if(!s?.scoring)return false;
    s.mode=leagueMode();s.lastMode=s.mode;persist();
    return !sessionOnly;
  }
  async function onVisit(){
    if(!current()?.auto||Date.now()-Math.max(lastCheck,link.syncedAt)<900000)return;
    lastCheck=Date.now();
    const token=++revision;
    const allowed=()=>revision===token&&!modal()?.open;
    const before=link,said=notice;
    try{
      const s=await client.refresh(link);
      if(!allowed())return;
      const added=s.missing.filter(id=>!link.missing.includes(id));
      if(added.length||JSON.stringify(s.scoring)!==JSON.stringify(link.scoring)){
        notice='Review changes with Refresh. Showing the saved team.';
      }else{
        link={...s,selected:true,auto:true,mode:link.mode,lastMode:link.lastMode??null};
        persist();notice='';
      }
    }catch{
      if(!allowed())return;
      notice='Refresh failed. Showing the saved team.';
    }
    if(link===before&&notice===said)return;
    changed();
    if(notice&&notice!==said)notify(notice);
  }
  return {banner,current,format,players,onVisit,selectRole,localScoring,leagueScoring,leagueMode,click,apply,search};
}

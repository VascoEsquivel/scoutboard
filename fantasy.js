// Roster contents live only in this browser. Every game is evaluated at the position level.
let fantasyPage;
function renderFantasy(){
  fantasyPage??=fantasyManager();
  fantasyPage.render();
}
function exportFantasy(){
  if(!fantasyPage)renderFantasy();
  fantasyPage.exportCsv();
}
function fantasyManager(){
  const host = $('fantasy'), engine = createFantasyEngine(D,E);
  const storageKey = 'scoutboard.roster.v1';
  const statKeys = ['ast','stl','blk','pm','reb','pts'];
  const formats=createLeagueScoring();
  const metrics=()=>formats.active.weights?['fp',...statKeys]:statKeys;
  const esc = val => String(val).replace(/[&<>"']/g, x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const clean = text => String(text||'').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim().replace(/\s+/g,' ');
  const duplicate = (a,b) => a.team===b.team && a.name.normalize('NFKC').toLowerCase()===b.name.normalize('NFKC').toLowerCase();
  const valid = p => p && typeof p.name==='string' && clean(p.name) && clean(p.name).length<=64 && league.includes(p.team) && positions.includes(p.pos);
  let roster=[], dayCount=7, useWeek=true, key=metrics()[0], position='Any', shown=5, local=true, sequence=0, plan, modal, rows, editing;
  function player(p){
    return {name:clean(p.name),team:p.team,pos:p.pos,id:`p${++sequence}`};
  }
  try {
    const stored=JSON.parse(localStorage.getItem(storageKey)||'[]');
    if(Array.isArray(stored))for(const p of stored)if(valid(p)){
      const next=player(p);
      if(!roster.some(o=>duplicate(o,next)))roster.push(next);
    }
  }catch{local=false}
  function save(message){
    try{
      localStorage.setItem(storageKey,JSON.stringify(roster.map(({name,team,pos})=>({name,team,pos}))));
      local=true;
    }catch{local=false}
    modal.close();
    render();
    notify(message+(local?'':' Saved for this session only.'));
    host.querySelector('[data-f="add"]')?.focus({preventScroll:true});
  }
  const day = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'});
  const gameAt = g => `${g.home?'vs':'@'} ${g.opp}`;
  const lift = a => `${a.lift>0?'+':''}${+a.lift.toFixed(1)}%`;
  const delta = a => `${a.delta>0?'+':''}${a.delta.toFixed(2)}`;
  const number = a => a.v.toFixed(1);
  const tier = a => a ? `<span class="tier ${a.tier.toLowerCase()}">${a.tier}</span>` : '<span class="tier neutral">Unrated</span>';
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
    const count=roster.length;
    const note=`<span class="fy-privacy">${ico('lock')}${local?'Roster stored in this browser only':'Storage unavailable. Changes last for this session.'}</span>`;
    if(!count)return `<div class="fy-empty">${court}<div>
      <span class="fy-label">My roster</span><h2>Plan your next lineup</h2>
      <p>Compare your players by opponent and position. Spot extra games, back-to-backs and gaps in your schedule.</p>
      ${actions}${note}</div></div>`;
    const games=plan.rows.flatMap(r=>r.countedGames),played=plan.rows.filter(r=>r.games.length).length;
    return `<div class="fy-overview"><div><h2>My roster <span class="fy-count">${count}</span></h2>${note}</div>
      <div class="fy-totals">${[[played,'With games'],[games.length,formats.active.weekly?'Weekly picks':'Player games'],[games.filter(g=>g.metric?.tier==='Target').length,'Targets'],[games.filter(g=>g.metric?.tier==='Tough').length,'Tough']].map(([n,text])=>`<div><b>${n}</b>${text}</div>`).join('')}</div>${actions}</div>`;
  }
  function priority(){
    const r=plan.rows[0],g=r?.best,a=g?.metric;
    if(!r)return '';
    if(!a)return '<p class="fy-priority">No rated matchups for your roster in this window. Change the date or check the waiver targets below.</p>';
    const p=r.player;
    const copy=a.tier==='Target'||a.tier==='Watch'?
      `<b>${esc(p.name)}</b> has ${r.targets+r.watches} favorable ${m[key][0]} matchup${r.targets+r.watches===1?'':'s'}. On ${dateText(g.date,true)}, ${nick(g.opp)} opponents at ${p.pos} average <b>${number(a)} ${m[key][0]}</b> per game (#${a.rank}, ${lift(a)} vs. average).`:
      `No Target or Watch matchups for ${m[key][0]} on your roster. Check waiver targets for a stronger schedule.`;
    return `<p class="fy-priority">${ico('target')}<span>${copy}</span></p>`;
  }
  function gameCell(g,idx,d){
    if(!g)return `<span class="fy-off" data-day="${day(d)}" aria-label="${dateText(d,true)}, off day">–</span>`;
    const a=g.metric;
    const desc=`${dateText(d,true)}, ${gameAt(g)}, ${time(g.time)} ET${g.backToBack?', back-to-back':''}. ${a?`${number(a)} ${m[key][0]} allowed to ${a.p}, #${a.rank}, ${a.tier}`:'Unrated'}. See all categories.`;
    const pick=formats.active.weekly&&g.counted;
    const label=pick?(g.closeCall?g.closeCall+' among the games shown. ':plan.weekStart&&!plan.truncated?'Best matchup this week. ':'Best matchup among games shown for this week. '):'';
    return `<button class="fy-game ${a?a.tier.toLowerCase():'neutral'}${pick?' fy-weekly':''}" data-f="game" data-v="${idx}" data-date="${d}" data-day="${day(d)}" title="${label}${desc}" aria-label="${label}${desc}">
      <b><small>${g.home?'vs':'@'} </small>${g.opp}${g.backToBack?'<sup>²</sup>':''}</b><span>${a?'#'+a.rank+'<i> · </i><em>'+number(a)+'</em>':'–'}</span></button>`;
  }
  function calendar(list,waivers){
    const header=plan.dates.map(d=>`<span><b>${day(d)}</b> ${+d.slice(-2)}</span>`).join('');
    return `<div class="fy-calendar" style="--days:${plan.dates.length}">
      <div class="fy-columns fy-grid"><span>${waivers?'Team · Position':'Player'}</span><span>GP</span><div class="fy-days">${header}</div><span>Best ${m[key][0]} matchup</span></div>
      ${list.map(r=>{
        const p=r.player,g=r.best,a=g?.metric,idx=rows.push(r)-1;
        const teamName=waivers?`${nick(p.team)} <em>${p.pos}</em>`:esc(p.name);
        const action=waivers?'pick':'edit';
        const games=plan.dates.map(d=>gameCell(r.games.find(o=>o.date===d),idx,d)).join('');
        return `<article class="fy-grid fy-entry">
          <button class="fy-name" data-f="${action}" data-v="${idx}" title="${waivers?'Add a player from '+full(p.team):'Edit '+esc(p.name)}">
            ${logo(p.team)}<span><b>${teamName}</b><small>${waivers?'+ Add player':`${p.team} · ${p.pos} · Edit`}</small></span></button>
          <span class="fy-gp">${r.games.length}<small> GP</small></span>
          <div class="fy-days">${games}</div>
          ${a?`<button class="fy-strong" data-f="game" data-v="${idx}" data-date="${g.date}">
            ${g.closeCall?'<span class="fy-close">'+g.closeCall+'</span>':tier(a)}<span><b>${day(g.date)} ${gameAt(g)}</b> · #${a.rank}</span><span>${number(a)} ${m[key][0]} <strong class="${a.tier.toLowerCase()}">${lift(a)}</strong></span></button>`:`<span class="fy-none">${r.games.length?'No split':'No games'}</span>`}
        </article>`;
      }).join('')}</div>`;
  }
  function shortlist(){
    return plan.streamers.filter(r=>position==='Any'||r.player.pos===position);
  }
  function scoringBar(){
    const options=Object.entries(formats.presets).map(([id,fmt])=>`<option value="${id}" ${id===formats.id?'selected':''}>${fmt.name}</option>`);
    const f=formats.active;
    return `<section class="fy-format" aria-label="League scoring">
      <label for="fy-format">Scoring format</label>
      <div class="fy-dropdown"><select id="fy-format">
        <optgroup label="Points leagues">${options.slice(0,7).join('')}</optgroup>
        <optgroup label="Category leagues">${options.slice(7).join('')}</optgroup>
      </select>${ico('chev')}</div>
      <p>${f.summary}</p>
      <button class="plain" data-f="rules">${ico(f.weights?'filter':'help')}${f.weights?'Edit weights':'Format guide'}</button>
    </section>`;
  }
  function scoreDialog(){
    const f=formats.active;
    dialog(f.name,`<p>${f.rule}</p>
      ${f.weights?`<form data-action="score">
       <div class="fy-weights">${formats.keys.map(k=>`<label>${m[k][0]}<input type="number" required step="any" id="weight-${k}" min="${k==='tov'?-100:0}" max="${k==='tov'?0:100}" value="${f.weights[k]}"></label>`).join('')}</div>
       <label>Games included<select id="fy-week"><option value="one" ${f.weekly?'selected':''}>One per player each week</option><option value="all" ${!f.weekly?'selected':''}>All active games</option></select></label>
       <p>FP uses combined totals by position. Only the seven stats above are available. Match your league settings and include any extra three-point bonus under 3PM.</p>
       <p>Saving creates a custom preset on this device. The original presets stay available.</p>
       <div role="alert"></div>
       <div class="fy-bar"><button class="soft" type="button" data-f="cancel">Cancel</button><button class="solid" type="submit">Save custom scoring</button></div></form>`:
       `<p>${f.summary}</p><p>Use each stat separately. Team-level shooting splits cannot fill in position percentages. This planner does not calculate league standings.</p>`}`);
  }
  function formatChanged(stored){
    key=metrics()[0];shown=5;render('#fy-format');
    notify(formats.active.name+(stored?' selected.':' selected for this session.'));
  }
  function render(focus){
    const fmt=formats.active;
    const fullWeek=fmt.weekly&&useWeek&&dayCount===7;
    plan=engine.plan(roster,state.date,dayCount,key,{...fmt,fullWeek});
    rows=[];
    const picks=shortlist();
    const controls=picker('Fantasy stat',metrics().map(k=>tag(`<span>${m[k][1]}</span><b>${m[k][0]}</b>`,'stat',k,k===key)))+
        picker('Calendar days',[
          ...[1,3,7].map(n=>tag(`${n} day${n===1?'':'s'}`,'days',n,!fullWeek&&n===dayCount)),
          ...(fmt.weekly?[tag('Week','days','week',fullWeek)]:[])
        ]);
    const warns=plan.truncated?`<p class="fy-cutoff">${ico('calendar')} Only ${plan.dates.length} of ${dayCount} days covered. Saved schedule spans ${dateText(dates[0])} to ${dateText(dates.at(-1))}. Picks use available games only.</p>`:'';
    const legend=`<div class="fy-key"><div>${['Target','Watch','Neutral','Tough'].map(t=>tier({tier:t})).join('')}</div>
      <span>² Second night of a back-to-back</span></div>`;
    const help=`<p class="fy-explain">Each game shows opponent rank and ${m[key][0]} allowed to that position per game. #1 allows the most. Percentages compare to the 30-team average. Select a matchup for all six categories.</p>`;
    const scope=fullWeek?`${dateText(plan.weekStart,true)} to ${dateText(plan.weekEnd,true)} ET. Includes earlier games.`:'Each week is limited to the dates shown.';
    const weekly=fmt.weekly?`<p class="fy-weeknote"><i></i> ${scope} Best ${m[key][0]} matchup per player among games shown each week. ${formats.id==='sleeper'?'Check starter eligibility and lock in Sleeper before the next tip.':''}</p>`:'';
    const unavailable=key==='fp'&&plan.unratedPositions.length?`<p class="fy-cutoff">FP unavailable for ${plan.unratedPositions.join(', ')}. Ratings need complete data and a positive league average. Adjust the weights to reduce the turnover penalty.</p>`:'';
    host.innerHTML=`${scoringBar()}<div class="fy-controls">${controls}</div>${warns}${unavailable}${weekly}
      <div class="fy-panel">${overview()}${roster.length?priority()+legend+calendar(plan.rows,false)+help:''}</div>
      <div class="fy-panel">
        <div class="fy-stream">
          <div><h2>Waiver targets <span class="fy-count">${picks.length}</span></h2>
          <p>Look for ${m[key][2]} from these team and position combinations. Check minutes, injuries and league availability before adding anyone.</p></div>
          ${picker('Waiver position',['Any',...positions].map(p=>tag(p,'pos',p,p===position)))}
        </div>
        ${picks.length?`${roster.length?'':legend}${calendar(picks.slice(0,shown),true)}${roster.length?'':help}`:
          '<div class="fy-nopicks">No Target or Watch matchups here. Try another category, position or date.</div>'}
        ${picks.length>5?`<button class="fy-more" data-f="more">${shown>=picks.length?'Show top 5':`Show ${Math.min(10,picks.length-shown)} more`}${ico('chev')}</button>`:''}
      </div>
      <p class="fy-method">Ordered by Target games, Watch games, ${fmt.weekly?'':'neutral games, '}then best matchup. ${fmt.weekly?'Only the highlighted games affect this order. ':''}Position totals combine all players at that position. Check minutes and availability before setting a lineup.</p>
      <dialog id="fy-modal" aria-labelledby="fy-title"></dialog>`;
    modal=$('fy-modal');
    if(focus)host.querySelector(focus)?.focus({preventScroll:true});
  }
  function dialog(title,body){
    modal.innerHTML=`<div class="fy-form"><div class="fy-bar"><h2 id="fy-title">${title}</h2><button class="x" type="button" aria-label="Close" data-f="cancel">${ico('close')}</button></div>${body}</div>`;
    if(!modal.open)modal.showModal();
    modal.querySelector('[autofocus]')?.focus();
  }
  function editor(p={},edit=false){
    editing=edit?p.id:null;
    const select=(id,label,opts,str,selected)=>`<label>${label}<select required id="${id}"><option value="">Select</option>${opts.map(v=>`<option value="${v}" ${v===selected?'selected':''}>${str(v)}</option>`).join('')}</select></label>`;
    dialog(edit?'Edit player':'Add player',`<form data-action="player">
     <label>Player name<input required autofocus autocomplete="off" id="fy-name" maxlength="64" placeholder="First and last name"></label>
     <div class="fy-pair">${select('fy-team','NBA team',league,t=>`${t} · ${nick(t)}`,p.team)}${select('fy-position','Position',positions,t=>t,p.pos)}</div>
     <p>Use the position the player usually plays. The matchup is based on that position’s combined production.</p>
     <div role="alert"></div>
     <div class="fy-bar">${edit?'<button class="fy-danger" type="button" data-f="remove">Remove</button>':'<button type="button" class="soft" data-f="cancel">Cancel</button>'}
     <button class="solid" type="submit">${edit?'Save changes':'Add to roster'}</button></div></form>`);
    $('fy-name').value=edit?p.name:'';
  }
  function paste(){
    dialog('Paste roster',`<form data-action="paste">
      <p>Use one player per line. Paste from a spreadsheet or separate fields with commas. Existing players stay on your roster.</p>
      <label>Name, NBA team, position<textarea id="fy-paste" required autofocus rows="6" maxlength="16000" placeholder="Player name, BOS, PG" spellcheck="false"></textarea></label>
      <p>Choose one of PG, SG, SF, PF or C. For multiple positions, the first listed position is used.</p>
      <div role="alert"></div>
      <div class="fy-bar"><button class="soft" type="button" data-f="cancel">Cancel</button><button class="solid" type="submit">Add players</button></div>
    </form>`);
  }
  function detail(r,d,idx){
    const p=r.player,g=r.games.find(g=>g.date===d);
    const fmt=formats.active;
    const risk=E.value(g.opp,'tov',0,p.pos);
    const turnover=(fmt.risk||fmt.weights?.tov<0)&&risk!=null?`<p>Turnover risk · ${risk.toFixed(1)} per game for opposing ${p.pos}s. ${fmt.weights?`Each costs ${-fmt.weights.tov} FP.`:'Lower is better.'}</p>`:'';
    const values=fmt.weights?`<p class="fy-formula"><b>${fmt.name}</b><br>${formats.keys.filter(k=>fmt.weights[k]).map(k=>m[k][0]+' × '+fmt.weights[k]).join(' · ')}</p>`:'';
    dialog(`${p.team} ${gameAt(g)}`,`<div class="fy-pitch" style="--team:${hue(p.team)}">
      ${logo(p.team)}<div><h3>${esc(p.name||nick(p.team))} · ${p.pos}</h3>
      <p>${dateText(d,true)} · ${time(g.time)} ET${g.backToBack?' · Back-to-back':''}</p></div></div>
      <p>${nick(g.opp)} opponent stats for ${roles[p.pos].toLowerCase()} through ${dateText(D.positionDate)}. Rank and gap use all 30 defenses at the same position.</p>
      ${decisionNote(r,g,fmt)}
      <div class="fy-splits">
       <div><span>Stat</span><span>Allowed</span><span>Rank</span><span>Avg</span><span>Gap</span><span>Rating</span></div>
       ${metrics().map(k=>{
         const a=g.metrics[k];
         return `<div class="${key===k?'fy-on':''}"><b>${m[k][0]}</b>${a?`<b>${number(a)}</b><span>#${a.rank}</span><span>${a.avg.toFixed(2)}</span><span title="${delta(a)} per game">${lift(a)}</span>${tier(a)}`:'<span>—</span>'.repeat(5)}</div>`;
       }).join('')}
      </div>
      ${turnover}${values}
      <p>These are combined position totals. ${fmt.weights?fmt.summary:''} Check the player’s role and availability before setting a lineup.</p>
      <div class="fy-bar"><button class="soft" data-f="cancel">Close</button>
      <button class="plain" data-f="${p.name?'edit':'pick'}" data-v="${idx}">${p.name?'Edit player':`Add a ${p.team} ${p.pos}`}</button></div>`);
  }
  function submit(event){
    event.preventDefault();
    const form=event.target;
    const error=msg=>form.querySelector('[role="alert"]').textContent=msg;
    if(form.dataset.action==='score'){
      const weights=Object.fromEntries(formats.keys.map(k=>[k,$('weight-'+k).valueAsNumber]));
      const saved=formats.customize(weights,$('fy-week').value==='one');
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
    const p=player({name:$('fy-name').value,team:$('fy-team').value,pos:$('fy-position').value});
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
    switch(f){
      case 'rules':return scoreDialog();
      case 'game':return detail(rows[v],date,v);
      case 'add':return editor();
      case 'pick':return editor(rows[v].player);
      case 'edit':return editor(rows[v].player,true);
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
    const fmt=formats.active;
    lines[0].push('Format','Games included','Weekly highlight','FP weights','Scoring scope');
    const breakdown=fmt.weights?formats.keys.map(k=>m[k][0]+' '+fmt.weights[k]).join(' / '):'';
    function push(r,group){
      const p=r.player;
      for(const g of r.games.length?r.games:[null]){
        const a=g?.metric;
        lines.push([group,p.name,p.team,p.pos,g?.date||'',g?.opp||'',g?(g.home?'Home':'Away'):'Off',g?.time||'',
          g?.backToBack==null?'':g.backToBack?'Yes':'No',m[key][0],a?.v,a?.rank,a?.avg.toFixed(3),a?.delta.toFixed(3),a?.lift.toFixed(2),a?.tier,D.positionDate]);
        lines.at(-1).push(fmt.name,fmt.weekly?'One per week':'All active games',fmt.weekly&&g?(g.counted?'Yes':'No'):'',breakdown,fmt.summary);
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
  host.addEventListener('change',e=>{
    if(e.target.id==='fy-format')formatChanged(formats.choose(e.target.value));
  });
  host.addEventListener('submit',submit);
  return {render,exportCsv,getRoster:()=>roster.map(player=>({...player})),getScoring:()=>formats.active};
}

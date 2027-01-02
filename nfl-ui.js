/* Scoutboard NFL • no data fetching or grading in the view. */
;(function () {
  'use strict'
  const clubs = new Set('SEA NE LAR SF CIN TB NO DET NYJ TEN IND BAL PIT ATL CAR CHI JAX CLE HOU BUF LV MIA GB MIN PHI WSH LAC ARI DAL NYG DEN KC'.split(' '))
  function teamMark(code) {
    if (!clubs.has(code)) return ''
    return `<img class="club-mark" alt="" width="32" height="32" decoding="async" referrerpolicy="no-referrer" src="https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/${code.toLowerCase()}.png" onerror="this.style.visibility='hidden'">`
  }
  const sessions = new WeakMap()
  const stats = {att:'Pass attempts', cmp:'Completions', pass:'Pass yards', passTD:'Passing TDs', car:'Carries', rush:'Rush yards', tgt:'Targets', rec:'Receptions', yds:'Receiving yards'}
  const labels = {Win:'✓ Hit', Loss:'× Miss', Push:'＝ Push', Void:'— Void', Ungraded:'Pending'}
  const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
  const num = v => Number.isFinite(v) ? +v.toFixed(2) : '—'
  const et = (v, format) => v && Number.isFinite(Date.parse(v))
    ? new Date(v).toLocaleString('en-US', {timeZone:'America/New_York', ...format}) : 'Unavailable'
  const day = v => et(v,{weekday:'long',month:'short',day:'numeric'})
  const clock = v => et(v,{hour:'numeric',minute:'2-digit'})
  const stamp = v => et(v,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
  const chip = (text, tone='') => '<span class="nf-chip '+tone+'">'+esc(text)+'</span>'
  const metric = (title, value) => '<div><small>'+esc(title)+'</small><strong>'+esc(value)+'</strong></div>'
  const stat = c => Object.hasOwn(stats,c.stat) ? stats[c.stat] : c.stat
  const key = c => JSON.stringify([c.team,c.id,c.stat])
  const fixture = g => g.away+' @ '+g.home
  const age=(date,now,hours)=>Date.parse(date)<=now && now-Date.parse(date)<hours*3600000
  const roundName=(phase,w)=>phase==='REG'?'Week '+w:['','Wild Card','Divisional','Conference Championship','Super Bowl'][w]||'Postseason'
  const checked=(g,d)=>g.checkedAt||d.asOf
  function phaseOf(g,d,now){
    if(g.timeTBD)return 'TBD'
    if(g.status==='final')return 'Final'
    if(g.status==='scheduled'&&Date.parse(g.kick)>now)return 'Upcoming'
    if(!age(checked(g,d),now,.5))return 'Stale'
    return ({live:'Live',checking:'Verifying'})[g.status]||'Unknown'
  }
  function currentGame(games,d,now){
    const confirmed=games.filter(g=>!g.timeTBD)
    return confirmed.find(g=>phaseOf(g,d,now)==='Live')||
      confirmed.find(g=>phaseOf(g,d,now)==='Upcoming')||
      games.find(g=>g.timeTBD&&Date.parse(g.kick)>now)||
      confirmed.at(-1)||games.at(-1)
  }
  function validRecord(r,id,season){
    return !!(r&&r.gameId===id&&r.id&&r.name&&Object.hasOwn(stats,r.stat)&&Number.isFinite(r.line)&&
      [r.away,r.home].includes(r.team)&&r.gameSeason===season&&Date.parse(r.cut)<=Date.parse(r.at)&&Date.parse(r.at)<Date.parse(r.kick))
  }
  function matches(g,r){
    return g&&!g.timeTBD&&g.status!=='unavailable'&&g.id===r.gameId&&Date.parse(g.kick)===Date.parse(r.kick)&&
      ['home','away','phase','week'].every(k=>r[k]===g[k])
  }
  function outcome(g,r){
    if(!matches(g,r)||g.status!=='final')return 'Ungraded'
    if(r.result==='Void'&&r.value===null)return 'Void'
    if(!Number.isSafeInteger(r.value)||r.value<0&&!['rush','pass','yds'].includes(r.stat))return 'Ungraded'
    const expected=r.value>r.line?'Win':r.value===r.line?'Push':'Loss'
    return expected===r.result?expected:'Ungraded'
  }
  function reason(g,a,d,now){
    if(g.phase==='REG'&&g.week===18)return 'Rest risk'
    if(g.timeTBD)return 'Kickoff TBD'
    if(phaseOf(g,d,now)!=='Upcoming')return 'No pre-kick record'
    if(!age(d.asOf,now,24))return 'Model update needed'
    if(Date.parse(g.kick)-now>21600000)return 'Outside the six-hour window'
    if(!age(checked(g,d),now,.5))return 'Waiting for score check'
    if(!d.injury?.listed||!age(d.injury.at,now,6)||Date.parse(g.kick)-Date.parse(d.injury.at)>21600000)return 'Waiting for injury check'
    if(!a.pick||!Number.isFinite(a.pick.line))return a.reason||'Limited evidence'
    if(!a.candidates?.some(c=>c.eligible&&key(c)===key(a.pick)&&c.line===a.pick.line))return 'Limited evidence'
    const flag=d.injury.listed[a.pick.id]
    return flag&&flag!=='Active'?'Availability uncertain':''
  }
  function bars(c){
    const v=(c.values||[]).filter(Number.isFinite),max=Math.max(1,...v.map(Math.abs))
    return `<div class="bars" aria-hidden="true">${v.map(n=>`<i class="${n<0?'negative':''}" style="height:${Math.max(2,Math.abs(n)/max*100)}%"></i>`).join('')}</div>`
  }
  function explore(c,input){
    const values=(c.values||[]).filter(Number.isFinite)
    const n=Number(input)
    if(!values.length)return 'No recorded sample.'
    if(!input.trim()||!Number.isFinite(n)||Math.abs(n)>999)return 'Enter a line between −999 and 999.'
    const step=c.stat==='pass'?25:['rush','yds'].includes(c.stat)?10:1
    const pivot=Math.max(2,Math.round(n/step))
    return `<p><b>Over ${n}</b> · ${values.filter(v=>v>n).length}/${values.length} above · ${values.filter(v=>v===n).length} tied</p>
      <div class="metrics">${[-1,0,1].map(i=>{
        const t=(pivot+i)*step
        return metric(t+'+',values.filter(v=>v>=t).length+' / '+values.length)
      }).join('')}</div><p>Over excludes the line. A plus sign includes it. Counts are past games, not probabilities or market quotes.</p>`
  }
  window.renderNFL=function renderNFL(root,d={}){
    const storage='scoutboard.nfl.'+d.season
    const games=[...(d.games||[])].sort((a,b)=>Date.parse(a.kick)-Date.parse(b.kick))
    const now=Date.now(),current=currentGame(games,d,now)
    let state=sessions.get(root)
    if(!state){
      let saved={}
      try{saved=JSON.parse(localStorage.getItem(storage))||{}}catch{}
      state={phase:saved.phase,week:saved.week,role:saved.role||'All',view:'games',filter:'All',team:'All',lines:new Map(),opened:new Set()}
      sessions.set(root,state)
    }
    const s=state,phase=['REG','POST'].includes(s.phase)?s.phase:current?.phase||'REG'
    const season=games.filter(g=>g.phase===phase)
    const weeks=[...new Set(season.map(g=>g.week))].sort((a,b)=>a-b)
    const week=weeks.find(w=>w===Number(s.week))??currentGame(season,d,now)?.week
    const slate=season.filter(g=>g.week===week)
    const role=['QB','RB','WR','TE'].includes(s.role)?s.role:'All'
    const records=Object.entries(d.records||{}).filter(([id,r])=>validRecord(r,id,d.season)).map(([,r])=>r).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))
    const byId=new Map(games.map(g=>[g.id,g]))
    const saved=records.filter(r=>r.phase===phase&&r.week===week)
    const find=g=>saved.find(r=>r.gameId===g.id)
    const first=saved[0]
    const gameStatus=g=>phaseOf(g,d,now)
    const name=t=>d.teams?.[t]||t
    const prevFocus=document.activeElement
    const focus=root.contains(prevFocus)?prevFocus.dataset.focus:null
    const selection=focus&&prevFocus.selectionStart!=null?[prevFocus.selectionStart,prevFocus.selectionEnd]:null
    const oldScroll=window.scrollY,stripScroll=root.querySelector('.ticker')?.scrollLeft||0
    root.querySelectorAll('details[data-panel]').forEach(el=>el.open?s.opened.add(el.dataset.panel):s.opened.delete(el.dataset.panel))
    const panel=(id,label,html)=>`<details data-panel="${esc(id)}" ${s.opened.has(id)?'open':''}><summary data-focus="${esc(id)}">${esc(label)}</summary>${html}</details>`
    const select=(id,label,opts,value)=>`<label>${esc(label)}<select data-focus="${id}">${opts.map(([v,t])=>`<option value="${esc(v)}" ${String(value)===String(v)?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`
    const button=(id,label,disabled=false)=>`<button ${id==='prev'?'aria-label="Previous week"':id==='next'?'aria-label="Next week"':''} data-action="${id}" data-focus="${id}" ${disabled?'disabled':''}>${label}</button>`
    const verified=g=>!g.timeTBD&&g.status==='final'&&Array.isArray(g.scores)&&g.scores.length===2&&g.scores.every(Number.isSafeInteger)
    const score=(g,i)=>verified(g)?g.scores[i]:''
    function status(g){
      const kind=gameStatus(g)
      return chip(({TBD:'Kickoff TBD',Stale:'Status stale',Unknown:'Status unknown',Verifying:'Final · verifying',Live:'● Live'})[kind]||kind,kind==='Live'?'live':'')
    }
    function grade(r,g){
      const result=outcome(g,r)
      const text=!matches(g,r)?'Schedule changed · pending':result!=='Ungraded'?labels[result]:
       g.status==='final'?'Stat pending':gameStatus(g)==='Verifying'?'Verifying result':gameStatus(g)==='Upcoming'?'Locked':'Pending'
      return chip(text,result)
    }
    function locked(r,g){
      const result=outcome(g,r)
      return `<div class="lead lock"><div class="row"><small>${first===r?'First saved pick this week':'Saved before kickoff'}</small>${grade(r,g)}</div>
       <h3>${esc(r.name)} <small>${esc(r.team)} · ${esc(r.pos)}</small></h3>
       <div class="row"><b>${esc(stat(r))} · Over ${num(r.line)}</b><strong>${result==='Void'?'Inactive':result==='Ungraded'?'Model '+num(r.x):'Actual '+num(r.value)}</strong></div>
       <small>Saved ${stamp(r.at)} · Original kickoff ${stamp(r.kick)} ET</small>
       <small>Availability screened ${stamp(r.injuryAt)} ET · Does not confirm participation.</small></div>`
    }
    function spotlight(g,a){
      const r=find(g)
      if(r&&matches(g,r))return r
      if(!reason(g,a,d,now))return a.pick
      return a.candidates?.find(x=>['pass','rush','rec','yds'].includes(x.stat)&&!x.reason?.includes('Interrupted')&&(!d.injury?.listed?.[x.id]||d.injury.listed[x.id]==='Active'))
    }
    const researchBtn=g=>`<button class="open" data-game="${esc(g.id)}" data-focus="explore${esc(g.id)}">Explore players <span aria-hidden="true">↗</span></button>`
    function lead(g,a){
      const r=find(g)
      if(r)return locked(r,g)
      if(phase==='REG'&&week===18)return ''
      if(['Final','Live','Verifying'].includes(gameStatus(g)))return '<small>No saved pick</small>'
      const why=reason(g,a,d,now),qualified=!why
      const c=spotlight(g,a)
      if(!c)return `<p>${esc(why||'No supported projection')}</p>`
      return `<div class="lead"><div class="row"><small>${qualified?'Candidate · not locked':'Research only'} · ${esc(c.pos)}</small><small>${num(c.n)} games</small></div>
        <div class="row"><div><h3>${esc(c.name)}</h3>${esc(stat(c))} ${qualified?'· Over '+num(c.line):''}</div><div class="number"><strong>${num(c.x)}</strong><small>Projection</small></div></div>
        <small>${esc(why||'Awaiting a saved record')} · Model ${stamp(d.asOf)} ET</small></div>`
    }
    const ordered=[...slate].sort((a,b)=>weight(a)-weight(b))
    function weight(g){return ({Live:0,Verifying:1,Upcoming:2,TBD:3,Stale:4,Unknown:4,Final:5})[gameStatus(g)]}
    const teams=[...new Set(slate.flatMap(g=>[g.home,g.away]))].sort()
    const filters=['All','Upcoming','Live','Final']
    function gamesView(){
      const visible=ordered.filter(g=>(s.team==='All'||[g.home,g.away].includes(s.team))&&
       (s.filter==='All'||s.filter===gameStatus(g)||s.filter==='Upcoming'&&g.timeTBD||s.filter==='Final'&&gameStatus(g)==='Verifying'))
      const groups=new Map()
      for(const g of visible){
        const k=g.timeTBD?'Time to be announced':day(g.kick)
        if(!groups.has(k))groups.set(k,[])
        groups.get(k).push(g)
      }
      return `<div class="browse">${select('team','Team',[['All','All teams'],...teams.map(t=>[t,t+' · '+name(t)])],s.team)}
       <div class="switch" aria-label="Game status" role="group">${filters.map(f=>`<button data-filter="${f}" data-focus="filter${f}" aria-pressed="${s.filter===f}">${f}</button>`).join('')}</div></div>`+
       ([...groups].map(([label,list])=>`<h2 class="day">${label}<span> · ${list.length} ${list.length===1?'game':'games'}</span></h2><div class="cards">${list.map(g=>{
        const a=d.analysis?.[g.id]||{}
        return `<article id="match-${g.id}" tabindex="-1"><div class="row">${status(g)}<small>${g.timeTBD?'':clock(g.kick)+' ET'}${['Live','Verifying','Stale'].includes(gameStatus(g))?' · Checked '+stamp(checked(g,d)):''}</small></div>
          ${[g.away,g.home].map((t,i)=>`<div class="team">${teamMark(t)}<b>${esc(t)}</b><span>${esc(name(t))}</span><strong>${score(g,i)}</strong></div>`).join('')}
          ${lead(g,a)}<div class="row actions">${researchBtn(g)}<small>${a.candidates?.length||0} projections</small></div>
          ${panel('form'+g.id,'Team form · per game',[g.away,g.home].map(t=>{
            const v=a.teams?.[t]||{}
            return `<h3>${teamMark(t)}${esc(t)} · ${num(v.n)} games</h3><div class="metrics four">${['pts','yards','allowedPts','allowedYards'].map((k,i)=>metric(['Points','Yards','Pts allowed','Yds allowed'][i],num(v[k]))).join('')}</div>`
          }).join(''))}</article>`
       }).join('')}</div>`).join('')||'<p>No matchups fit these filters.</p>'+button('clear','Clear filters'))
    }
    let lineKey,selected
    function research(){
      const game=ordered.find(g=>g.id===s.game)||ordered[0]
      s.game=game.id
      const a=d.analysis?.[game.id]||{},r=find(game)
      const pool=[...(a.candidates||[])]
      if(r&&matches(game,r)){
        const i=pool.findIndex(c=>key(c)===key(r))
        if(i>=0)pool.splice(i,1)
        pool.unshift(r)
      }
      const filtered=pool.filter(c=>role==='All'||role===c.pos)
      const players=[...new Map(filtered.map(c=>[c.id,c])).values()]
      const player=players.find(p=>p.id===s.player)||players[0]
      const options=filtered.filter(c=>c.id===player?.id)
      const c=options.find(c=>c.stat===s.stat)||options[0]
      const controls=`<div class="row">${button('back','← Games')}<small>Research filters only</small></div><div class="tools">${select('game','Matchup',ordered.map(g=>[g.id,fixture(g)]),game.id)}
        ${select('role','Research position',['All','QB','RB','WR','TE'].map(v=>[v,v]),role)}
        ${c?select('player','Player',players.map(p=>[p.id,p.name+' · '+p.team]),c.id)+select('stat','Stat',options.map(p=>[p.stat,stat(p)]),c.stat):''}</div>`
      if(!c)return controls+'<p>No supported projection for this selection. At least four prior appearances and sufficient recent volume are required. Try another role or game.</p>'
      selected=c;s.player=c.id;s.stat=c.stat
      lineKey=game.id+key(c)
      const line=s.lines.get(lineKey)??String(c.line??c.x)
      const opp=c.team===game.home?game.away:game.home
      const vol=['pass','passTD','cmp','att'].includes(c.stat)?'attempt':['car','rush'].includes(c.stat)?'carry':'target'
      const delta=Number.isFinite(c.actual)&&Number.isFinite(c.normal)?c.actual-c.normal:null
      const past=Date.parse(game.kick)<=now&&!game.timeTBD
      const roleName=({QB:'quarterbacks',RB:'running backs',WR:'wide receivers',TE:'tight ends'})[c.pos]||c.pos
      const designation=d.injury?.listed?.[c.id]
      return controls+`<div class="cards research"><div><article>
        <div class="row">${status(game)}${chip(r===c?'Saved projection':past?'Retrospective estimate':'Research only')}</div>
        <h2>${teamMark(c.team)}${esc(c.name)}</h2><small>${esc(c.team)} · ${esc(c.pos)} vs ${esc(opp)} · ${esc(stat(c))}</small>
        <div class="metrics">${metric('Projection',num(c.x))+metric('Last 3',num(c.base))+metric('Season',num(c.season))}</div>
        <small>Same team and role · ${num(c.n)} recorded appearances</small><small>Model cutoff · ${stamp(r===c?r.cut:d.asOf)} ET</small>
        ${bars(c)}<small>Oldest to latest · recent 3 in orange · negatives in pink</small>
        <p>${num(c.volume)} ${vol==='carry'?'carries':vol+'s'} projected${c.stat===({attempt:'att',carry:'car',target:'tgt'})[vol]?'':' · '+num(c.rate)+' per '+vol} · ${num(c.adjusted*100)}% matchup adjustment</p>
        <small>${r===c?'Saved '+stamp(r.at)+' ET · Availability screened '+stamp(r.injuryAt)+' ET. Participation unconfirmed.':past?'Retrospective model estimate · never locked or graded.':game.timeTBD?'No confirmed kickoff.':esc(reason(game,a,d,now)||'No lock on this projection.')}</small>
        ${!past?`<p>Report · ${!d.injury?.listed?'Unavailable':esc(designation||'Not listed')} · ${age(d.injury?.at,now,6)?'availability unconfirmed':'stale or unknown'}</p>`:''}
        </article></div><div><article><h3>Line explorer</h3>
        <label>${esc(stat(c))} · your line<input data-focus="line" inputmode="decimal" autocomplete="off" value="${esc(line)}"></label>
        <div aria-live="polite" data-counts>${explore(c,line)}</div></article>
        <article><h3>${teamMark(opp)}${esc(opp)} defense</h3><p>${esc(stat(c))} per game · all ${esc(roleName)} combined, up to six games</p>
        <div class="metrics two">${metric('Allowed',num(c.allowed))+metric('League average',num(c.league))}</div>
        <p>Individual opposing ${esc(roleName)} · ${esc(stat(c))} vs their own pregame averages · ${num(c.sample)} comparisons</p>
        <div class="metrics">${metric('Actual',num(c.actual))+metric('Prior avg',num(c.normal))+metric('Difference',delta===null?'—':(delta>0?'+':'')+num(delta))}</div>
        <small>${esc(c.reason)}</small></article></div></div>`
    }
    function reports(){
      const totals=list=>`<div class="metrics results">${Object.keys(labels).map(k=>metric(labels[k],list.filter(r=>outcome(byId.get(r.gameId),r)===k).length)).join('')}</div>`
      const entries=list=>list.slice().reverse().map(r=>`<article><b>${esc(fixture(r))} · ${roundName(r.phase,r.week)}</b>${locked(r,byId.get(r.gameId))}</article>`).join('')
      return `<h2>Saved picks</h2>${records.length?`<h3>Selected week · ${saved.length}</h3>${saved.length?totals(saved)+'<div class="cards">'+entries(saved)+'</div>':'<p>No saved picks in this round.</p>'}
        <h3>Full season · ${records.length}</h3>${totals(records)}
        ${panel('archive','All saved picks','<div class="cards">'+entries(records)+'</div>')}`:'<p>No pre-kick picks saved yet. Research estimates never count toward results.</p>'}
        <article><h2>Historical replay</h2><p>Mean absolute error in stat units. Lower is better. Compared with the last three and season averages for the same team and role. Separate from saved results.</p>
        <div class="replay"><b>Stat</b><b>Games¹</b><b>Model</b><b>Last 3</b><b>Season</b>
        ${(d.backtest||[]).map(t=>`<span>${esc(stat(t))}</span><span>${t.n}</span><strong>${num(t.mae)}</strong><span>${num(t.recent)}</span><span>${num(t.season)}</span>`).join('')}</div>
        <small>¹ Player-game observations with recorded stats. Replay uses prior rounds and corrected historical totals.</small></article>`
    }
    const views=['games','research','reports'],idx=weeks.indexOf(week)
    const live=slate.filter(g=>gameStatus(g)==='Live').length
    const heading=week?roundName(phase,week):'Postseason'
    const gamesWithScores=slate.filter(verified)
    const highlights=[...ordered.filter(g=>gameStatus(g)==='Live'),...gamesWithScores.slice().reverse(),...ordered.filter(g=>gameStatus(g)==='Upcoming')]
    root.innerHTML=`<div class="mast"><div class="row"><div><small>NFL · ${esc(d.season)} / Eastern time</small><h1>${heading}</h1></div>
      <div class="steps">${button('prev','<span aria-hidden="true">‹</span>',idx<=0)}${button('today','This week')}${button('next','<span aria-hidden="true">›</span>',idx<0||idx===weeks.length-1)}</div></div>
      <div class="row controls">${select('phase','Season stage',[['REG','Regular season'],['POST','Postseason']],phase)}
       ${week?select('week','Week',weeks.map(w=>[w,roundName(phase,w)]),week):''}
       <small>${slate.length} games · ${live} live · ${gamesWithScores.length} final · ${saved.length} saved</small></div>
      </div>
      ${highlights.length?`<div class="ticker" role="group" aria-label="Game shortcuts">${highlights.map(g=>`<button data-strip="${g.id}" data-focus="strip${g.id}"><small>${verified(g)?'Final':gameStatus(g)==='Live'?'● Live':stamp(g.kick)}</small><span>${teamMark(g.away)}${esc(g.away)} ${score(g,0)} <em>@</em> ${teamMark(g.home)}${esc(g.home)} ${score(g,1)}</span></button>`).join('')}</div>`:''}
      <div class="views" role="group" aria-label="Football views">${views.map(v=>`<button data-view="${v}" data-focus="${v}" aria-pressed="${s.view===v}">${v[0].toUpperCase()+v.slice(1)}</button>`).join('')}</div>
      <div class="trust">${panel('trust','Data checks · '+stamp(d.checked)+' ET'+(age(d.checked,now,.5)?'':' · delayed'),
        `<div class="metrics four">${metric('Model build',stamp(d.asOf)+(age(d.asOf,now,24)?'':' · stale'))+metric('Verified through kickoff',stamp(d.boxAsOf))+metric('Status check',stamp(d.checked))+metric('Injury report',stamp(d.injury?.at)+(age(d.injury?.at,now,6)?'':' · stale'))}</div>
        <p>${games.filter(verified).length} verified games · all times ET. Each game has its own status check. Injury reports screen availability without changing projections. A missing designation does not mean healthy.</p>`)}</div>
      ${phase==='REG'&&week===18?'<p class="banner">Week 18 · Teams may rest starters. Research only, no new locks.</p>':''}
      <div id="nf-content" tabindex="-1">${s.view==='reports'?reports():!slate.length?'<p>Postseason matchups appear when opponents are confirmed.</p>':s.view==='research'?research():gamesView()}</div>`
    function reset(){
      s.team='All';s.filter='All';s.game=s.player=s.stat=null
    }
    function paint(target){
      try{localStorage.setItem(storage,JSON.stringify({phase:s.phase,week:s.week,role:s.role}))}catch{}
      renderNFL(root,d)
      if(target){
        const el=root.querySelector(target)
        el?.focus({preventScroll:true});el?.scrollIntoView({block:'start'})
      }
    }
    root.onclick=e=>{
      const b=e.target.closest('button')
      if(!b)return
      const t=b.dataset
      if(t.view)s.view=t.view
      if(t.filter)s.filter=t.filter
      if(t.action==='back'){
        s.view='games'
        return paint('#match-'+s.game)
      }
      if(t.action){
        reset()
        if(t.action==='today'){s.phase=s.week=null}
        if(['prev','next'].includes(t.action)){s.phase=phase;s.week=weeks[idx+(t.action==='next'?1:-1)]}
      }
      if(t.game){
        const g=byId.get(t.game),c=spotlight(g,d.analysis?.[t.game]||{})
        s.game=t.game;s.player=c?.id;s.stat=c?.stat;s.role='All';s.view='research'
        return paint('#nf-content')
      }
      if(t.strip){
        s.view='games';s.team='All';s.filter='All'
        return paint('#match-'+t.strip)
      }
      paint()
    }
    root.onchange=e=>{
      if(e.target.tagName!=='SELECT')return
      const k=e.target.dataset.focus
      if(k==='phase'||k==='week'){
        reset();s.phase=phase;s.week=null
      }
      if(k==='game'||k==='role')s.player=s.stat=null
      if(k==='player')s.stat=null
      s[k]=e.target.value
      paint()
    }
    root.oninput=e=>{
      if(e.target.dataset.focus!=='line'||!selected)return
      s.lines.set(lineKey,e.target.value)
      root.querySelector('[data-counts]').innerHTML=explore(selected,e.target.value)
    }
    const strip=root.querySelector('.ticker')
    if(strip)strip.scrollLeft=stripScroll
    if(focus){
      const el=[...root.querySelectorAll('[data-focus]')].find(n=>n.dataset.focus===focus)
      el?.focus({preventScroll:true})
      if(selection)el?.setSelectionRange(...selection)
    }
    window.scrollTo(0,oldScroll)
  }
})()

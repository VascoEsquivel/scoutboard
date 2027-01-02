/* Scoutboard NFL • no requests or grading in the view. */
;(function () {
  'use strict'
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
  const phaseName = phase => phase === 'POST' ? 'Postseason' : 'Regular season'
  function explorer(c, line) {
    const values = (c.values || []).filter(Number.isFinite)
    if (!values.length) return '<p>No comparable game log.</p>'
    if (line.trim()==='' || !Number.isFinite(Number(line))) return '<p>Enter a numeric line.</p>'
    const over = values.filter(x => x > Number(line)).length
    const pushes = values.filter(x => x === Number(line)).length
    const step = c.stat==='pass' ? 25 : ['rush','yds'].includes(c.stat) ? 10 : 1
    const center = Math.max(2,Math.round(Number(line)/step))
    return '<p>Strictly over · <b>'+over+'/'+values.length+'</b> games · '+pushes+' tied</p><div class="nf-grid">'+
      [-1,0,1].map(i => {
        const t = (center+i)*step
        const count = values.filter(v => v >= t).length
        return metric(t+' or more',count+'/'+values.length)
      }).join('')+'</div><small>Historical counts only · model ladder, no market quotes or forecast odds</small>'
  }

  window.renderNFL = function renderNFL(root, data={}) {
    const games = [...(data.games || [])].sort((a,b)=>Number(!!a.timeTBD)-Number(!!b.timeTBD)||Date.parse(a.kick)-Date.parse(b.kick))
    const storage = 'scoutboard.nfl.'+data.season
    let state = sessions.get(root)
    if (!state || state.storage!==storage) {
      let saved
      try { saved = JSON.parse(localStorage.getItem(storage)) } catch {}
      state = {storage, filters:saved || {}, lines:new Map(), choices:new Map(), opened:new Set()}
      sessions.set(root,state)
    }
    const {filters,lines,choices,opened} = state
    const focused = root.contains(document.activeElement) ? document.activeElement.dataset.focus : null
    const selection = focused && document.activeElement.selectionStart != null ?
      [document.activeElement.selectionStart,document.activeElement.selectionEnd] : null
    root.querySelectorAll('details[data-panel]').forEach(d=>d.open ? opened.add(d.dataset.panel) : opened.delete(d.dataset.panel))
    const panel = (id,title,html) => '<details data-panel="'+esc(id)+'" '+(opened.has(id)?'open':'')+'><summary data-focus="'+esc(id)+'">'+esc(title)+'</summary>'+html+'</details>'
    const select = (field,label,options,value) => '<label>'+esc(label)+'<select data-focus="'+esc(field)+'">'+options.map(([v,name])=>
      '<option value="'+esc(v)+'" '+(String(v)===String(value)?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>'
    const next = games.find(g=>g.status==='live') || games.find(g=>g.status!=='final') || games.at(-1)
    const phase = ['REG','POST'].includes(filters.phase) ? filters.phase : next?.phase || 'REG'
    const season = games.filter(g=>g.phase===phase)
    const weeks = [...new Set(season.map(g=>g.week))].sort((a,b)=>a-b)
    const week = weeks.find(w=>w===Number(filters.week)) ?? season.find(g=>g.status==='live')?.week ?? season.find(g=>g.status!=='final')?.week ?? weeks.at(-1)
    const role = ['QB','RB','WR','TE'].includes(filters.role) ? filters.role : 'All'
    if(week!=null) Object.assign(filters,{phase,week,role})
    const slate = season.filter(g=>g.week===week)
    const fresh = v => Date.now()-Date.parse(v) < 30*60000 && Date.now()>=Date.parse(v)-60000
    const current = fresh(data.checked)
    const injuryFresh = data.injury?.listed && Date.now()-Date.parse(data.injury.at)<6*3600000 && Date.parse(data.injury.at)<=Date.now()
    function record(g) {
      const r = data.records?.[g.id]
      return !g.timeTBD && r?.gameId===g.id && [g.home,g.away].includes(r.team) && r.id &&
        Date.parse(r.cut)<=Date.parse(r.at) && ['away','home','week','phase'].every(k=>r[k]==null || r[k]===g[k]) &&
        Date.parse(r.kick)===Date.parse(g.kick) && Date.parse(r.at)<Date.parse(g.kick) && Number.isFinite(r.line) ? r : null
    }
    function grade(g,r) {
      return g.status==='final' && (r.result==='Void'||Number.isFinite(r.value)) && Object.hasOwn(labels,r.result) ? r.result : 'Ungraded'
    }
    function status(g) {
      if(g.timeTBD) return chip('Kickoff TBD')
      if(g.status==='final') return chip('Final')
      if(g.status==='checking'&&current) return chip('Final · verifying','nf-warn')
      if(g.status==='scheduled' && Date.parse(g.kick)>Date.now()) return chip('Scheduled')
      return current && g.status==='live' ? chip('● Live','nf-good') : chip(current?'Awaiting status':'Status stale','nf-warn')
    }
    function pick(g,a) {
      const r = record(g)
      const pregame = g.status==='scheduled' && Date.parse(g.kick)>Date.now()
      const hold = g.timeTBD ? 'Waiting for confirmed kickoff.' :
        !pregame ? 'No verified pre-kick record.' :
        phase==='REG' && week===18 ? 'Week 18 · rest risk.' :
        !injuryFresh ? 'Injury report unavailable or stale.' :
        Date.parse(g.kick)-Date.parse(data.injury.at)>6*3600000 ? 'Recheck inside six hours of kickoff.' :
        a.pick && Object.hasOwn(data.injury.listed,a.pick.id) && !/^active$/i.test(data.injury.listed[a.pick.id]) ? 'Player availability uncertain.' : ''
      const c = r || (!hold && a.pick)
      if (!c || !Number.isFinite(c.line)) return '<div class="nf-pick">'+chip(g.timeTBD?'On hold':pregame?'Pass':'No locked pick')+
        '<p>'+esc(hold || a.reason || 'Insufficient pregame evidence.')+'</p></div>'
      const result = r && grade(g,r)
      const badge = r ? chip(labels[result],result==='Win'?'nf-good':result==='Loss'?'nf-bad':'nf-warn') : chip('Model preview')
      return '<div class="nf-pick"><div class="nf-row"><small>'+esc(c.team+' · '+c.pos)+(r?' · Locked':' · Unlocked')+'</small>'+badge+
        '</div><h4>'+esc(c.name)+'</h4><div class="nf-row"><b>'+esc(stat(c))+' · Over '+num(c.line)+'</b><span>'+
        (r && !['Ungraded','Void'].includes(result)?'Actual <b>'+num(r.value)+'</b>':'Model '+num(c.x))+'</span></div>'+
        (r ? '<small>Saved '+stamp(r.at)+' · through '+stamp(r.cut)+' · '+esc(r.version)+'</small>':'')+'</div>'
    }
    const featured=slate.find(record)
    const active = new Map()
    function projections(g,a) {
      const pool = [...(a.candidates || [])]
      const locked = record(g)
      if(locked) {
        const idx = pool.findIndex(c=>key(c)===key(locked))
        if(idx>=0) pool.splice(idx,1)
        pool.unshift(locked)
      }
      const options = pool.filter(c=>role==='All'||c.pos===role)
      if(!options.length) return '<p>No '+(role==='All'?'':role+' ')+'projections available.</p>'
      const c = options.find(c=>key(c)===choices.get(g.id)) || options.find(c=>a.pick && key(c)===key(a.pick)) || options[0]
      const id = g.id+key(c)
      active.set(g.id,{id,c})
      const line = lines.get(id) ?? String(c.line ?? (Number.isFinite(c.x)?c.x:''))
      const opponent = c.team===g.home ? g.away : g.home
      const listed = g.status==='scheduled'?data.injury?.listed?.[c.id]:null
      return select('player'+g.id,'Player & stat',options.map(o=>[key(o),o.team+' · '+o.name+' · '+stat(o)+' · '+num(o.x)]),key(c))+
        '<p>'+esc(c.pos)+' · '+esc(stat(c))+' · '+num(c.n)+' games'+(c===locked?' · Locked snapshot':'')+'</p>'+
        '<div class="nf-grid">'+metric('Projection',num(c.x))+metric('Last 3',num(c.base))+metric('Season',num(c.season))+
        metric(['att','cmp','pass','passTD'].includes(c.stat)?'Attempts':['rush','car'].includes(c.stat)?'Carries':'Targets',num(c.volume))+metric('Per opportunity',num(c.rate))+metric('Matchup',Number.isFinite(c.adjusted)?num(c.adjusted*100)+'%':'—')+'</div>'+
        '<p><b>'+esc(opponent)+' vs '+esc(c.pos)+'</b> · position totals per game · up to 6 games</p><div class="nf-grid">'+metric('Allowed',num(c.allowed))+metric('League',num(c.league))+'</div>'+
        '<p>Opposing players · '+num(c.sample)+' samples</p><div class="nf-grid">'+metric('Actual',num(c.actual))+metric('Pregame norm',num(c.normal))+'</div>'+
        '<p>'+esc(c.reason)+'</p><small>Recorded range '+num(Math.min(...c.values))+' to '+num(Math.max(...c.values))+' · '+num(c.n)+' games</small><small>'+esc(g.status==='scheduled'?'Report · '+(listed || (injuryFresh?'Not listed, availability unconfirmed':'Unknown')):'Historical projection · no archived injury inputs')+'</small>'+
        '<label>Explore a line · '+esc(stat(c))+'<input type="text" inputmode="decimal" autocomplete="off" data-focus="line'+esc(g.id)+'" value="'+esc(line)+'"></label>'+
        '<div aria-live="polite" data-counts>'+explorer(c,line)+'</div>'
    }
    function preview(g,a){
      if(record(g)||g.timeTBD||g.status!=='scheduled'||Date.parse(g.kick)<=Date.now()||week===18&&phase==='REG')return ''
      const c=a.candidates?.find(p=>['pass','rush','yds','rec'].includes(p.stat)&&
        (role==='All'||p.pos===role)&&!p.reason.includes('Interrupted')&&
        (!data.injury?.listed?.[p.id]||data.injury.listed[p.id]==='Active'))
      if(!c)return ''
      const high=Math.max(...c.values,1)
      return '<div class="nf-scout"><small>Projection only · '+esc(c.pos)+' · '+esc(c.team)+'</small>'+
        '<div class="nf-row"><b>'+esc(c.name)+'</b><strong>'+num(c.x)+'</strong></div>'+
        '<div class="nf-row"><small>'+esc(stat(c))+'</small><small>Last 3 avg '+num(c.base)+'</small></div>'+
        '<div class="nf-bars" aria-hidden="true">'+c.values.map(v=>'<i style="height:'+Math.max(2,Math.round(28*v/high))+'px"></i>').join('')+'</div>'+
        '<small>'+num(c.n)+' games · oldest to newest</small></div>'
    }
    function card(g) {
      const a = data.analysis?.[g.id] || {}
      const teams = [g.away,g.home].map(code=>{
        const t = a.teams?.[code] || {}
        return '<p><b>'+esc(data.teams?.[code] || code)+'</b> · '+num(t.n)+' games</p><div class="nf-grid">'+
          metric('Points',num(t.pts))+metric('Yards',num(t.yards))+metric('Pts allowed',num(t.allowedPts))+metric('Yds allowed',num(t.allowedYards))+'</div>'
      }).join('')
      return '<article>'+(g===featured?'<div class="nf-feature">Pick of the week · first locked matchup</div>':'')+'<div class="nf-row"><h3>'+esc(fixture(g))+'</h3>'+status(g)+'</div>'+
        '<small>'+esc(g.timeTBD?'Date and time pending':clock(g.kick)+' ET')+(g.status==='final'&&g.scores?' · '+esc(g.away)+' '+num(g.scores[0])+' – '+esc(g.home)+' '+num(g.scores[1]):'')+'</small>'+preview(g,a)+pick(g,a)+
        panel('why'+g.id,'Projections & line explorer',projections(g,a))+panel('form'+g.id,'Team form · per game',teams)+'</article>'
    }
    const groups = new Map()
    for(const g of slate) {
      const d = g.timeTBD?'Kickoff TBD':day(g.kick)
      if(!groups.has(d)) groups.set(d,[])
      groups.get(d).push(g)
    }
    const records = games.filter(record).reverse()
    const report = records.map(g=>{
      const r = record(g)
      const result = grade(g,r)
      return '<div class="nf-result"><small>'+esc(day(g.kick)+' · '+fixture(g))+'</small><div class="nf-row"><b>'+esc(r.name)+'</b>'+chip(labels[result],result==='Win'?'nf-good':result==='Loss'?'nf-bad':'')+'</div>'+
        esc(stat(r))+' · Over '+num(r.line)+(!['Ungraded','Void'].includes(result)?' · Actual '+num(r.value):'')+'</div>'
    }).join('')
    const replay = (data.backtest || []).map(t=>'<p><b>'+esc(stat(t))+'</b> · '+num(t.n)+' samples</p><div class="nf-grid">'+metric('Model',num(t.mae))+metric('Recent',num(t.recent))+metric('Season',num(t.season))+'</div>').join('')
    root.innerHTML = '<div class="nf-hero"><small>NFL / '+esc(data.season)+' · Eastern time</small><div class="nf-row"><h2>'+phaseName(phase)+(week?' · W'+week:'')+'</h2>'+chip(slate.length+' games · '+slate.filter(record).length+' locked','nf-good')+'</div>'+
      '<p>Model '+stamp(data.asOf)+' · Latest verified kickoff '+stamp(data.boxAsOf)+'</p><small>Status check '+stamp(data.checked)+(current?'':' (stale or unavailable)')+' · Injuries '+stamp(data.injury?.at)+(injuryFresh?'':' (stale or unavailable)')+'</small></div>'+
      '<div class="nf-controls">'+select('phase','Season stage',['REG','POST'].map(p=>[p,phaseName(p)]),phase)+
      (weeks.length?select('week','Week',weeks.map(w=>[w,'Week '+w]),week):'')+
      select('role','Explorer position',['All','QB','RB','WR','TE'].map(r=>[r,r]),role)+'</div>'+
      (slate.length&&!featured?'<p class="nf-note">No pick locked this week. Picks require stable volume, matchup support and a recent availability check within six hours of kickoff.</p>':'')+
      (week===18 && phase==='REG'?'<p>Week 18 · Rest and role changes can affect projections.</p>':'')+
      ([...groups].sort((a,b)=>Number(a[1].every(g=>g.status==='final'))-Number(b[1].every(g=>g.status==='final'))).map(([d,list])=>'<h2 class="nf-day">'+esc(d)+'</h2><div class="nf-cards">'+list.map(card).join('')+'</div>').join('') ||
      '<p>'+(phase==='POST'?'Postseason games appear once opponents are confirmed.':'No confirmed games available.')+'</p>')+
      '<section><h2>Prop report · '+esc(data.season)+'</h2><p>Original pre-kick picks only · '+records.length+' saved</p><div class="nf-grid">'+
      Object.keys(labels).map(k=>metric(labels[k],records.filter(g=>grade(g,record(g))===k).length)).join('')+'</div>'+
      (report?panel('archive','Saved picks & results',report):'')+
      panel('tests','Historical replay · MAE','<p>Weekly walk-forward test · recent means last three recorded games. Mean absolute error in stat units. Lower is better. Separate from saved picks.</p>'+(replay || '<p>No replay available.</p>'))+'</section>'
    root.onchange = e=>{
      const {focus} = e.target.dataset
      if(e.target.tagName!=='SELECT') return
      if(focus.startsWith('player')) choices.set(focus.slice(6),e.target.value)
      else {
        Object.assign(filters,{phase,week,role}, {[focus]:e.target.value})
        if(focus==='phase') delete filters.week
        try {localStorage.setItem(storage,JSON.stringify(filters))} catch {}
      }
      renderNFL(root,data)
    }
    root.oninput = e=>{
      const item = active.get(e.target.dataset.focus?.slice(4))
      if(!item || e.target.tagName!=='INPUT') return
      choices.set(e.target.dataset.focus.slice(4),key(item.c))
      lines.set(item.id,e.target.value)
      e.target.closest('details').querySelector('[data-counts]').innerHTML=explorer(item.c,e.target.value)
    }
    if(focused) {
      const el = [...root.querySelectorAll('[data-focus]')].find(n=>n.dataset.focus===focused)
      el?.focus({preventScroll:true})
      if(selection) el?.setSelectionRange(...selection)
    }
  }
})()

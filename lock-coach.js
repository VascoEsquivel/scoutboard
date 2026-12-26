// A single starting slot in Sleeper Lock-In. Scores come only from the form.
// A future decision sees that game's outcome, never the following game's.
function lockPlan(bank, games, target = null) {
  const worth = x => target === null ? x : Number(x >= target);
  const pick = (a, b) => Math.abs(a - b) < 1e-10 ? 'Even' : a > b ? 'Lock' : 'Wait';
  const validPct = n => Number.isFinite(n) && n >= 0 && n <= 100;
  if (!Number.isFinite(bank) || (target !== null && !Number.isFinite(target))) {
    throw new RangeError('Enter a completed score and, in win mode, the minimum winning score.');
  }
  const now = worth(bank), steps = [];
  let wait = null;
  for (let i = games.length - 1; i >= 0; i--) {
    const {low, high, highPct, dnp} = games[i];
    if (!validPct(dnp) || !validPct(highPct)) throw new RangeError('Use percentages from 0 to 100.');
    if (dnp < 100 && (!Number.isFinite(low) || !Number.isFinite(high) || low > high)) {
      throw new RangeError('Enter an FP estimate for each game. High FP must be at least as large as low FP.');
    }
    // A missed game cannot be locked. Only a final DNP ends the week at zero.
    const final = wait === null;
    const outcomes = [];
    let value = 0;
    function branch(score, probability) {
      if (probability <= 0) return;
      const missed = score === null, earned = worth(missed ? 0 : score);
      const action = final ? 'Count' : missed ? 'Wait' : pick(earned, wait);
      value += probability * (final ? earned : missed ? wait : Math.max(earned, wait));
      outcomes.push({score, probability, action});
    }
    const active = 1 - dnp / 100;
    const upper = high === low ? 0 : highPct / 100;
    branch(low, active * (1 - upper));
    branch(high, active * upper);
    branch(null, dnp / 100);
    steps.unshift({outcomes, value});
    wait = value;
  }
  return {now, wait, steps, action: wait === null ? 'Final' : pick(now, wait)};
}

// These are ET schedule labels. Calendar arithmetic in UTC avoids DST shifts.
function lockWeek(schedule, date, team) {
  const start = new Date(date + 'T00:00:00Z');
  const today = (start.getUTCDay() + 6) % 7;
  start.setUTCDate(start.getUTCDate() - today);
  const days = Array.from({length: 7}, (_, i) => {
    const d = new Date(+start + i * 86400000);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', {weekday:'short', month:'short', day:'numeric', timeZone:'UTC'});
    const slate = schedule[key];
    const game = Array.isArray(slate) && slate.find(([away, home]) => team && (away === team || home === team));
    const matchup = game ? (game[0] === team ? '@ ' + game[1] : 'vs ' + game[0]) : '';
    return {i, label, known: Array.isArray(slate), matchup, tip: game?.[2] || ''};
  });
  const last = days.findLastIndex(day => day.i <= today && day.matchup);
  const later = days.slice(last + 1);
  return {days, today, last, missing:later.filter(day => !day.known), remaining:later.filter(day => day.matchup)};
}

function createLockCoach(host, data) {
  const esc = val => String(val).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const teams = [...new Set(Object.values(data.games).flat().filter(Array.isArray).flatMap(g => g.slice(0,2)))].sort();
  const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const names = {low:'Low FP', high:'High FP', highPct:'High %', dnp:'DNP %'};
  const num = x => x === '' ? NaN : Number(x);
  const fmt = x => String(+x.toFixed(2));
  const pct = x => x > 0 && x < .0001 ? '&lt;0.01%' : x < 1 - 1e-12 && x > .9999 ? '&gt;99.99%' : fmt(100*x) + '%';
  let date, players = [], draft, sample, week, rows, warning;
  const state = () => sample || draft;
  const scenario = (source, day) => ({
    source, day, picked:[], none:false, bank:'', goal:'fp', target:'', started:false, eligible:false,
    estimates:weekdays.map(() => ({low:'', high:'', highPct:'50', dnp:'0'}))
  });
  function example() {
    const s = scenario('example', 2);
    Object.assign(s, {picked:[4,6], bank:'35', target:'34', started:true, eligible:true});
    Object.assign(s.estimates[4], {low:'24', high:'44'});
    Object.assign(s.estimates[6], {low:'36', dnp:'20'});
    return s;
  }
  function choose(source, day) {
    const team = source === 'manual' ? null : players[+source]?.team || source;
    week = lockWeek(data.games, date, team);
    draft = scenario(source, day ?? (team ? week.last : week.today));
  }
  function render(nextDate, roster = []) {
    const prior = players[+draft?.source];
    players = roster.map(({id,name,team,pos}) => ({id,name,team,pos}));
    const index = prior ? players.findIndex(p => p.id === prior.id && p.name === prior.name && p.team === prior.team) : -1;
    if (date !== nextDate || (prior && index === -1)) {
      date = nextDate;
      sample = null;
      choose(index >= 0 ? String(index) : !prior && draft ? draft.source : players.length ? '0' : 'manual');
    } else if (prior) draft.source = String(index);
    paint();
  }
  const button = (key, label, active) => `<button type="button" data-lc="${key}"${active === undefined ? '' : ' aria-pressed="'+active+'"'}>${label}</button>`;
  const field = (key, title, value, label = title, percent = false) => `<label>${title}<input type="number" step="any" autocomplete="off"
    data-lc="${key}" aria-label="${esc(label)}" value="${esc(value)}" ${percent ? 'min="0" max="100"' : ''}></label>`;
  const check = (key, label) => `<label class="lc-check"><input type="checkbox" data-lc="${key}" ${state()[key] ? 'checked' : ''}>${label}</label>`;
  const option = (value, name, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(name)}</option>`;
  function selector(s) {
    const roster = players.map((p,i) => option(i, `${p.name} · ${p.team} / ${p.pos}`, s.source === String(i))).join('');
    return `<label>Player or schedule<select data-lc="source">
      ${option('manual','Manual scenario',s.source === 'manual')}
      ${roster ? '<optgroup label="Fantasy roster">'+roster+'</optgroup>' : ''}
      <optgroup label="NBA team">${teams.map(t => option(t,t,t===s.source)).join('')}</optgroup></select></label>`;
  }
  function dayPicker(s) {
    return `<label>Completed game<select data-lc="day">${week.days.map(d => option(d.i,d.label,s.day===d.i)).join('')}</select></label>`;
  }
  function fixture(d) {
    return esc(d.label) + (d.matchup ? ' ' + esc(d.matchup) : '');
  }
  function future(s) {
    const manual = s.source === 'manual';
    const chips = manual && s.day < 6 ? `<div role="group" class="lc-days" aria-label="All remaining game days">
      ${week.days.slice(s.day+1).map(d => button('toggle'+d.i,weekdays[d.i],s.picked.includes(d.i))).join('')}
      ${button('none','None',s.none)}</div>` : '';
    const inputs = rows.map(d => `<div class="lc-row"><strong>${fixture(d)}${d.tip ? '<small>'+esc(d.tip)+' ET</small>' : ''}</strong>
      ${Object.entries(names).map(([k,name]) => field(k+d.i,name,s.estimates[d.i][k],d.label+' '+name,k==='highPct'||k==='dnp')).join('')}</div>`).join('');
    return `<div class="lc-block"><h2>${chips ? 'Select all remaining game days' : 'Remaining games'}</h2>
      ${chips}${rows.length ? `<p>Enter one estimate in Low FP or add a high score. High % applies if the player plays. DNP % is the chance they sit.</p>${inputs}` :
        '<p>'+(chips && !s.none ? 'Include every game through Sunday, even if the player may sit.' : 'No games left this week.')+'</p>'}</div>`;
  }
  function paint(focus) {
    const s = state(), manual = s.source === 'manual';
    const days = sample ? weekdays.map((label,i) => ({label,i})) : week.days;
    const completed = days[s.day];
    rows = sample || manual ? days.filter(d => s.picked.includes(d.i)) : week.remaining;
    warning = '';
    if (!completed) warning = 'No listed game for this team from Monday through the selected date. Choose another date or enter the full scenario manually.';
    else if (!sample && !manual && week.missing.length) warning = 'Schedule missing for ' + week.missing.map(d => d.label).join(', ') + '. Enter all remaining games manually.';
    const next = rows[0];
    const deadline = next && !warning ? 'Decide before '+fixture(next)+(next.tip ? ' at '+esc(next.tip)+' ET' : ' tip')+'.' : '';
    const title = sample ? 'Hypothetical week' : days[0].label+' – '+days[6].label+' ET';
    const context = sample ? 'Invented scores for one eligible starter. Try both goals.' :
      'Use your player’s fantasy points (FP). Matchup averages cover all opposing guards, forwards or centers.';
    host.innerHTML = `<div class="lc-head">
      <div><strong>${title}</strong><p>${context}</p></div>
      ${button('example',sample ? 'Back to my scenario' : 'Try the 35 FP example')}</div>
      <div class="lc-grid"><section class="lc-panel" aria-label="Game inputs">
      <div class="lc-block"><h2>Score in hand</h2>
      <div class="lc-inputs">${sample ? '' : selector(s)}
        ${manual ? dayPicker(s) : completed ? '<div><span>Latest game</span><b>'+fixture(completed)+'</b></div>' : ''}
        ${completed ? field('bank','Final FP',s.bank) : ''}</div>
      ${!sample && !manual && completed ? '<p>Use the latest game through the selected date. If it hasn’t finished, choose an earlier date above.</p>' : ''}
      ${warning ? '<p class="lc-alert">'+esc(warning)+'</p>' : `
        ${sample ? '' : check('started','Played and finished as my fantasy starter, in the lineup before tip.') +
          check('eligible','Still eligible in Sleeper. No lock yet and the next game hasn’t started.')}
        <p class="lc-time">${deadline} ${sample ? '' : 'Verify times and postponements in Sleeper.'}</p>`}
      </div>${warning ? '' : future(s)}</section>
      <aside class="lc-panel lc-side" aria-label="Lock or wait">
        <div class="lc-block"><span class="lc-tag">Decision goal</span>
        <div class="lc-goals" role="group" aria-label="Decision goal">${button('fp','Expected FP',s.goal==='fp')}${button('win','Chance to win',s.goal==='win')}</div>
        ${s.goal==='win' ? field('target','Minimum FP to win',s.target)+'<p>Meeting this score wins. All other scores are assumed fixed.</p>' : ''}
        <div data-lc="result" role="status" aria-live="polite" aria-atomic="true">${result()}</div></div>
      </aside></div>
      <details class="lc-rules"><summary>How Lock-In and this calculation work</summary>
      <p>One game counts per player from Monday through Sunday. Start the player before tip. After the game you can move them between starting slots until you lock. Locking is permanent and fixes their slot.</p>
      <p>Passing gives up the score when the next game starts. With no lock, the team’s last game counts, even a zero if the player sits. An earlier score never comes back.</p>
      <p>We assume independent games, one starting spot, no substitutes and another decision after each game. Starting with the final game, we weigh each possible result by its probability. At each earlier game, we compare the score with the value of waiting. A missed game can’t be locked.</p>
      <p>Timing comes from the saved schedule or your scenario. We can’t verify live results, injuries or league settings. Entries reset on a date or player change and on reload. No lineup moves are sent.</p>
      <p><a href="https://support.sleeper.com/en/articles/6522833-lock-in-mode-details" target="_blank" rel="noopener noreferrer">Sleeper rules</a> ·
      <a href="https://support.sleeper.com/en/articles/4801525-postponed-games-in-fantasy-basketball" target="_blank" rel="noopener noreferrer">Postponements</a></p></details>`;
    if (focus) host.querySelector('[data-lc="'+focus+'"]')?.focus({preventScroll:true});
  }
  function result() {
    const s = state(), win = s.goal === 'win';
    const hint = text => `<p class="lc-hint">${esc(text)}</p>`;
    if (warning) return hint('Check the schedule to continue.');
    if (!s.started || !s.eligible) return hint('Confirm both eligibility checks first. A bench score or a score past its deadline can’t be locked.');
    if (!Number.isFinite(num(s.bank))) return hint('Enter the player’s completed fantasy score.');
    if (s.source === 'manual' && !rows.length && !s.none && s.day < 6) return hint('Choose the remaining game days or select None.');
    if (!rows.length) return `<h3>Final game</h3><p>With no later game, ${fmt(num(s.bank))} FP counts automatically if this starter stays in place.</p>`;
    if (win && !Number.isFinite(num(s.target))) return hint('Enter the minimum FP this slot needs to win.');
    const games = rows.map(d => {
      const {low,high,highPct,dnp} = s.estimates[d.i];
      return {low:num(low), high:num(high === '' ? low : high), highPct:num(highPct), dnp:num(dnp)};
    });
    let plan;
    try { plan = lockPlan(num(s.bank),games,win ? num(s.target) : null); }
    catch (error) { return hint(error.message); }
    const show = x => win ? pct(x) : fmt(x)+' FP';
    const {action,now,wait,steps} = plan;
    const delta = Math.abs(now-wait)*(win ? 100 : 1);
    const margin = delta < .01 ? 'under 0.01' : fmt(delta);
    const unit = win ? (margin === '1' ? ' percentage point' : ' percentage points') : ' expected FP';
    const edge = action === 'Even' ? 'Either choice has the same value.' :
      (win && now === 1 ? 'Your score meets the target. ' : '') +
      (action === 'Lock' ? 'Locking' : 'Waiting')+' gains '+margin+unit+'.';
    const path = steps.map(({value,outcomes},i) => {
      const line = outcomes.map(o => {
        const score = o.score === null ? 'DNP' : fmt(o.score)+' FP';
        const take = o.action === 'Count' ? (o.score === null ? '0 FP' : 'Counts') : o.action === 'Even' ? 'Either' : o.action;
        return `<li>${pct(o.probability)} · ${score} → ${take}</li>`;
      }).join('');
      const next = steps[i+1];
      const threshold = next && !win ? `<p>Compare each score with ${show(next.value)} for waiting.</p>` : '';
      return `<div class="lc-step"><strong>${fixture(rows[i])}<span>${show(value)}</span></strong>${threshold}<ul>${line}</ul></div>`;
    }).join('');
    return `<h3>${action==='Lock' ? 'Lock '+fmt(num(s.bank))+' FP' : action==='Even' ? 'Even call' : 'Wait'}</h3>
      <div class="lc-values"><span>Lock now<b>${show(now)}</b></span><span>Wait<b>${show(wait)}</b></span></div>
      <p>${edge}</p><h4>If you wait</h4>${path}`;
  }
  host.addEventListener('input', ({target:t}) => {
    if (t.type !== 'number') return;
    const key = t.dataset.lc, s = state();
    if (key === 'bank' || key === 'target') s[key] = t.value;
    else s.estimates[+key.slice(-1)][key.slice(0,-1)] = t.value;
    host.querySelector('[data-lc="result"]').innerHTML = result();
  });
  host.addEventListener('change', ({target:t}) => {
    const key = t.dataset.lc;
    if (key === 'source') choose(t.value);
    else if (key === 'day') choose('manual',+t.value);
    else if (key === 'started' || key === 'eligible') {
      state()[key] = t.checked;
      host.querySelector('[data-lc="result"]').innerHTML = result();
      return;
    } else return;
    paint(key);
  });
  host.addEventListener('click', ({target:t}) => {
    const key = t.dataset.lc, s = state();
    if (key === 'example') sample = sample ? null : example();
    else if (key === 'fp' || key === 'win') s.goal = key;
    else if (key === 'none') { s.none = true; s.picked = []; }
    else if (key?.startsWith('toggle')) {
      const i = +key.slice(-1);
      s.none = false;
      s.picked = s.picked.includes(i) ? s.picked.filter(n => n !== i) : [...s.picked, i];
    } else return;
    paint(key);
  });
  return {render};
}

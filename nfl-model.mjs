const roles = {QB:['att','cmp','pass','passTD','car','rush'], RB:['car','rush','tgt','rec','yds'], WR:['tgt','rec','yds'], TE:['tgt','rec','yds']};
const opportunity = {cmp:'att',pass:'att',passTD:'att',rush:'car',rec:'tgt',yds:'tgt'};
const minVolume = {att:18,car:8,tgt:4};
const steps = {pass:25,rush:10,yds:10,rec:1};
const mean = a => a.length ? a.reduce((s,v)=>s+v,0)/a.length : null;
const avg = (rows,key) => mean(rows.map(r=>r[key]).filter(Number.isFinite));
const round = x => x == null ? null : Math.round(x*100)/100;
const hour = 3600000;
const stage = g => (g.phase==='POST'?100:0)+g.week;
const sides = g => [[g.away,g.home,g.a,g.h],[g.home,g.away,g.h,g.a]];
function append(map,key,item) {
  if (!map.has(key)) map.set(key,[]);
  map.get(key).push(item);
}
function form(rows) {
  return {n:rows.length,...Object.fromEntries(['pts','yards','allowedPts','allowedYards'].map(k=>[k,round(avg(rows,k))]))};
}

// A defense observation is a whole position group per game. The paired
// comparison uses individual players and only their prior appearances.
function observe(g,history,defense,league,slots) {
  for (const [team,opp,box,other] of sides(g)) {
    for (const [pos,stats] of Object.entries(roles)) {
      const group = box.players.filter(p=>p.pos===pos);
      if (!group.length) continue;
      for (const stat of stats) {
        if (!group.every(p=>Number.isFinite(p[stat]))) continue;
        const key = pos+':'+stat;
        const pairs = [];
        for (const p of group) {
          const past = history.get(team+':'+p.id) || [];
          const values = past.filter(q=>q.pos===pos).map(q=>q[stat]).filter(Number.isFinite);
          if (values.length>=3) pairs.push({actual:p[stat],normal:mean(values)});
        }
        const total = group.reduce((s,p)=>s+p[stat],0);
        append(defense,opp+':'+key,{total,pairs});
        append(league,key,total);
      }
    }
    for (const p of box.players) if (p.id) append(history,team+':'+p.id,p);
    append(slots,team,{players:box.players,pts:box.pts,yards:box.yards,allowedPts:other.pts,allowedYards:other.yards});
  }
}

function forecast(player,team,opp,stat,past,defense,league) {
  const vol = opportunity[stat] || stat;
  const rows = past.filter(p=>p.pos===player.pos && Number.isFinite(p[stat]) && Number.isFinite(p[vol]) && p[vol]>=0);
  const n = rows.length;
  if (n<4 || rows.at(-1)!==player) return;
  const recent = rows.slice(-3);
  const volume = .65*avg(rows,vol)+.35*avg(recent,vol);
  if (volume<minVolume[vol] || avg(recent,vol)<minVolume[vol]*.75) return;
  const values = rows.map(p=>p[stat]);
  const season = mean(values), base = mean(values.slice(-3));
  const rate = season/avg(rows,vol);
  const key = player.pos+':'+stat;
  const games = (defense.get(opp+':'+key)||[]).slice(-6);
  const allowed = avg(games,'total'), lg = mean(league.get(key)||[]);
  const pairs = games.flatMap(g=>g.pairs);
  const sample = pairs.length, actual = avg(pairs,'actual'), normal = avg(pairs,'normal');
  // adjusted is the shrunken fractional change applied to volume × rate.
  const raw = lg>0 && allowed!=null ? allowed/lg-1 : 0;
  const paired = normal>0 ? actual/normal-1 : 0;
  const adjusted = games.filter(g=>g.pairs.length).length>=4 && sample>=5 && raw*paired>0
    ? Math.sign(raw)*Math.min(.06,Math.abs(raw)*.25,Math.abs(paired)*sample/(sample+15)) : 0;
  const x = round(volume*rate*(1+adjusted));
  const step = steps[stat];
  const line = step && x>=step ? Math.floor(x/step)*step : null;
  const stable = recent.every(p=>p[vol]>=volume*.55 && p[vol]<=volume*1.65);
  const reason = !stable ? 'Variable recent workload' : !adjusted ? 'Workload only · limited or mixed matchup evidence'
    : 'Group and player comparisons agree · '+(adjusted>0?'+':'')+round(100*adjusted)+'%';
  const c = {id:player.id,name:player.name,pos:player.pos,team,stat,x,line,n,base:round(base),season:round(season),
    volume:round(volume),rate:round(rate),allowed:round(allowed),league:round(lg),adjusted,actual:round(actual),normal:round(normal),sample,values,reason};
  const spread = Math.sqrt(mean(values.map(v=>(v-season)**2)));
  const eligible = line!=null && n>=6 && stable && adjusted>0 && base>=line && season>=line && x-line>=.1*spread;
  return {c,eligible,score:line==null?-1:(x-line)/Math.max(step,spread)+adjusted+n/100,base,season};
}

function hold(data,g,now) {
  if (g.timeTBD) return 'Kickoff TBD';
  if (g.status!=='scheduled' || !(Date.parse(g.kick)>now)) return 'Pregame window closed';
  if (g.phase==='REG' && g.week===18) return 'Week 18 · rest risk';
  const age = now-Date.parse(data.injury?.at);
  if (!data.injury?.listed || typeof data.injury.listed!=='object' || Array.isArray(data.injury.listed) || !(age>=0 && age<=6*hour))
    return 'Injury report unavailable or stale';
  if (Date.parse(g.kick)-now+age>6*hour) return 'Check availability closer to kickoff';
}

export function analyze(data) {
  const analysis = {}, errors = new Map();
  const history = new Map(), defense = new Map(), league = new Map(), slots = new Map();
  const now = Date.parse(data.asOf);
  const games = [...data.games].sort((a,b)=>Date.parse(a.kick)-Date.parse(b.kick));
  const pending = [];
  for (const g of games) {
    // No final timestamps in the feed. Require a prior round and a full
    // day after kickoff before admitting a verified box into training.
    const cutoff = Math.min(now,Date.parse(g.kick));
    for (let i=0;i<pending.length;) {
      const old = pending[i];
      if (stage(old)<stage(g) && Date.parse(old.kick)+24*hour<=cutoff) {
        observe(old,history,defense,league,slots);
        pending.splice(i,1);
      } else i++;
    }
    const verified = !g.timeTBD && g.status==='final' && Date.parse(g.kick)<now &&
      [g.a,g.h].every(b=>Array.isArray(b?.players));
    const teams = {}, ranked = [];
    let missingBox = false;
    for (const [team,opp,box] of sides(g)) {
      const rows = slots.get(team)||[];
      teams[team] = form(rows);
      const expected = games.filter(old=>!old.timeTBD && stage(old)<stage(g) &&
        Date.parse(old.kick)<cutoff && (old.home===team || old.away===team));
      if (rows.length<expected.length) missingBox = true;
      for (const p of rows.at(-1)?.players||[]) {
        if (!p.id) continue;
        for (const stat of roles[p.pos]||[]) {
          const f = forecast(p,team,opp,stat,history.get(team+':'+p.id),defense,league);
          if (!f) continue;
          if (f.eligible && !rows.slice(-3).every(r=>r.players.some(q=>
            q.id===p.id && q.pos===p.pos && Number.isFinite(q[stat])))) {
            f.eligible = false;
            f.c.reason = "Interrupted recent role";
          }
          ranked.push(f);
          if (!verified) continue;
          const outcome = box.players.find(q=>q.id===p.id)?.[stat];
          if (Number.isFinite(outcome)) append(errors,stat,{mae:Math.abs(outcome-f.c.x),
            recent:Math.abs(outcome-f.base),season:Math.abs(outcome-f.season)});
        }
      }
    }
    if (verified) pending.push(g);
    ranked.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.score-a.score);
    const blocked = hold(data,g,now) || (missingBox && 'Prior game box unavailable');
    const pick = blocked ? null : ranked.find(({eligible,c})=>eligible &&
      (!Object.hasOwn(data.injury.listed,c.id) || /^active$/i.test(data.injury.listed[c.id])))?.c || null;
    analysis[g.id] = {teams,candidates:ranked.map(f=>({...f.c,eligible:!missingBox&&f.eligible})),pick,reason:pick ? pick.reason : blocked ||
      (ranked.some(f=>f.eligible)?'Player availability uncertain':'No stable workload with supporting matchup evidence')};
  }
  const backtest = [...errors].map(([stat,rows])=>({stat,n:rows.length,mae:round(avg(rows,'mae')),
    recent:round(avg(rows,'recent')),season:round(avg(rows,'season'))}));
  return {analysis,backtest};
}

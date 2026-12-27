// Opt-in client. Only the user's browser contacts Sleeper. No API keys or cookies.
function createSleeperClient(teams, {request=(...args)=>fetch(...args),clock=Date.now,store}={}) {
  const root='https://api.sleeper.app/v1';
  const indexKey='scoutboard.nba-index.v1';
  const linkKey='scoutboard.sleeper.v1';
  const age=86400000;
  const get=k=>{try{return JSON.parse((store??localStorage).getItem(k))}catch{return null}};
  const set=(k,val)=>{try{
    const storage=store??localStorage;
    if(val==null)storage.removeItem(k);
    else storage.setItem(k,JSON.stringify(val));
    return true;
  }catch{return false}};
  const id=s=>typeof s==='string'&&/^\d{10,22}$/.test(s);
  const rosterId=n=>Number.isSafeInteger(n)&&n>0;
  const pid=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(s);
  const clean=(v,max=80)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
  const roles=['PG','SG','SF','PF','C'];
  const teamAlias={GS:'GSW',WSH:'WAS',NO:'NOP',NY:'NYK',SA:'SAS',UTAH:'UTA',BRK:'BKN',PHO:'PHX',CHO:'CHA'};
  const keys={pts:'pts',reb:'reb',ast:'ast',tpm:'pm',stl:'stl',blk:'blk',to:'tov'};
  const modeKeys=['sleeper','gamepick'];
  const fail=message=>{throw new Error(message)};
  const record=obj=>obj&&typeof obj==='object'&&!Array.isArray(obj);
  const textId=v=>Number.isSafeInteger(v)&&v>=0?String(v):v;
  const cacheIsFresh=c=>c?.withStatus===true&&record(c?.players)&&Number.isFinite(c.at)&&clock()>=c.at&&clock()-c.at<age;
  let cache,loading;
  async function api(path){
    let res;
    try {
      res=await request(root+path,{method:'GET',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000)});
    }catch(e){
      fail(e?.name==='TimeoutError'?'Sleeper took too long. Please retry.':'Could not reach Sleeper. Check your connection or paste your roster.');
    }
    if(res.status===429)fail('Sleeper is limiting requests. Try again in a few minutes.');
    if(res.status===404||res.status===400)return null;
    if(!res.ok)fail('Sleeper is unavailable. Try again later.');
    try{return await res.json()}catch{fail('Sleeper returned an unreadable response. Please retry.')}
  }
  function lookup(value){
    const input=String(value||'').trim();
    if(id(input))return {leagueId:input};
    if(/^https?:\/\//i.test(input)){
      let url;
      try{url=new URL(input)}catch{}
      const match=url?.pathname.match(/^\/leagues?\/(\d{10,22})(?:\/|$)/);
      if(match&&/^(?:www\.)?sleeper\.(?:com|app)$/i.test(url.hostname)&&!url.port&&!url.username&&!url.password)return {leagueId:match[1]};
    }
    if(/^@?[A-Za-z0-9_-]{1,40}$/.test(input)&&!/^\d+$/.test(input))return {username:input.replace(/^@/,'')};
    fail('Enter your Sleeper username or numeric league ID. League links work too. Invite codes, emails and passwords are not needed.');
  }
  function leagueInfo(l){
    if(!id(l?.league_id)||l.sport!=='nba'||!/^\d{4}$/.test(String(l.season)))return null;
    return {leagueId:l.league_id,season:String(l.season),name:clean(l.name)||'NBA league',complete:l.status==='complete'};
  }
  async function discover(value){
    const input=lookup(value);
    if(input.leagueId)return input;
    const [user,state]=await Promise.all([api('/user/'+encodeURIComponent(input.username)),api('/state/nba')]);
    if(!id(user?.user_id))fail('No Sleeper account found. Check the username or enter a league ID.');
    const season=String(state?.league_season||state?.season);
    if(!/^\d{4}$/.test(season))fail('Could not verify the NBA season. Use your league ID instead.');
    const leagues=await api('/user/'+user.user_id+'/leagues/nba/'+season);
    const options=(Array.isArray(leagues)?leagues:[]).map(leagueInfo).filter(l=>l&&l.season===season);
    if(!options.length)fail('No NBA leagues found for this season. Try your league ID from Sleeper settings.');
    return {options,member:user.user_id};
  }
  // Missing categories have no weight. Never silently substitute a preset.
  function scoring(settings){
    if(!record(settings))return null;
    const weights=Object.fromEntries(Object.values(keys).map(k=>[k,0]));
    // Keep every nonzero multiplier, including those that cannot be derived
    // from a standard box. The seven common stats still power Court.
    const extra={};
    for(const [k,n] of Object.entries(settings)){
      if(!Number.isFinite(n))return null;
      // Sleeper sends float32 values such as 1.2000000476837158. Seven digits recover the setting.
      const v=+n.toPrecision(7);
      if(v===0)continue;
      if(!Object.hasOwn(keys,k)){
        if(!/^[a-z][a-z0-9_]{0,49}$/.test(k)||!Number.isFinite(v))return null;
        extra[k]=v;
        continue;
      }
      if(Math.abs(v)>100||(k==='to'?v>0:v<0))return null;
      weights[keys[k]]=v;
    }
    if(!Object.values(weights).some(n=>n>0))return null;
    return {weights,extra:Object.fromEntries(Object.keys(extra).sort().map(k=>[k,extra[k]])),excluded:[]};
  }
  async function league(leagueId,member){
    if(!id(leagueId))fail('Check the numeric league ID.');
    const path='/league/'+leagueId,raw=await api(path),info=leagueInfo(raw);
    if(!raw||raw.league_id!==leagueId)fail('League not found. Copy the league ID from Sleeper settings.');
    if(!info)fail('Choose an NBA league with a valid season. Other sports are not supported.');
    const [squads,users]=await Promise.all([api(path+'/rosters'),api(path+'/users')]);
    if(!Array.isArray(squads)||!squads.length||!Array.isArray(users))fail('Could not read the teams. Check the league ID or try again.');
    const byId=new Map(users.filter(u=>id(u?.user_id)).map(u=>[u.user_id,u]));
    const options=[];
    for(const r of squads){
      if(!rosterId(r?.roster_id)||(r.league_id!=null&&r.league_id!==leagueId))continue;
      const owner=id(r.owner_id)?r.owner_id:null;
      const co=Array.isArray(r.co_owners)?r.co_owners.filter(id):[];
      if(member&&owner!==member&&!co.includes(member))continue;
      if(!owner&&!co.length)continue;
      const user=byId.get(owner),label=clean(user?.metadata?.team_name)||clean(user?.display_name)||('Team '+r.roster_id);
      const manager=clean(user?.display_name);
      options.push({rosterId:r.roster_id,owner,member:member||owner||co[0],label,manager,raw:r});
    }
    if(!options.length)fail(member?'No roster matched this account. Try the league ID to select a team.':'No assigned rosters are available for this league.');
    return {...info,scoring:scoring(raw.scoring_settings),options:options.sort((a,b)=>a.rosterId-b.rosterId)};
  }
  function profile(p){
    if(!record(p)||(p.sport&&p.sport!=='nba'))return null;
    const name=clean(p.full_name,64)||clean([clean(p.first_name),clean(p.last_name)].join(' '),64);
    const code=clean(p.team||p.team_abbr,6).toUpperCase();
    const team=Object.hasOwn(teamAlias,code)?teamAlias[code]:code;
    const raw=[p.position,...(Array.isArray(p.fantasy_positions)?p.fantasy_positions:[])];
    const positions=[...new Set(raw.flatMap(x=>clean(x,20).toUpperCase().split(/[\s,\/-]+/)).filter(p=>roles.includes(p)))];
    if(!name||!Object.hasOwn(teams,team)||!positions.length)return null;
    const status=clean(p.injury_status,32);
    return {name,team,positions,...(status?{status}:{})};
  }
  async function directory(){
    cache??=get(indexKey);
    if(cacheIsFresh(cache))return cache;
    if(!loading)loading=(async()=>{
      const raw=await api('/players/nba');
      if(!record(raw))fail('The NBA player directory is unavailable. Try again later.');
      const players=Object.create(null);
      for(const [k,p] of Object.entries(raw)){
        if(!pid(k)||k==='0'||(p?.player_id!=null&&textId(p.player_id)!==k))continue;
        const info=profile(p);
        if(info)players[k]=info;
      }
      if(!Object.keys(players).length)fail('The NBA player directory was empty. Please retry.');
      cache={players,at:clock(),withStatus:true};set(indexKey,cache);
      return cache;
    })().finally(()=>{loading=null});
    return loading;
  }
  const isRole=p=>roles.includes(p);
  const validPlayer=p=>pid(p?.pid)&&p.pid!=='0'&&clean(p.name,64)===p.name&&!!p.name&&typeof p.team==='string'&&
    Object.hasOwn(teams,p.team)&&isRole(p.pos)&&Array.isArray(p.positions)&&p.positions.includes(p.pos)&&
    p.positions.every(isRole)&&['Starter','Bench','IR','Taxi','Roster'].includes(p.slot);
  async function preview(info,number,previous){
    const choice=info.options.find(r=>r.rosterId===number);
    if(!choice)fail('This roster is no longer assigned. Reconnect and select your team.');
    const {raw,owner,member,label}=choice;
    if(previous&&(previous.leagueId!==info.leagueId||previous.rosterId!==number||previous.owner!==owner||
        previous.member!==member||previous.season!==info.season))fail('Roster ownership or season changed. Reconnect to select your team.');
    if(!Array.isArray(raw.players)||raw.players.length===0)fail('This roster has no players yet. Try again after the draft.');
    const ids=list=>Array.isArray(list)?list.map(textId).filter(s=>pid(s)&&s!=='0'):[];
    const starters=new Set(ids(raw.starters)),reserve=new Set(ids(raw.reserve)),taxi=new Set(ids(raw.taxi));
    const list=[...new Set([...ids(raw.players),...reserve,...taxi])];
    if(!list.length||list.length>150||raw.players.some(s=>!pid(textId(s))))fail('This roster was incomplete. Please retry.');
    const directoryData=await directory(),players=[],missing=[];
    for(const key of list){
      const p=Object.hasOwn(directoryData.players,key)?directoryData.players[key]:null;
      const slot=reserve.has(key)?'IR':taxi.has(key)?'Taxi':starters.has(key)?'Starter':Array.isArray(raw.starters)?'Bench':'Roster';
      const old=previous?.players.find(row=>row.pid===key);
      const pos=Array.isArray(p?.positions)&&p.positions.includes(old?.pos)?old.pos:p?.positions?.[0];
      const next={...p,pid:key,pos,slot};
      if(!validPlayer(next)){missing.push(key);continue}
      players.push({pid:key,name:p.name,team:p.team,positions:p.positions,pos,slot,
        ...(p.status?{status:clean(p.status,32)}:{})});
    }
    if(!players.length)fail('No players could be matched to an NBA team and position. Your saved roster is unchanged.');
    return {leagueId:info.leagueId,name:info.name,season:info.season,complete:info.complete,rosterId:number,
      owner,member,label,players,missing,scoring:info.scoring,syncedAt:clock(),directoryAt:directoryData.at};
  }
  async function refresh(link){
    const info=await league(link.leagueId,link.member);
    return preview(info,link.rosterId,link);
  }
  function restore(){
    const s=get(linkKey);
    if(!record(s)||!id(s.leagueId)||!id(s.member)||!(s.owner===null||id(s.owner))||!rosterId(s.rosterId)||
      !/^\d{4}$/.test(s.season)||typeof s.season!=='string'||!Number.isFinite(s.syncedAt)||!Number.isFinite(s.directoryAt)||
      !Array.isArray(s.players)||!s.players.length||s.players.length>150||!s.players.every(validPlayer)||
      !Array.isArray(s.missing)||!s.missing.every(pid)||new Set(s.players.map(p=>p.pid)).size!==s.players.length)return null;
    s.label=clean(s.label);s.name=clean(s.name);s.auto=s.auto===true;s.selected=s.selected!==false;
    for(const p of s.players)if(p.status)p.status=clean(p.status,32);
    if(s.scoring){
      const w=s.scoring.weights;
      if(!record(w)||!Object.values(keys).every(k=>Number.isFinite(w[k])&&Math.abs(w[k])<=100&&(k==='tov'?w[k]<=0:w[k]>=0))||
        !Object.values(keys).some(k=>w[k]>0)||!Array.isArray(s.scoring.excluded))s.scoring=null;
      else {
        const extra=s.scoring.extra??{};
        if(!record(extra)||Object.entries(extra).some(([k,v])=>!/^[a-z][a-z0-9_]{0,49}$/.test(k)||Object.hasOwn(keys,k)||!Number.isFinite(v)))s.scoring=null;
        else s.scoring={weights:Object.fromEntries(Object.values(keys).map(k=>[k,w[k]])),extra,
          excluded:s.scoring.excluded.map(k=>clean(k,50))};
      }
    }
    if(!modeKeys.includes(s.mode)||!s.scoring)s.mode=null;
    if(!modeKeys.includes(s.lastMode))s.lastMode=null;
    return s;
  }
  return {discover,league,preview,refresh,restore,save:s=>set(linkKey,s),clear:()=>set(linkKey,null),lookup,scoring,profile};
}

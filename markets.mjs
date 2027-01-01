const stats={PTS:['points',5],REB:['rebounds',2],AST:['assists',2],STL:['steals',1],BLK:['blocks',1],'3PM':['threes',1]};
export function eventKey(date,a,b,k){
 const day=new Date(date).toLocaleDateString('en-US',{timeZone:'UTC',month:'short'}).toUpperCase();
 return 'KXNBA'+(k==='3PM'?'3PT':k)+'-'+date.slice(2,4)+day+date.slice(8)+a+b;
}
export function match(rows,{date,a,b,p,teams},now){
 const [name,team,,k,x]=p,[stat,step]=stats[k],event=eventKey(date,a,b,k);
 const city=t=>teams[t][0].slice(0,-teams[t][1].length).trim();
 const stamp=new Date(date).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
 const candidates=rows.filter(m=>m.event_ticker===event&&m.title?.startsWith(name+': ')&&m.ticker.startsWith(event+'-'+team));
 const ids=new Set(candidates.map(m=>m.custom_strike?.basketball_player));
 if(ids.size!==1||!Array.from(ids)[0]||new Set(candidates.map(m=>m.custom_strike?.basketball_team)).size!==1)return [];
 const result=[];
 for(const m of candidates){
   const n=Number(m.ticker.split('-').at(-1));
   if(!m.custom_strike.basketball_team||!(n>0&&n<=200&&n%step===0)||m.title!==name+': '+n+'+ '+stat||
      m.strike_type!=='greater'||m.floor_strike!==n-.5||m.market_type!=='binary'||m.status!=='active'||m.result||
      !(Date.parse(m.open_time)<=now&&now<Date.parse(m.close_time)&&Date.parse(m.updated_time)<=now))continue;
   const rule='If '+name+' records '+n+'+ '+(k==='3PM'?'made three-pointers':stat)+' in the '+city(a)+' vs '+city(b)+' Pro Basketball game originally scheduled for '+stamp+', then the market resolves to Yes.';
   if(m.rules_primary!==rule||!m.rules_secondary)continue;
   const prices=['yes_bid','yes_ask','no_bid','no_ask'].map(key=>m[key+'_dollars']);
   if(!prices.every(v=>/^0\.\d+$/.test(v)&&+v>0)||+prices[0]>=+prices[1]||+prices[2]>=+prices[3])continue;
   result.push({ticker:m.ticker,n,title:m.title,prices,at:new Date(now).toISOString(),updated:m.updated_time,
     rules:rule+' '+m.rules_secondary,volume:m.volume_fp??'unknown',projection:x,player:p[15],version:'4.6'});
 }
 return result.filter(q=>result.filter(v=>v.n===q.n).length===1).sort((l,r)=>Math.abs(x-l.n)-Math.abs(x-r.n));
}
export function settlement(q,m){
 if(m?.ticker!==q.ticker||m.status!=='finalized'||m.title!==q.title||m.rules_primary+' '+m.rules_secondary!==q.rules||
    m.floor_strike!==q.n-.5||m.strike_type!=='greater')return 'Ungraded';
 return m.result==='yes'?'Yes':m.result==='no'?'No':'Ungraded';
}

// Personal use only. No credentials, trading, or output inside the checkout.
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {match,eventKey,settlement} from './markets.mjs';
import {easternTime} from './refresh-schedule.mjs';
const dir=join(process.env.LOCALAPPDATA||homedir(),'ScoutboardPrivate');
mkdirSync(dir,{recursive:true});
const file=join(dir,'records.json'),saved=existsSync(file)?JSON.parse(readFileSync(file)):{};
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const raw=html.split('id="payload" type="application/json">')[1].split('</script>')[0];
const data=JSON.parse(raw),{date,teams}=data,live={};
const get=async path=>{
 const r=await fetch('https://external-api.kalshi.com/trade-api/v2/markets'+path,{signal:AbortSignal.timeout(8000),redirect:'error',cache:'no-store'});
 if(!r.ok||Number(r.headers.get('age'))>60)throw Error('Unavailable');
 return r.json();
};
const pre=tip=>{
 const stamp=easternTime(new Date());
 const age=Date.now()-Date.parse(data.props.status);
 return stamp.date===date&&stamp.time<tip&&data.props.fresh&&age>=0&&age<21600000&&data.boxDate<date;
};
for(const [i,[a,b,tip]] of data.games[date].entries()){
 const p=data.props?.picks[date]?.[i],key=[date,a,b].join('/');
 if(!p||!pre(tip))continue;
 try{
   const d=await get('?status=open&limit=1000&event_ticker='+eventKey(date,a,b,p[3]));
   if(d.cursor||!pre(tip))continue;
   const rows=match(d.markets,{date,a,b,p,teams},Date.now());
   live[key]=rows;
   console.log(key,rows.length,'verified');
   if(rows.length&&!saved[key])saved[key]={...rows[0],tip,cut:data.boxDate,grade:'Ungraded'};
 }catch{console.log(key,'pass')}
}
for(const q of Object.values(saved).filter(q=>q.grade==='Ungraded'&&Date.now()-Date.parse(q.at)>3600000).slice(-20)){
 try{q.grade=settlement(q,(await get('/'+encodeURIComponent(q.ticker))).market)}catch{}
}
writeFileSync(file+'.tmp',JSON.stringify(saved));
renameSync(file+'.tmp',file);
const out=join(dir,'Scoutboard.html');
writeFileSync(out,html.replace(raw,()=>JSON.stringify({...data,personal:{live,saved}}).replaceAll('<','\\u003c')));
console.log(out);

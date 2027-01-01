const names=['Out','Doubtful','Questionable','Day-to-day','Probable'];
const cols=[2,3,4,5,7,8];
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const round=x=>+x.toFixed(2);
export function split(rows){
 if(!rows.length)return null;
 const min=mean(rows.map(r=>r[1])),value=mean(rows.map(r=>r[2]));
 return {n:rows.length,min:round(min),value:round(value),rate:round(36*value/min),
   touches:round(mean(rows.map(r=>r[3]))*36/min),se:rows.length<2?null:Math.sqrt(mean(rows.map(r=>(r[2]-value)**2))/(rows.length-1))};
}
// Only explicit injury/rest DNPs count as absences. Missing rows are unknown.
export function impact(history,log,p,opponent,status){
 const games=history.games.filter(g=>g.date<=history.through&&log.games[g.id]);
 const listed=new Map(status?.rows.map(([id,c])=>[id,c]));
 const club=t=>games.filter(g=>[g.away,g.home].includes(t)).map(g=>{
   const b=log.games[g.id],away=t===g.away;
   return {rows:away?b.a:b.h,other:away?b.h:b.a,dnp:b.dnp.filter(x=>x[1]===Number(!away)&&x[2]===1).map(x=>x[0])};
 });
 const notes=[],col=cols[p.i];
 for(const team of [p.team,opponent]){
   const defense=team===opponent,boxes=club(team),recent=boxes.slice(-15);
   const roster=new Set(recent.flatMap(b=>b.rows.map(r=>r[0])));
   const absent=[...roster].filter(id=>listed.has(id)&&id!==p.id).map(id=>{
     const rows=recent.flatMap(b=>b.rows.filter(r=>r[0]===id));
     return {id,mpg:mean(rows.map(r=>r[1])),n:rows.length};
   }).filter(x=>x.mpg>=20&&x.n>=4).sort((a,b)=>b.mpg-a.mpg);
   for(const {id,mpg} of absent.slice(0,3)){
     const pairs=[[],[]];
     for(const box of boxes){
       const mate=box.rows.find(r=>r[0]===id);
       const flag=mate?.[1]>=15?0:box.dnp.includes(id)?1:-1;
       if(flag<0)continue;
       const rows=defense?box.other.filter(r=>log.players[r[0]][1]===p.g):box.rows.filter(r=>r[0]===p.id&&r[12]&&r[1]>=20);
       if(!rows.length)continue;
       const sum=k=>rows.reduce((s,r)=>s+r[k],0);
       if(sum(1)>0)pairs[flag].push([0,sum(1),sum(col),sum(10)+.44*sum(11)+sum(9)]);
     }
     const [withPlayer,without]=pairs.map(split);
     const out=listed.get(id)===0;
     const reason=!out?'Status uncertain':absent.length>1?'Overlapping absences':
       !(withPlayer?.n>=8&&without?.n>=5)?'Small sample':'Observational only';
     notes.push({team,defense,name:log.players[id][0],status:names[listed.get(id)]||'Unknown',mpg:round(mpg),withPlayer,without,reason});
   }
 }
 const last=club(p.team).slice(-6).map(b=>b.rows.find(r=>r[0]===p.id)?.[1]);
 const role=last.slice(-3).some(x=>x==null||x<20)?'Minutes uncertain':last.slice(0,-3).includes(undefined)?'Recent gap · possible return':
   mean(last.slice(-3))<.8*mean(last.slice(0,-3))?'Reduced minutes':'Regular starter';
 return {notes,role};
}
// Research only. Use a single qualified teammate contrast and shrink toward zero.
export function shadow(p,context){
 const [note]=context.notes;
 if(context.notes.length!==1||note.defense||note.reason!=='Observational only'||context.role!=='Regular starter')return p.projection;
 const a=note.withPlayer,b=note.without;
 const delta=(b.value-a.value)*b.n/(b.n+20),limit=p.projection*.05;
 return p.projection+Math.max(-limit,Math.min(limit,delta));
}

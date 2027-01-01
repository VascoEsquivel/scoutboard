import test from 'node:test';
import assert from 'node:assert/strict';
import {match,eventKey,settlement} from './markets.mjs';
import {impact,shadow} from './injury.mjs';
const date='2027-01-01',a='AAA',b='BBB',event=eventKey(date,a,b,'AST');
const ctx={date,a,b,p:['Test Guard',a,'G','AST',6.4],teams:{AAA:['East Stars','Stars'],BBB:['West Bees','Bees']}};
const m={ticker:event+'-AAATG1-6',title:'Test Guard: 6+ assists',event_ticker:event,market_type:'binary',status:'active',
 custom_strike:{basketball_team:'club',basketball_player:'guard'},floor_strike:5.5,strike_type:'greater',
 rules_primary:'If Test Guard records 6+ assists in the East vs West Pro Basketball game originally scheduled for Jan 1, 2027, then the market resolves to Yes.',
 rules_secondary:'Synthetic terms',open_time:'2027-01-01',close_time:'2027-01-02',updated_time:'2027-01-01',
 yes_bid_dollars:'0.30',yes_ask_dollars:'0.32',no_bid_dollars:'0.68',no_ask_dollars:'0.70'};
const check=rows=>match(rows,ctx,Date.parse('2027-01-01T14:00Z'));
test('exact event, contract, comparator and active quote required',()=>{
 assert.equal(event,'KXNBAAST-27JAN01AAABBB');
 assert.equal(check([m])[0].n,6);
 for(const edit of [{floor_strike:6},{rules_primary:'over six'},{status:'closed'},{close_time:date},{event_ticker:'wrong'},{yes_bid_dollars:null},{ticker:event+'-AAATG1-5'}])assert.deepEqual(check([{...m,...edit}]),[]);
 assert.deepEqual(check([m,m]),[]);
 assert.deepEqual(check([m,{...m,custom_strike:{basketball_player:'second'}}]),[]);
});
test('official settlement must match frozen terms',()=>{
 const q=check([m])[0],final={...m,status:'finalized',result:'yes'};
 assert.equal(settlement(q,final),'Yes');
 for(const edit of [{result:'scalar'},{rules_secondary:'new'},{ticker:'wrong'},{status:'active'}])assert.equal(settlement(q,{...final,...edit}),'Ungraded');
});
test('explicit DNP versus played, excluding unknowns and future games',()=>{
 const log={games:{},players:{1:['A','G'],2:['B','G']}},history={games:[],through:date};
 for(let id=0;id<16;id++){
 history.games.push({id,away:a,home:b,date:id===15?'2027-01-02':date});
 log.games[id]={a:[[1,30,id<8?10:20,0,0,0,0,0,0,0,9,0,1],...(id<8?[[2,31]]:[])],h:[],dnp:id>=8&&id!==14?[[2,0,1]]:[]};
 }
 const p={id:1,team:a,i:0,g:'G',projection:10};
 const c=impact(history,log,p,b,{rows:[[2,0]]});
 assert.equal(c.notes[0].withPlayer.n,8);
 assert.equal(c.notes[0].without.n,6);
 assert.equal(shadow(p,c),10.5);
 assert.equal(shadow(p,impact(history,log,p,b,{rows:[[2,2]]})),10);
 assert.equal(shadow(p,{...c,notes:c.notes.concat(c.notes)}),10);
});

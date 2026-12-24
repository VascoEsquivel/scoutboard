// No browser or dependencies required. Run node --test test.mjs test-engine.mjs from this directory.
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

import {assemble} from './build.mjs';
const html = assemble({fixture:true});
const shell = html.split('<body>')[1].split('<script')[0];
const script = html.split('<script>')[1].split('</script>')[0];
const jsonText = id => html.split('id="'+id+'" type="application/json">')[1].split('</script>')[0];
const source = JSON.parse(jsonText('payload'));
const ids = Object.keys(source.teams);
const names = t => source.teams[t][0];
const positions = ['PG','SG','SF','PF','C'];
const posStats = ['pts','reb','ast','pm','stl','blk','tov'];
const text = s => s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
const attrs = s => Object.fromEntries(Array.from(s.matchAll(/([\w-]+)(?:="([^"]*)")?/g),m=>[m[1],m[2]||'']));
const keyName = k => k.replace(/^data-/,'').replace(/-([a-z])/g,(_,a)=>a.toUpperCase());
const tagList = s => Array.from(s.matchAll(/<([\w-]+)\b([^>]*)>/g),m=>[m[1],attrs(m[2])]);
const compact = s => s.replace(/data:image\/svg\+xml;base64,[\w+/=]+/g,'embedded-mark');
const knownRank = (values,x) => 1 + values.filter(v=>v>x).length;
const favoriteKey='scoutboard.favorites.v2';

test('release badge and numeric version comparison match the public version file',()=>{
  const manifest=JSON.parse(fs.readFileSync(new URL('./version.json',import.meta.url),'utf8'));
  const dashboard=fs.readFileSync(new URL('./dashboard.js',import.meta.url),'utf8');
  const compare=vm.runInNewContext(dashboard+'\ncompareVersions');
  assert.equal(compare('3.0.0','3.0.0'),0);
  assert.ok(compare('3.10.0','3.9.1')>0);
  assert.ok(compare('3.9.4','4.0.0')<0);
  assert.ok(html.includes('>v'+manifest.version+'</button>'));
  assert.ok(script.includes("const VERSION='"+manifest.version+"';"));
  assert.ok(!html.includes('{{VERSION}}'));
});

function boot(storage=new Map(), clock='2026-12-19T16:00:00-05:00', payload=source) {
  const nodes = new Map(), staticNodes=[], listeners = new Map(), exports=[];
  const storageAccess = () => { if(!storage)throw new Error('Local storage off'); return storage };
  let csvBlob;
  class Node {
    constructor(tag, data={},dialog=null) {
      this.tag = tag;
      this.dialog = dialog;
      this.slots = {};
      this.id = data.id || '';
      this.attrs = {...data};
      this.dataset = Object.fromEntries(Object.entries(data).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[keyName(k),v]));
      this.hidden = 'hidden' in data;
      this.disabled = 'disabled' in data;
      this.open = false;
      this.textContent = '';
      this.value = data.value || '';
      this.html = '';
      const classes = new Set((data.class||'').split(/\s+/));
      this.classList = {contains: key=>classes.has(key), toggle:(key,on)=>on?classes.add(key):classes.delete(key)};
    }
    get innerHTML() {return this.html}
    set innerHTML(s) {
      this.html=compact(String(s));
      if(this.id==='fantasy'){
        nodes.delete('fy-modal');
        for(const [,tag] of this.html.matchAll(/<dialog\b([^>]*)>/g)){
          const data=attrs(tag);
          if(data.id)nodes.set(data.id,new Node('dialog',data));
        }
      }
    }
    setAttribute(key,value) {this.attrs[key]=String(value)}
    addEventListener(k,cb) {this.slots[k]=cb}
    fire(k) {assert.ok(this.slots[k],'Missing '+k+' listener for '+this.id);this.slots[k]({target:this})}
    closest(selector) {
      if(selector==='button,.brand' && (this.tag==='button'||this.classList.contains('brand'))) return this;
      if(selector==='dialog') return nodes.get(this.dialog);
      throw new Error('Unexpected closest selector '+selector);
    }
    querySelector(selector) {
      if(selector==='.fm-model'||selector==='.fm-method')return null;
      if(selector==='.x') return button(this.id,{'data-close':''},false);
      const m=selector.match(/^\[([\w-]+)="?([^"\]]+)"?\]$/);
      if(!m)throw new Error('Unexpected querySelector '+selector);
      return button(this.id,{[m[1]]:m[2]},false);
    }
    focus() {}
    scrollIntoView() {}
    append() {}
    showModal() {assert.ok(!this.open);this.open=true}
    close() {this.open=false;if(this.slots.close)this.fire('close')}
    remove() {}
    click() {
      if(this.tag==='a' && this.download){exports.push({file:this.download,blob:csvBlob});return}
      if(this.disabled)return;
      listeners.get('click')({target:this,preventDefault(){}});
    }
  }
  for(const [tag,a] of tagList(shell)) {
    const el=new Node(tag,a);staticNodes.push(el);
    if(a.id){assert.ok(!nodes.has(a.id),'duplicate '+a.id);nodes.set(a.id,el)}
  }
  for(const id of ['payload','logos']){const el=new Node('script',{id});el.textContent=id==='payload'?JSON.stringify(payload):jsonText(id);nodes.set(id,el)}
  const $=k=>{assert.ok(nodes.has(k),'Missing id '+k);return nodes.get(k)};
  const doc = {
    getElementById:$,
    querySelectorAll(selector) {
      if(selector==='dialog')return staticNodes.filter(n=>n.tag==='dialog');
      const m=selector.match(/^\[([\w-]+)\]$/);if(!m)throw new Error('Unexpected querySelectorAll '+selector);
      return staticNodes.filter(n=>m[1] in n.attrs);
    },
    addEventListener(k,cb){listeners.set(k,cb)},
    body:new Node('body'),
    createElement:tag=>new Node(tag)
  };
  function button(container,a,required=true) {
    const dialog=({drawerInner:'profile',guideContent:'guide'})[container];
    const options=container
      ? Array.from($(container).innerHTML.matchAll(/<button\b([^>]*)>/g),m=>new Node('button',attrs(m[1]),dialog))
      : staticNodes.filter(n=>n.tag==='button'||n.classList.contains('brand'));
    const found=options.find(n=>Object.keys(a).every(k=>n.attrs[k]===String(a[k])));
    if(required)assert.ok(found,'Missing control '+JSON.stringify(a)+' in '+(container||'shell'));
    return found;
  }
  const click=(container,prop,value='',more={})=>button(container,{['data-'+prop]:value,...more}).click();
  function select(k,val) {
    const field=$(k);
    if(field.tag==='select')assert.ok(field.innerHTML.includes('value="'+val+'"'),'Missing option '+k+' '+val);
    field.value=String(val);field.fire(k==='search'?'input':'change');
  }
  class FixedDate extends Date {constructor(...args){super(...(args.length?args:[clock]))}}
  const scope=vm.createContext({document:doc,console,Date:FixedDate,Blob,
    localStorage:{getItem:k=>storageAccess().get(k)??null, setItem:(k,v)=>storageAccess().set(k,v)},
    URL:{createObjectURL:b=>{csvBlob=b;return 'blob:mock'},revokeObjectURL(){}},
    setTimeout:()=>1,clearTimeout(){}});
  vm.runInContext(script,scope,{timeout:5000});
  const appState=()=>JSON.parse(vm.runInContext('JSON.stringify({state,drawer})',scope));
  const rows=()=>Array.from($('tableBox').innerHTML.matchAll(/class="teamline" data-open="(\w+)"/g),r=>r[1]);
  const sorted=()=>appState().state.sort;
  const verify=()=>{
    for(const id of ['courtView','formView','lockView','leaders','fantasy','insights','tableBox','drawerInner','guideContent','facts','tabs','windows','empty']) {
      const part=$(id).innerHTML;
      assert.ok(!/undefined|NaN|Infinity|\uFFFD|#null/.test(part),'Bad rendering in '+id+': '+text(part).slice(0,140));
    }
    assert.equal(new Set(rows()).size,rows().length);
    if(!$('board').hidden)assert.equal($('export').disabled,!rows().length);
  };
  async function exportRows() {
    assert.ok(!$('export').disabled);
    $('export').click();
    const x=exports.at(-1);
    assert.ok(x?.file.endsWith('.csv'));
    assert.equal(x.blob.type,'text/csv;charset=utf-8');
    const parsed=(await x.blob.text()).replace(/^\uFEFF/,'').split('\r\n').map(l=>l.slice(1,-1).split('","'));
    const columns=parsed.shift();
    assert.equal(parsed.length,rows().length);
    assert.ok(parsed.every(r=>r.length===columns.length));
    assert.deepEqual(parsed.map(r=>r[5]),rows().map(names));
    return parsed.map(r=>Object.fromEntries(columns.map((k,i)=>[k,r[i]])));
  }
  return {$,rows,button,click,select,verify,sorted,appState,exportRows,
    setRole:p=>click('positions','position',p),
    setWin:w=>click('windows','w',w),
    setScope:s=>click(null,'scope',s),
    setCat:i=>click('tabs','category',i),
    setSort:k=>click('tableBox','sort',k),
    open:(t,k)=>click('tableBox','open',t,k?{'data-key':k}:{}),
    drill:(p,k,w)=>click('drawerInner','drill',p,{'data-key':k,...(w!=null?{'data-period':w}:{})}),
    close:()=>click('drawerInner','close'),
    pin:t=>click('tableBox','pin',t)
  };
}

test('current release renders three independent views and preserves the selected date',()=>{
  const real=fs.readFileSync(new URL('./index.html',import.meta.url),'utf8');
  assert.ok(real===assemble(),'Regenerate index.html from the current release sources');
  const live=JSON.parse(real.split('id="payload" type="application/json">')[1].split('</script>')[0]);
  assert.ok(live.history.through<live.date);
  assert.equal(Object.keys(live.games).length,21);
  const day=Object.keys(live.games).find(d=>live.games[d].length);
  const store=new Map([['scoutboard.roster.v1',JSON.stringify([{name:'<Local guard>',team:'BKN',pos:'PG'}])]]);
  const b=boot(store,day+'T17:30:00Z',live);
  for(const [scope,pattern] of [['form',/fm-match/],['court',/ct-panel/],['lock',/&lt;Local guard&gt;/]]){
    b.setScope(scope);b.verify();
    assert.equal(b.appState().state.date,day);
    assert.equal(b.$('calendar').hidden,false);
    assert.ok(b.$('board').hidden&&b.$('export').hidden);
    for(const other of ['form','court','lock'])assert.equal(b.$(other+'View').hidden,other!==scope);
    assert.match(b.$(scope+'View').innerHTML,pattern);
  }
  b.setScope('fantasy');b.verify();assert.equal(b.$('export').hidden,false);
  assert.match(b.$('fantasy').innerHTML,/Connect Sleeper/);
  b.setScope('slate');b.verify();assert.equal(b.$('board').hidden,false);
});

test('packaged dashboard data, logos, samples and default recommendations',()=>{
  assert.equal(ids.length,30);
  assert.ok(!/\/\*APP\*\/|\/\*ENGINE\*\/|\/\*PAYLOAD\*\/|\/\*LOGOS\*\//.test(html));
  const marks=JSON.parse(jsonText('logos'));
  for(const t of ids){
    assert.ok(Buffer.from(marks[t].split(',')[1],'base64').toString().includes('<svg'));
    for(const p of positions) for(const k of posStats)assert.ok(Number.isFinite(source.dv[t][p][k]));
    assert.equal(source.dv[t].PG.ast,source.pos[t].pg);
    for(const w of [0,1,2]){
      const a=source.box[t].windows[w];
      assert.ok(a.n>0&&a.n<=[source.box[t].gp,10,5][w]);
      assert.ok(Math.abs(a.or+a.dr-a.reb)<.11);
      const off=[source.off,source.off10,source.off5][w][t];
      assert.ok(off.pm<=off.pa && off.or<=off.reb);
    }
  }
  const b=boot();
  assert.equal(b.$('date').value,source.date);
  assert.equal(b.rows().length,8);
  assert.match(text(b.$('insights').innerHTML),/Top target/);
  assert.ok(b.button(null,{'data-date-step':'-1'}).disabled);
  b.verify();
});

test('date controls, empty schedule, 67 games and both defensive directions',()=>{
  const b=boot();let n=0;
  b.click(null,'date-step',1);assert.equal(b.$('date').value,'2026-12-20');
  b.click(null,'date-step',-1);assert.equal(b.$('date').value,'2026-12-19');
  for(const [day,matches] of Object.entries(source.games)){
    b.select('date',day);
    assert.equal(b.$('game').value,'*');
    if(!matches.length){
      assert.equal(b.$('board').hidden,true);
      assert.equal(b.$('insights').hidden,true);
      assert.equal(b.$('leaders').hidden,true);
      assert.equal(b.$('empty').hidden,false);
      assert.equal(b.$('export').disabled,true);
      b.click('empty','next');
      assert.equal(b.$('date').value,'2026-12-25');
      continue;
    }
    assert.equal(b.rows().length,2*matches.length);
    for(const [i,[t,o,h]] of matches.entries()){
      n++;
      b.select('game',i);
      assert.deepEqual(b.rows().sort(),[t,o].sort());
      b.open(t);const {drawer}=b.appState();assert.equal(drawer.o,o);
      assert.ok(text(b.$('drawerInner').innerHTML).includes(t+' @ '+o));
      b.click('drawerInner','side',o);assert.equal(b.appState().drawer.o,t);
      assert.ok(text(b.$('drawerInner').innerHTML).includes(names(o)));
      b.close();assert.equal(b.appState().drawer,null);b.verify();
    }
  }
  assert.equal(n,67);
  assert.ok(b.button(null,{'data-date-step':1}).disabled);
  const late=boot(new Map(),'2027-01-10T03:00:00Z');
  assert.equal(late.$('date').value,source.date);
  assert.equal(late.$('callout').hidden,false);
});

test('all team categories, recent samples, fixed windows, sorting and rank mode',()=>{
  const b=boot();b.setScope('league');assert.equal(b.rows().length,30);
  for(const [i,keys] of [['pm','pa','pct','reb','or','pg','oa','wa','bpp','rpp'],['pm','pa','pct','om','oa','op','wm','wa','wp'],['reb','or','dr','rebpg','rebsg','rebsf','rebpf','rebc'],['oa','om','op','wa','wm','wp'],['bpp','bvol','bfreq','rpp','rvol','rfreq']].entries()){
    b.setCat(i);
    for(const w of i===4?[0]:[0,1,2]){
      if(i!==4)b.setWin(w);else assert.match(b.$('windows').innerHTML,/Season only/);
      for(const k of keys){
        b.setSort(k);assert.equal(b.sorted(),k);
        const v=t=>source.box[t].windows[w][k]??source.box[t][k]??source.pos[t][k];
        const values=ids.map(v);
        assert.deepEqual(b.rows().map(v),[...values].sort((a,z)=>z-a));
        b.setSort(k);
        assert.deepEqual(b.rows().map(v),[...values].sort((a,z)=>a-z));
      }
      b.verify();
    }
  }
  b.setCat(0);b.setWin(0);b.setSort('name');
  assert.deepEqual(b.rows().map(names),ids.map(names).sort((a,z)=>a.localeCompare(z)));
  b.click(null,'mode','rank');
  assert.match(b.$('tableBox').innerHTML,/<b>#1<\/b><small>9\.9<\/small>/);
  b.click(null,'mode','value');
  assert.match(b.$('tableBox').innerHTML,/<b>9\.9<\/b><small>#1<\/small>/);
});

test('opponent position filters, stat-specific recommendations and all 1,050 cell values',()=>{
  const b=boot();b.setScope('league');b.setWin(2);
  for(const p of positions){
    b.setRole(p);
    assert.match(b.$('windows').innerHTML,/Season only/);
    b.setCat(0);
    for(const k of posStats){
      b.setSort(k);
      const v=t=>source.dv[t][p][k];
      const values=ids.map(v);
      assert.deepEqual(b.rows().map(v),[...values].sort((a,z)=>z-a));
      for(const t of ids) {
        const n=v(t);
        const contents=b.$('tableBox').innerHTML.split('data-open="'+t+'" data-key="'+k+'"').slice(-1)[0].split('</button>')[0];
        assert.ok(contents.includes('<b>'+n.toFixed(1)+'</b><small>#'+knownRank(values,n)+'</small>'),p+' '+k+' '+t);
      }
    }
    for(const [i,k] of ['pts','reb','ast','pm','stl','blk'].entries()){
      b.setCat(i+1);
      assert.deepEqual(b.$('insights').innerHTML.match(/data-key="[^"]+"/g).map(a=>a.split('"')[1]),[k,k,k]);
      b.verify();
    }
  }
  b.setRole('ALL');
  assert.equal(b.button('windows',{'data-w':'2'}).attrs['aria-pressed'],'true');
});

test('profile, opponent switch, stat drilldown, turnover risk, sample sizes and notes',()=>{
  const b=boot();b.open('DEN','wa');
  assert.ok(b.$('profile').open);
  const detail=()=>text(b.$('drawerInner').innerHTML);
  assert.match(detail(),/20\.1/);assert.match(detail(),/25 tracked games/);
  b.drill('ALL','wa',2);assert.match(detail(),/17\.8/);assert.match(detail(),/5 tracked games/);
  b.click('drawerInner','side','LAL');assert.match(detail(),/4 tracked games/);
  b.drill('PG','ast');assert.match(detail(),/9\.9/);assert.match(detail(),/Season/);
  b.drill('PG','tov');assert.match(detail(),/Turnover risk/);
  assert.match(detail(),/excluded from target/);
  for(const p of ['ALL',...positions]){
    b.click('drawerInner','role',p);
    assert.equal(b.appState().drawer.p,p);b.verify();
  }
  b.drill('ALL','rpp');assert.match(detail(),/26 games/);
  b.close();assert.equal(b.$('profile').open,false);
  b.$('notes').click();assert.ok(b.$('guide').open);
  assert.match(text(b.$('guideContent').innerHTML),/Recommendation rules/);
  assert.ok(b.$('guideContent').innerHTML.includes(source.sources.positions));
  b.click('guideContent','close');assert.equal(b.$('guide').open,false);
});

test('custom matchups omit self, use aligned offense splits and leave individual positions unboosted',()=>{
  const b=boot();b.setScope('league');
  assert.equal(b.$('attackfield').hidden,false);
  assert.equal(b.$('gamefield').hidden,true);
  for(const t of ids){
    b.select('attack',t);
    assert.equal(b.rows().length,29);
    assert.ok(!b.rows().includes(t));
    b.verify();
  }
  b.select('attack','CHI');
  for(const w of [0,1,2]){
    b.setWin(w);b.open('DAL','pa');
    const panel=b.$('drawerInner').innerHTML;
    const rate=[source.off,source.off10,source.off5][w].CHI.pa.toFixed(1);
    assert.ok(text(panel).includes('CHI offense '+rate));
    b.drill('SG','pm');assert.ok(!b.$('drawerInner').innerHTML.includes('CHI offense'));
    b.click('drawerInner','side','CHI');
    assert.equal(b.appState().drawer.o,'DAL');
    b.close();
  }
  b.select('attack','');assert.equal(b.rows().length,30);
  b.setScope('slate');assert.equal(b.$('attackfield').hidden,true);
});

test('watchlist persistence, removal, self-comparison guard and blocked local storage',()=>{
  const store=new Map(),b=boot(store);
  b.setScope('saved');assert.ok(!b.$('empty').hidden);
  b.click('empty','scope','league');b.pin('IND');b.pin('MIA');
  assert.equal(+b.$('count').textContent,2);
  assert.deepEqual(JSON.parse(store.get(favoriteKey)),['IND','MIA']);
  const next=boot(store);next.setScope('saved');
  assert.deepEqual(next.rows().sort(),['IND','MIA']);
  next.open('MIA');next.click('drawerInner','pin','MIA');next.close();
  assert.deepEqual(next.rows(),['IND']);
  next.select('attack','IND');assert.equal(next.$('empty').hidden,false);
  next.click('empty','all-off');assert.deepEqual(next.rows(),['IND']);
  next.pin('IND');assert.equal(next.$('empty').hidden,false);
  const blocked=boot(null);blocked.pin('DEN');blocked.setScope('saved');
  assert.deepEqual(blocked.rows(),['DEN']);assert.match(blocked.$('toast').textContent,/session/);
  const junk=boot(new Map([[favoriteKey,'["JUNK","MIA","MIA"]']]));junk.setScope('saved');assert.deepEqual(junk.rows(),['MIA']);
});

test('search, clear, date reset and CSV reflect sorted filtered rows, stat windows and scope',async()=>{
  const b=boot();b.select('search','zzz');assert.ok(!b.rows().length);
  assert.equal(b.$('export').disabled,true);
  b.click('tableBox','reset-search');assert.equal(b.rows().length,8);
  b.select('search','NugG');assert.deepEqual(b.rows(),['DEN']);
  const [den]=await b.exportRows();
  assert.equal(den['Game date ET'],'2026-12-19');assert.equal(den['Time ET'],'9 PM');
  assert.equal(den['Opposing offense'],'Los Angeles Lakers');
  assert.equal(den['Wide-open threes (Season)'],'20.1');
  b.select('game',0);assert.equal(b.$('search').value,'');
  b.setScope('league');b.select('attack','DAL');b.setWin(1);b.setCat(1);b.setSort('pa');
  const rows=await b.exportRows();
  assert.equal(rows.length,29);
  assert.ok(rows.every(a=>a.Scope==='Custom matchup'&&a['Opposing offense']==='Dallas Mavericks'));
  assert.ok(rows.every(a=>a['Offense window']==='Last 10'));
  b.setRole('PG');b.setCat(3);b.setSort('ast');
  const guards=await b.exportRows();
  assert.equal(guards[0].Defense,'Los Angeles Lakers');
  assert.equal(guards[0]['Assists (Season)'],'9.9');
  assert.equal(guards[0]['AST rank'],'1');
  assert.ok(guards.every(x=>x['Matching offense']===''&&x['Offense rank']===''&&x['Offense window']===''));
  b.verify();
});


test('All 5 compares position-specific ranks, sorts by role, drills into the exact stat and exports each role',async()=>{
  const b=boot();
  b.setWin(1);b.setRole('FIVE');
  assert.match(b.$('windows').innerHTML,/Season only/);
  assert.match(b.$('tableBox').innerHTML,/class="bigtable fivetable/);
  assert.equal(b.$('tableBox').innerHTML.match(/cell pcell/g).length,40);
  const card=tagList(b.$('insights').innerHTML).find(([tag])=>tag==='button')[1];
  b.click('insights','open',card['data-open']);
  assert.equal(b.appState().drawer.k,card['data-key']);
  assert.equal(b.appState().drawer.p,card['data-pick']);
  b.close();
  b.select('game',0);b.verify();b.setScope('league');
  b.setSort('SG');
  const overview=await b.exportRows();
  for(const line of overview) {
    const t=ids.find(x=>names(x)===line.Defense);
    assert.equal(line.Position,'All five positions');
    for(const p of positions){
      const stat={PTS:'pts',REB:'reb',AST:'ast','3PM':'pm'}[line[p+' stat']];
      assert.ok(stat);
      const val=source.dv[t][p][stat];
      assert.equal(+line[p+' per game'],val);
      assert.equal(+line[p+' rank'],knownRank(ids.map(x=>source.dv[x][p][stat]),val));
      assert.ok(['Target','Watch','Neutral','Tough'].includes(line[p+' rating']));
    }
  }
  for(const [i,k] of ['pts','reb','ast','pm','stl','blk'].entries()){
    b.setCat(i+1);
    for(const p of positions){
      b.setSort(p);
      const v=t=>source.dv[t][p][k];
      assert.deepEqual(b.rows().map(v),ids.map(v).sort((a,z)=>z-a));
      const t=b.rows()[0];
      b.click('tableBox','open',t,{'data-key':k,'data-pick':p});
      assert.equal(b.appState().drawer.t,t);
      assert.equal(b.appState().drawer.p,p);
      assert.equal(b.appState().drawer.k,k);
      b.verify();b.close();
    }
    const rows=await b.exportRows(),ordered=b.rows();
    for(const p of positions){
      const avg=ids.reduce((n,t)=>n+source.dv[t][p][k],0)/ids.length;
      rows.forEach((r,j)=>{
        const gap=source.dv[ordered[j]][p][k]-avg;
        assert.equal(r[p+' stat'],['PTS','REB','AST','3PM','STL','BLK'][i]);
        assert.ok(Math.abs(+r[p+' gap per game']-gap)<.00501);
        assert.ok(Math.abs(+r[p+' gap percent']-100*gap/avg)<.00501);
      });
    }
    b.verify();
  }
  b.setRole('ALL');
  assert.equal(b.button('windows',{'data-w':'1'}).attrs['aria-pressed'],'true');
});
test('watchlist and search keep the recommendations and CSV inside the selected scope',async()=>{
  const b=boot();
  b.setScope('league');b.pin('MIA');b.pin('IND');b.setScope('saved');
  assert.ok(!/Compare both sides|Tough matchup<\/span><b>/.test(b.$('insights').innerHTML));
  assert.ok((await b.exportRows()).every(r=>r.Scope==='Watchlist'&&!r['Game date ET']&&!r['Opposing offense']));
  b.select('search','Pacers');
  assert.deepEqual(b.rows(),['IND']);
  assert.deepEqual(b.$('insights').innerHTML.match(/data-open="\w+"/g),['data-open="IND"']);
  b.select('attack','DEN');
  assert.equal(b.rows().length,2);
  assert.ok((await b.exportRows()).every(r=>r.Scope.startsWith('Watchlist')&&r.Scope.endsWith('custom')&&r['Opposing offense']==='Denver Nuggets'));
  b.setRole('FIVE');b.setCat(3);b.select('search','MIA');b.open('MIA');
  assert.equal(b.appState().drawer.o,'DEN');assert.equal(b.appState().drawer.k,'ast');
  b.verify();b.close();
});
test('the selected category and fixed-season results stay visible on short-window cards',()=>{
  const b=boot();
  b.setWin(2);b.select('search','Lakers');
  const panel=text(b.$('insights').innerHTML);
  assert.match(panel,/Season/);assert.match(panel,/PG assists/i);
  b.setRole('PG');b.setCat(3);
  b.open('LAL','ast');assert.match(text(b.$('drawerInner').innerHTML),/9\.9/);
  b.verify();b.close();
});

test('Threes and rebounds carry through Team, All 5 and the individual positions',()=>{
 const b=boot();
 b.setCat(1);b.setRole('FIVE');assert.equal(b.appState().state.posCat,4);
 b.setRole('SF');b.setCat(2);b.setRole('ALL');assert.equal(b.appState().state.teamCat,2);
 b.setRole('C');assert.equal(b.appState().state.posCat,2);
 b.verify();
});

test('leader cards follow game, search, custom opponent and scope while retaining league ranks',()=>{
  const b=boot();
  function check(k){
    assert.equal(b.$('leaders').hidden,false);
    const cards=tagList(b.$('leaders').innerHTML).map(([,a])=>a).filter(a=>a['data-open']);
    assert.deepEqual(cards.map(a=>a['data-pick']),positions);
    for(const a of cards){
      const val=t=>source.dv[t][a['data-pick']][k];
      const max=Math.max(...b.rows().map(val));
      assert.equal(a['data-key'],k);
      assert.equal(val(a['data-open']),max);
      assert.ok(a['aria-label'].includes('#'+knownRank(ids.map(val),max)+' allowed'));
    }
  }
  check('ast');
  b.select('game',0);b.click('leaders','leader','stl');check('stl');
  b.select('search','Portland');assert.deepEqual(b.rows(),['POR']);check('stl');
  b.select('search','zzzz');assert.ok(b.$('leaders').hidden);
  b.setScope('league');b.click('leaders','leader','blk');check('blk');
  b.select('attack','DAL');check('blk');
  b.click('leaders','compare-leaders');
  assert.ok(b.$('leaders').hidden);assert.equal(b.appState().state.p,'FIVE');
  b.setSort('PF');
  const values=b.rows().map(t=>source.dv[t].PF.blk);
  assert.deepEqual(values,[...values].sort((x,y)=>y-x));b.verify();
});

test('a leader opens the right role and the five-position chart switches stats and positions',()=>{
  const b=boot();b.setScope('league');
  b.click('leaders','open','LAL',{'data-pick':'PG','data-key':'ast'});
  function active(p,k){
    const {drawer}=b.appState();
    assert.deepEqual([drawer.t,drawer.p,drawer.k],['LAL',p,k]);
    const bars=tagList(b.$('drawerInner').innerHTML).map(([,a])=>a).filter(a=>a.class?.startsWith('role-delta '));
    assert.deepEqual(bars.map(a=>a['data-drill']),positions);
    assert.deepEqual(bars.filter(a=>a['aria-pressed']==='true').map(a=>a['data-drill']),[p]);
    assert.ok(bars.every(a=>a['data-key']===k));b.verify();
  }
  active('PG','ast');
  b.drill('SG','ast');active('SG','ast');
  b.drill('SG','stl');active('SG','stl');
  b.click('drawerInner','role','PF');active('PF','stl');
  b.drill('PF','blk');active('PF','blk');b.close();
});

test('fantasy shows an escaped local roster, handles days off and keeps saved teams separate',()=>{
  const rosterKey='scoutboard.roster.v1';
  const storage=new Map([[favoriteKey,'["MIA"]'],[rosterKey,JSON.stringify([{name:'<Guard> & Co',team:'DEN',pos:'PG'}])]]);
  const b=boot(storage);
  b.setScope('fantasy');
  for(const id of ['board','filters','insights','leaders','empty'])assert.ok(b.$(id).hidden);
  assert.ok(!b.$('calendar').hidden&&!b.$('fantasy').hidden);
  assert.equal(b.$('fy-modal').tag,'dialog');
  assert.match(b.$('fantasy').innerHTML,/&lt;Guard&gt; &amp; Co/);
  assert.doesNotMatch(b.$('fantasy').innerHTML,/<Guard>/);
  assert.match(b.$('fantasy').innerHTML,/data-date="2026-12-19"/);
  assert.match(b.$('fantasy').innerHTML,/Only 2 of 7 days covered/);
  assert.doesNotMatch(b.$('fantasy').innerHTML,/Best matchup this week\./);
  b.select('date','2026-12-24');b.verify();
  assert.match(b.$('fantasy').innerHTML,/Mon, Dec 21 to Sun, Dec 27 ET/);
  assert.doesNotMatch(b.$('fantasy').innerHTML,/days covered/);
  assert.match(b.$('fantasy').innerHTML,/Dec 24, off day/);
  assert.ok(b.$('empty').hidden&&b.$('insights').hidden&&b.$('leaders').hidden);
  b.setScope('slate');assert.ok(b.$('fantasy').hidden&&!b.$('empty').hidden);
  b.click('empty','next');assert.ok(!b.$('leaders').hidden&&!b.$('insights').hidden);
  b.setScope('saved');assert.deepEqual(b.rows(),['MIA']);
  assert.equal(storage.get(favoriteKey),'["MIA"]');b.verify();
});

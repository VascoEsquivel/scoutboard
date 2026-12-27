// No browser or dependencies required. Run node --test test.mjs test-engine.mjs from this directory.
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

import {assemble} from './build.mjs';
import {pageModel, rawAllowance} from './synthetic-league.mjs';
const html = assemble({fixture:true});
const shell = html.split('<body>')[1].split('<script')[0];
const script = html.split('<script>')[1].split('</script>')[0];
const jsonText = id => html.split('id="'+id+'" type="application/json">')[1].split('</script>')[0];
const source = JSON.parse(jsonText('payload'));
const ids = Object.keys(source.teams);
const names = t => source.teams[t][0];
const positions = ['PG','SG','SF','PF','C'], groups=['G','F','C'];
const groupOf={PG:'G',SG:'G',SF:'F',PF:'F',C:'C',G:'G',F:'F'}, plural={G:'Guards',F:'Forwards',C:'Centers'};
// What each defense allowed a group per game, straight from the packaged totals.
const raw=(t,p,k)=>rawAllowance(source.dv,t,groupOf[p],k);
const posStats = ['pts','reb','ast','pm','stl','blk','tov'];
const text = s => s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
const attrs = s => Object.fromEntries(Array.from(s.matchAll(/([\w-]+)(?:="([^"]*)")?/g),m=>[m[1],m[2]||'']));
const keyName = k => k.replace(/^data-/,'').replace(/-([a-z])/g,(_,a)=>a.toUpperCase());
const tagList = s => Array.from(s.matchAll(/<([\w-]+)\b([^>]*)>/g),m=>[m[1],attrs(m[2])]);
const compact = s => s.replace(/data:image\/svg\+xml;base64,[\w+/=]+/g,'embedded-mark');
const knownRank = (values,x) => 1 + values.filter(v=>v>x).length;
const favoriteKey='scoutboard.favorites.v2';
const createMatchupModel=vm.runInNewContext(fs.readFileSync(new URL('./model-runtime.js',import.meta.url),'utf8')+'\ncreateMatchupModel');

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

function boot(storage=new Map(), clock='2026-12-19T16:00:00-05:00', payload=source, globals={}) {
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
      // The roster form reads its fields by id. A select starts at its selected option.
      if(this.id==='fy-modal')for(const [,tag,a,rest] of this.html.matchAll(/<(input|select)\b([^>]*)>((?:<option\b[^>]*>[^<]*<\/option>)*)/g)){
        const data=attrs(a),field=new Node(tag,data);
        field.checked='checked' in data;
        if(tag==='select')field.value=rest.match(/value="([^"]*)" selected/)?.[1]??'';
        nodes.set(data.id,field);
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
  // Every page has an address bar, as in a browser, so every test also runs the code that keeps it current.
  // It is not the published address, so the release window makes no request.
  const address={protocol:'https:',hostname:'example.test',pathname:'/',search:'',hash:''},heard={};
  const page={location:address,addEventListener(k,cb){heard[k]=cb},history:{replaceState(_,title,url){address.hash=new URL(url,'https://example.test').hash}}};
  const scope=vm.createContext({document:doc,console,Date:FixedDate,Blob,window:page,...globals,
    localStorage:{getItem:k=>storageAccess().get(k)??null, setItem:(k,v)=>storageAccess().set(k,v)},
    URL:{createObjectURL:b=>{csvBlob=b;return 'blob:mock'},revokeObjectURL(){}},
    setTimeout:()=>1,clearTimeout(){}});
  vm.runInContext(script,scope,{timeout:5000});
  const appState=()=>JSON.parse(vm.runInContext('JSON.stringify({state,drawer})',scope));
  const rows=()=>Array.from($('tableBox').innerHTML.matchAll(/class="teamline" data-open="(\w+)"/g),r=>r[1]);
  const sorted=()=>appState().state.sort;
  const route=()=>{
    const {scope:view,p,posCat}=appState().state;
    return view!=='slate'?'#'+view:p==='THREE'&&posCat?'#'+['points','rebounds','assists','threes','steals','blocks'][posCat-1]:'';
  };
  const verify=()=>{
    for(const id of ['courtView','formView','lockView','leaders','fantasy','insights','tableBox','drawerInner','guideContent','facts','tabs','windows','empty']) {
      const part=$(id).innerHTML;
      assert.ok(!/undefined|NaN|Infinity|\uFFFD|\bnull\b/.test(part),'Bad rendering in '+id+': '+text(part).slice(0,140));
    }
    assert.equal(new Set(rows()).size,rows().length);
    assert.equal(address.hash,route(),'The address names the view');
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
  return {$,rows,button,click,select,verify,sorted,appState,exportRows,latestCsv:()=>csvBlob.text(),
    follow:hash=>{address.hash=hash;heard.hashchange()},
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

test('linked planner shows distinct player FP, expanded weights and CSV columns while waivers stay grouped',async()=>{
  const date=Object.keys(source.games).find(d=>source.games[d].length),team=source.games[date][0][0];
  const stats={pts:100,ast:20,reb:40,pm:4,stl:2,blk:1,tov:5,oreb:12,dd:2,td:1,tf:1,ff:0};
  const make=(name,pts)=>({name,team,group:'G',n:5,min:150,recent:[30,30,30],last:source.boxDate,
    splits:5,splitMin:150,foulGames:5,totals:{...stats,pts}});
  const payload={...source,playerForm:{season:2027,through:source.boxDate,foulDate:source.boxDate,
    splitKeys:['oreb'],players:[make('Green',100),make('Blue',50)],
    portraits:[[team,'Green',701],[team,'Blue',702],[team,'Reserved',703]]}};
  const scoring={weights:{pts:.75,reb:1,ast:1,pm:0,stl:1,blk:1,tov:-1},extra:{oreb:1,dd:2,td:4,tf:-2,ff:-2},excluded:[]};
  const link={label:'Roster',name:'League',owner:'123456789012',member:'123456789012',rosterId:1,leagueId:'222222222222',
    season:'2026',selected:true,mode:'sleeper',syncedAt:1,directoryAt:1,scoring,missing:[],
    players:['Green','Blue','Reserved'].map((name,i)=>({pid:String(i+1),name,team,pos:'PG',positions:['PG'],slot:i===2?'IR':'Starter'}))};
  const storage=new Map([['scoutboard.sleeper.v1',JSON.stringify(link)]]);
  const b=boot(storage,date+'T05:00:00Z',payload);
  b.setScope('fantasy');
  b.select('date',date);
  const host=b.$('fantasy');
  host.querySelector=()=>null;
  const press=dataset=>{b.$('fy-modal').querySelector=()=>null;host.slots.click({target:{closest:()=>({dataset})}})};
  press({f:'days',v:'1'});b.verify();
  assert.match(host.innerHTML,/Player projections/);
  assert.doesNotMatch(host.innerHTML,/Reserved/);
  assert.equal((host.innerHTML.match(/class="fy-photo"/g)||[]).length,2);
  assert.match(host.innerHTML,/data-athlete="701" referrerpolicy="no-referrer" loading="lazy"/);
  assert.match(host.innerHTML,/https:\/\/a\.espncdn\.com\/i\/headshots\/nba\/players\/full\/702\.png/);
  assert.doesNotMatch(host.innerHTML,/703\.png/);
  press({f:'photos'});
  assert.doesNotMatch(host.innerHTML,/class="fy-photo"/);
  assert.equal(storage.get('scoutboard.photos.v1'),'off');
  press({f:'photos'});
  assert.equal(storage.get('scoutboard.photos.v1'),'on');
  assert.match(host.innerHTML,/Combined position totals/);
  const cells=[...host.innerHTML.matchAll(/class="fy-game fy-player [^"]+"[^>]*aria-label="([^"]+)"/g)];
  assert.equal(cells.length,2);
  assert.match(cells[0][1],/Green.+30\.2 projected FP/);
  assert.match(cells[1][1],/Blue.+22\.7 projected FP/);
  press({f:'game',v:'0',date});
  const detail=b.$('fy-modal').innerHTML;
  assert.match(detail,/Projected fantasy points/);
  assert.match(detail,/loading="eager"[^>]+\/701\.png/);
  assert.match(detail,/Offensive rebounds/);assert.match(detail,/Technical fouls/);
  assert.match(detail,/Position totals · all players combined/);
  assert.doesNotMatch(detail,/undefined|NaN|Infinity/);
  press({f:'cancel'});b.$('export').click();
  const [header,...lines]=(await b.latestCsv()).split('\r\n').map(x=>x.slice(1,-1).split('","'));
  assert.ok(lines.every(x=>x.length===header.length));
  assert.equal(lines[0][header.indexOf('Player FP')],'30.200');
  assert.ok(lines.filter(row=>row[0]==='Waivers').every(row=>row[header.indexOf('Player FP')]===''));
});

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
    assert.deepEqual(Object.keys(source.dv[t]),['n',...groups]);
    assert.ok(source.dv[t].n>=10);
    for(const g of groups) for(const k of posStats)assert.ok(Number.isSafeInteger(source.dv[t][g][k])&&source.dv[t][g][k]>=0);
    for(const w of [0,1,2]){
      const a=source.box[t].windows[w];
      assert.ok(a.n>0&&a.n<=[source.box[t].gp,10,5][w]);
      assert.ok(Math.abs(a.or+a.dr-a.reb)<.11);
      const off=[source.off,source.off10,source.off5][w][t];
      assert.ok(off.pm<=off.pa && off.or<=off.reb);
    }
  }
  assert.deepEqual([source.positionDate,source.pos],['2026-12-18',undefined]);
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
  const splits={astg:['G','ast'],rebg:['G','reb'],rebf:['F','reb'],rebc:['C','reb']};
  for(const [i,keys] of [['pm','pa','pct','reb','or','astg','oa','wa','bpp','rpp'],['pm','pa','pct','om','oa','op','wm','wa','wp'],['reb','or','dr','rebg','rebf','rebc'],['oa','om','op','wa','wm','wp'],['bpp','bvol','bfreq','rpp','rvol','rfreq']].entries()){
    b.setCat(i);
    for(const w of i===4?[0]:[0,1,2]){
      if(i!==4)b.setWin(w);else assert.match(b.$('windows').innerHTML,/Season only/);
      for(const k of keys){
        b.setSort(k);assert.equal(b.sorted(),k);
        const v=t=>splits[k]?raw(t,...splits[k]).v:source.box[t].windows[w][k]??source.box[t][k];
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
  assert.match(b.$('tableBox').innerHTML,/<b>#1<\/b><small>18\.0<\/small>/);
  b.click(null,'mode','value');
  assert.match(b.$('tableBox').innerHTML,/<b>18\.0<\/b><small>#1<\/small>/);
});

test('three position buttons, stat-specific recommendations and all 630 cell values',()=>{
  const b=boot();b.setScope('league');b.setWin(2);
  assert.deepEqual(tagList(b.$('positions').innerHTML).map(([,a])=>a['data-position']),['ALL','THREE',...groups]);
  assert.equal(text(b.$('positions').innerHTML),'Team All 3 Guards Forwards Centers');
  // A spoken name holds the words on the button, so voice control finds it.
  for(const [,tag,shown] of b.$('positions').innerHTML.matchAll(/<button\b([^>]*)>([^<]+)</g))assert.ok(attrs(tag)['aria-label'].includes(shown),shown);
  for(const p of groups){
    b.setRole(p);
    assert.ok(b.$('explain').innerHTML.includes('<b>'+plural[p]+'</b>'));
    assert.match(b.$('windows').innerHTML,/Season only/);
    b.setCat(0);
    for(const k of posStats){
      b.setSort(k);
      const v=t=>raw(t,p,k).v;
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
  b.drill('G','ast');assert.match(detail(),/18\.0/);assert.match(detail(),/Season · 27 games through Dec 18/);
  assert.match(detail(),/These totals combine all opposing guards\./);
  for(const p of groups)for(const k of ['pts','reb','ast','pm','stl','blk','tov']){
    b.drill(p,k);b.verify();
    assert.match(detail(),/Season · 27 games through Dec 18/,p+' '+k);
  }
  b.drill('G','tov');assert.match(detail(),/Turnover risk Season · 27 games/);
  assert.match(detail(),/excluded from target/);
  for(const p of ['ALL',...groups]){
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
    b.drill('G','pm');assert.ok(!b.$('drawerInner').innerHTML.includes('CHI offense'));
    b.click('drawerInner','side','CHI');
    assert.equal(b.appState().drawer.o,'DAL');
    b.close();
  }
  b.select('attack','');assert.equal(b.rows().length,30);
  b.setScope('slate');assert.equal(b.$('attackfield').hidden,true);
});

test('each view has an address that opens it again and says nothing about the visitor',()=>{
  const b=boot(new Map([['scoutboard.roster.v1',JSON.stringify([{name:'Private Name',team:'DEN',pos:'PG'}])]])),seen=[];
  for(const scope of ['league','court','fantasy','saved','lock','form','slate']){b.setScope(scope);b.verify();seen.push(['#'+scope,b.appState().state])}
  b.setRole('THREE');b.verify();
  for(let i=1;i<=6;i++){b.setCat(i);b.verify()}
  b.setRole('G');b.verify();
  for(const [hash,{scope}] of seen){b.follow(hash);assert.equal(b.appState().state.scope,scope);b.verify()}
  for(const [hash,k] of [['points','pts'],['rebounds','reb'],['assists','ast'],['threes','pm'],['steals','stl'],['blocks','blk']]){
    b.follow('#'+hash);b.verify();
    assert.equal(b.appState().state.p,'THREE');
    assert.ok(b.$('explain').innerHTML.includes(' by position</b>'));
    assert.match(b.$('tableBox').innerHTML,new RegExp('data-key="'+k+'"'));
  }
  // Old or damaged links open the daily matchups.
  for(const hash of ['#PG','#positions','#constructor','']){b.follow(hash);assert.deepEqual([b.appState().state.scope,b.appState().state.p],['slate','ALL'])}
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
  b.setRole('G');b.setCat(3);b.setSort('ast');
  const guards=await b.exportRows();
  assert.equal(guards[0].Defense,'Los Angeles Lakers');
  assert.equal(guards[0].Position,'Guards');
  assert.equal(guards[0]['Assists (Season)'],'18.0');
  assert.equal(guards[0]['AST rank'],'1');
  assert.ok(guards.every(x=>x['Matching offense']===''&&x['Offense rank']===''&&x['Offense window']===''));
  b.verify();
});


test('All 3 compares each group’s ranks, sorts by group, drills into the exact stat and exports each group',async()=>{
  const b=boot();
  b.setWin(1);b.setRole('THREE');
  assert.match(b.$('windows').innerHTML,/Season only/);
  assert.match(b.$('tableBox').innerHTML,/class="bigtable threetable/);
  assert.equal(b.$('tableBox').innerHTML.match(/cell pcell/g).length,24);
  const card=tagList(b.$('insights').innerHTML).find(([tag])=>tag==='button')[1];
  b.click('insights','open',card['data-open']);
  assert.equal(b.appState().drawer.k,card['data-key']);
  assert.equal(b.appState().drawer.p,card['data-pick']);
  b.close();
  b.select('game',0);b.verify();b.setScope('league');
  b.setSort('G');
  const overview=await b.exportRows();
  for(const line of overview) {
    const t=ids.find(x=>names(x)===line.Defense);
    assert.equal(line.Position,'All 3 positions');
    for(const p of groups){
      const name=plural[p],stat={PTS:'pts',REB:'reb',AST:'ast','3PM':'pm'}[line[name+' stat']];
      assert.ok(stat);
      const {v,rank}=raw(t,p,stat);
      assert.equal(line[name+' per game'],v.toFixed(1));
      assert.equal(+line[name+' rank'],rank);
      assert.ok(['Target','Watch','Neutral','Tough'].includes(line[name+' rating']));
    }
  }
  for(const [i,k] of ['pts','reb','ast','pm','stl','blk'].entries()){
    b.setCat(i+1);
    for(const p of groups){
      b.setSort(p);
      const v=t=>raw(t,p,k).v;
      assert.deepEqual(b.rows().map(v),ids.map(v).sort((a,z)=>z-a));
      const t=b.rows()[0];
      b.click('tableBox','open',t,{'data-key':k,'data-pick':p});
      assert.equal(b.appState().drawer.t,t);
      assert.equal(b.appState().drawer.p,p);
      assert.equal(b.appState().drawer.k,k);
      b.verify();b.close();
    }
    const rows=await b.exportRows(),ordered=b.rows();
    for(const p of groups){
      rows.forEach((r,j)=>{
        const {v,avg,lift}=raw(ordered[j],p,k),name=plural[p];
        assert.equal(r[name+' stat'],['PTS','REB','AST','3PM','STL','BLK'][i]);
        assert.ok(Math.abs(+r[name+' gap per game']-(v-avg))<.00501);
        assert.ok(Math.abs(+r[name+' gap percent']-lift)<.00501);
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
  b.setRole('THREE');b.setCat(3);b.select('search','MIA');b.open('MIA');
  assert.equal(b.appState().drawer.o,'DEN');assert.equal(b.appState().drawer.k,'ast');
  b.verify();b.close();
});
test('the selected category and fixed-season results stay visible on short-window cards',()=>{
  const b=boot();
  b.setWin(2);b.select('search','Lakers');
  const panel=text(b.$('insights').innerHTML);
  assert.match(panel,/Season/);assert.match(panel,/Guard assists/i);
  b.setRole('G');b.setCat(3);
  b.open('LAL','ast');assert.match(text(b.$('drawerInner').innerHTML),/18\.0/);
  b.verify();b.close();
});

test('Threes and rebounds carry through Team, All 3 and the individual positions',()=>{
 const b=boot();
 b.setCat(1);b.setRole('THREE');assert.equal(b.appState().state.posCat,4);
 b.setRole('F');b.setCat(2);b.setRole('ALL');assert.equal(b.appState().state.teamCat,2);
 b.setRole('C');assert.equal(b.appState().state.posCat,2);
 b.verify();
});

test('leader cards follow game, search, custom opponent and scope while retaining league ranks',()=>{
  const b=boot();
  function check(k){
    assert.equal(b.$('leaders').hidden,false);
    const cards=tagList(b.$('leaders').innerHTML).map(([,a])=>a).filter(a=>a['data-open']);
    assert.deepEqual(cards.map(a=>a['data-pick']),groups);
    for(const a of cards){
      const val=t=>raw(t,a['data-pick'],k).v;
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
  assert.ok(b.$('leaders').hidden);assert.equal(b.appState().state.p,'THREE');
  b.setSort('F');
  const values=b.rows().map(t=>raw(t,'F','blk').v);
  assert.deepEqual(values,[...values].sort((x,y)=>y-x));b.verify();
});

test('a leader opens the right group and the chart of all three switches stats and groups',()=>{
  const b=boot();b.setScope('league');
  b.click('leaders','open','LAL',{'data-pick':'G','data-key':'ast'});
  function active(p,k){
    const {drawer}=b.appState();
    assert.deepEqual([drawer.t,drawer.p,drawer.k],['LAL',p,k]);
    const bars=tagList(b.$('drawerInner').innerHTML).map(([,a])=>a).filter(a=>a.class?.startsWith('role-delta '));
    assert.deepEqual(bars.map(a=>a['data-drill']),groups);
    assert.deepEqual(bars.filter(a=>a['aria-pressed']==='true').map(a=>a['data-drill']),[p]);
    assert.ok(bars.every(a=>a['data-key']===k));b.verify();
  }
  active('G','ast');
  b.drill('C','ast');active('C','ast');
  b.drill('C','stl');active('C','stl');
  b.click('drawerInner','role','F');active('F','stl');
  b.drill('F','blk');active('F','blk');b.close();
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

test('waivers filter by group, and one opens the roster form for its team',()=>{
  const storage=new Map(),b=boot(storage),host=b.$('fantasy');
  const press=(f,v)=>{b.$('fy-modal').querySelector=()=>null;host.slots.click({target:{closest:()=>({dataset:{f,v}})}})};
  host.querySelector=()=>null;
  b.setScope('fantasy');b.select('date','2026-12-22');
  assert.deepEqual(Array.from(host.innerHTML.matchAll(/data-f="pos" data-v="(\w+)" aria-pressed="\w+">(\w+)</g),x=>x[1]+' '+x[2]),['Any Any','G Guards','F Forwards','C Centers']);
  const list=v=>{
    press('pos',v);
    while(/Show \d+ more/.test(host.innerHTML))press('more');
    const rows=Array.from(host.innerHTML.matchAll(/data-f="pick" data-v="(\d+)" title="Add a player from ([^"]+)">[\s\S]*?<em>(\w+)<\/em>/g),x=>({v:x[1],team:x[2],g:x[3]}));
    assert.equal(rows.length,+host.innerHTML.match(/Waiver targets <span class="fy-count">(\d+)/)[1]);
    return rows;
  };
  const name=x=>x.team+' '+x.g,all=list('Any').map(name);
  assert.equal(new Set(all).size,all.length);
  for(const g of groups){
    const rows=list(g);
    assert.ok(rows.length>5,g);
    assert.deepEqual(rows.map(name),all.filter(x=>x.endsWith(' '+g)));
    // ESPN's group does not say which guard, so only a center arrives with a role.
    const [row]=rows,code=ids.find(t=>source.teams[t][0]===row.team),only=g==='C'?'C':'';
    press('pick',row.v);
    assert.deepEqual([b.$('fy-team').value,b.$('fy-position').value],[code,only]);
    for(const pos of positions)assert.deepEqual([b.$('fy-role-'+pos).checked,b.$('fy-role-'+pos).disabled],[pos===only,pos===only]);
    const pos=positions.findLast(x=>groupOf[x]===g);
    b.$('fy-name').value='New '+g;b.$('fy-position').value=pos;
    host.slots.change({target:{id:'fy-position',value:pos}});
    host.slots.submit({preventDefault(){},target:{dataset:{action:'player'},querySelector:()=>assert.fail('Form refused '+g)}});
    assert.deepEqual(JSON.parse(storage.get('scoutboard.roster.v1')).at(-1),{name:'New '+g,team:code,pos});
    assert.ok(host.innerHTML.includes('<b>New '+g+'</b><small>'+code+' / '+pos+' / Edit</small>'));
    b.verify();
  }
});

test('with a model on, position views show the adjusted gap beside the raw allowance and team views stay as they were',async()=>{
  const payload={...source,model:pageModel(ids)},model=createMatchupModel(payload);
  const b=boot(new Map(),undefined,payload),plain=boot(),rate=(t,p,k)=>model.rate(t,groupOf[p],k,raw(t,p,k));
  const cell=(t,p,k)=>b.$('tableBox').innerHTML.split('data-open="'+t+'" data-key="'+k+'" data-pick="'+p+'"').at(-1).split('</button>')[0];
  // Team tabs without a position stat are untouched.
  for(const i of [1,3,4]){
    for(const page of [b,plain]){page.setScope('league');page.setCat(i)}
    assert.equal(b.$('tableBox').innerHTML,plain.$('tableBox').innerHTML);
    assert.equal(b.$('insights').innerHTML,plain.$('insights').innerHTML);
    assert.equal(b.$('footnotes').textContent,plain.$('footnotes').textContent);
    b.verify();
  }
  b.setRole('THREE');
  for(const [i,k] of ['pts','reb','ast','pm','stl','blk'].entries()){
    b.setCat(i+1);
    for(const p of groups)for(const t of ids){
      const shown=rate(t,p,k),html=cell(t,p,k),{v,rank}=raw(t,p,k);
      assert.ok(html.includes('<b>'+v.toFixed(1)+'</b><small>'+shown.text+'</small>'),t+' '+p+' '+k);
      assert.ok(html.includes('Raw allowance '+v.toFixed(1)+', #'+rank+' of 30'));
      assert.ok(html.includes(shown.text+' adjusted, '+shown.likely+'. '+shown.label+'.'));
    }
    b.verify();
    const rows=await b.exportRows(),order=b.rows();
    for(const p of groups)rows.forEach((row,j)=>{
      const shown=rate(order[j],p,k),name=plural[p];
      assert.ok(Math.abs(+row[name+' adjusted gap percent']-shown.lift)<.00501);
      assert.equal(row[name+' likely real percent'],shown.sure===null?'':String(shown.sure));
      assert.equal(row[name+' rating'],shown.tier);
    });
  }
  // One position: the top card, the table and the breakdown agree with the model.
  for(const p of groups){
    b.setRole(p);b.setCat(3);
    const [first]=tagList(b.$('insights').innerHTML).filter(([tag])=>tag==='button').map(([,a])=>a);
    const shown=rate(first['data-open'],p,'ast'),card=text(b.$('insights').innerHTML);
    assert.match(card,/Raw allowance .* Adjusted gap .* Likely real/);
    assert.ok(card.includes(shown.text));
    assert.ok(ids.every(t=>rate(t,p,'ast').tier!=='Target')||shown.tier==='Target');
    b.click('insights','open',first['data-open']);
    const detail=text(b.$('drawerInner').innerHTML);
    assert.ok(detail.includes(shown.text+' Adjusted for opponents '+shown.likely.replace(/^./,c=>c.toUpperCase())),detail.slice(0,400));
    assert.ok(detail.includes('These totals combine all opposing '+shown.who+'.')&&detail.includes('(raw)'));
    b.verify();b.close();
    const rows=await b.exportRows();
    assert.ok(rows.every(r=>/^-?\d/.test(r['Adjusted gap percent'])));
  }
  assert.match(b.$('footnotes').textContent,/adds the gap after adjusting for opponents\. Season through Dec 18\./);
  b.$('notes').click();
  const guide=text(b.$('guideContent').innerHTML);
  assert.match(guide,/Position ratings .+ using the raw allowance, and need an adjusted gap in the same direction\. .+ Edge means/);
  assert.doesNotMatch(guide,/Still under review/);
  b.verify();b.click('guideContent','close');
  plain.$('notes').click();
  assert.doesNotMatch(plain.$('guideContent').innerHTML,/Position ratings|adjusted gap/i);
});

test('with a model on, My week shows each game’s adjusted gap and how the pick compares with the next best game',()=>{
  const roster=ids.slice(0,12).flatMap((team,i)=>({id:'p'+i,name:'Player '+i,team,pos:positions[i%5]}));
  const open=(picks,rule)=>{
    const payload={...source,model:pageModel(ids,{picks},rule)},b=boot(new Map([['scoutboard.roster.v1',JSON.stringify(roster)]]),undefined,payload);
    b.setScope('fantasy');b.select('date','2026-12-22');b.verify();
    return {b,html:b.$('fantasy').innerHTML,model:createMatchupModel(payload)};
  };
  const sleeper={pts:.5,reb:1,ast:1,pm:.5,stl:2,blk:2,tov:-1};
  for(const picks of [true,false]){
    const {html,model}=open(picks),calls=Array.from(html.matchAll(/<span class="fy-call">([^<]+)<\/span>/g),x=>x[1]);
    assert.ok(calls.length>=roster.length);
    assert.ok(calls.every(c=>(picks?/^(Edge|Lean) \d\d% over \w{3}$|^Toss-up \d\d% with \w{3}$/:/^Toss-up with \w{3}$/).test(c)),calls.join('; '));
    assert.doesNotMatch(html,/Close call|Tied/);
    for(const p of roster)for(const [day,games] of Object.entries(source.games)){
      if(day<'2026-12-21'||day>'2026-12-27')continue;
      const game=games.find(g=>g.slice(0,2).includes(p.team));
      if(!game)continue;
      const opp=game[0]===p.team?game[1]:game[0],shown=model.rate(opp,groupOf[p.pos],sleeper);
      assert.ok(html.includes(opp)&&html.includes(shown.text),p.team+' '+opp);
    }
    assert.match(html,/Edge means a typi/);
  }
  assert.match(text(open(false,{stats:'strict',fp:'strict'}).html),/Targets/);
});

test('with a model on, All 3 names the group with the best label and then the largest adjusted gap, and its key follows the labels',async()=>{
  const payload={...source,model:pageModel(ids)},model=createMatchupModel(payload),b=boot(new Map(),undefined,payload),named=new Set();
  const key=()=>b.$('scale').innerHTML.replaceAll('<b></b>','*').replace(/\s+/g,' '),tiers=['Tough','Neutral','Watch','Target'];
  b.setScope('league');
  assert.equal(key(),'Fewer ***** More allowed');
  b.setRole('THREE');
  assert.equal(key(),'Tough *<b hidden></b>*** Target');
  for(const [i,k] of ['pts','reb','ast','pm','stl','blk'].entries()){
    b.setCat(i+1);
    const rows=await b.exportRows(),order=b.rows();
    rows.forEach((row,j)=>{
      const t=order[j],[p]=row['Recommended stat'],rate=x=>model.rate(t,x,k,raw(t,x,k)),level=x=>tiers.indexOf(rate(x).tier);
      assert.ok(row['Recommended stat'].startsWith({G:'Guard ',F:'Forward ',C:'Center '}[p]));
      named.add(p);
      assert.ok(groups.every(x=>level(x)<level(p)||level(x)===level(p)&&rate(x).lift<=rate(p).lift),[t,p,k].join(' '));
      // Colours: orange Target, brown Watch, grey Neutral, teal Tough. The fourth shade is not used.
      for(const x of groups){
        const heat={Target:1,Watch:2,Neutral:3,Tough:5}[rate(x).tier];
        assert.match(b.$('tableBox').innerHTML,new RegExp('pcell heat'+heat+' [^>]*><button data-open="'+t+'" data-key="'+k+'" data-pick="'+x+'"'));
      }
    });
    assert.match(b.$('footnotes').textContent,/Colors follow the label\./);
  }
  assert.deepEqual([...named].sort(),[...groups].sort());
  // One position shows raw allowances, coloured by size as before. So does a page without a model.
  b.setRole('G');assert.equal(key(),'Fewer ***** More allowed');
  const plain=boot();
  plain.setScope('league');plain.setRole('THREE');
  assert.equal(plain.$('scale').innerHTML,b.$('scale').innerHTML);
});

test('with a model on, a tough matchup leads by adjusted gap, and a label under review reads the same in cards, windows and exports',async()=>{
  const review={targets:{stats:false,fp:false}},hardest=new Set();
  let tough=0,early=0;
  for(const on of [{},review]){
    const payload={...source,model:pageModel(ids,on)},model=createMatchupModel(payload),b=boot(new Map(),undefined,payload);
    const rate=(t,p,k)=>model.rate(t,groupOf[p],k,raw(t,p,k));
    for(const day of ['2026-12-19','2026-12-21','2026-12-23'])for(const p of [...groups,'THREE']){
      b.setScope('slate');b.select('date',day);b.setRole(p);
      for(const [i,game] of source.games[day].entries()){
        b.select('game',i);
        const cards=tagList(b.$('insights').innerHTML).filter(([tag])=>tag==='button').map(([,a])=>a),shown=text(b.$('insights').innerHTML);
        const label=a=>rate(a['data-open'],a['data-pick'],a['data-key']).label;
        if(p!=='THREE')assert.ok(cards.every(a=>a['data-pick']===p));
        assert.ok(shown.includes(label(cards[0])==='Target'?'Top target':label(cards[0])==='Watch'?'Worth watching':label(cards[0])==='Neutral'?'No clear edge':label(cards[0])==='Tough'?'Tough matchup':label(cards[0])));
        early+=label(cards[0])==='Watch (under review)';
        const last=cards.at(-1);
        if(!/counter/.test(last.class)||!b.$('insights').innerHTML.split('class="counter"')[1].includes('eyebrow tough'))continue;
        tough++;
        const others=game.slice(0,2).flatMap(t=>(p==='THREE'?groups:[p]).flatMap(g=>['pts','reb','ast','pm'].map(k=>({t,g,k})))).filter(x=>!cards.slice(0,-1).some(c=>c['data-open']===x.t&&c['data-pick']===x.g&&c['data-key']===x.k)).map(x=>rate(x.t,x.g,x.k)).filter(r=>r.tier==='Tough');
        assert.equal(rate(last['data-open'],last['data-pick'],last['data-key']).lift,Math.min(...others.map(r=>r.lift)));
        if(p==='THREE')hardest.add(last['data-pick']);
      }
      b.verify();
    }
    b.setScope('league');
    for(const p of ['G','C','THREE']){
      b.setRole(p);b.setCat(3);
      const rows=await b.exportRows(),order=b.rows();
      rows.forEach((row,j)=>{
        const role=p==='THREE'?row['Recommended stat'][0]:p;
        assert.equal(row.Rating,rate(order[j],role,'ast').label);
        if(p==='THREE')for(const x of groups)assert.equal(row[plural[x]+' rating'],rate(order[j],x,'ast').label);
      });
      const target=order.find((t,j)=>/review/.test(rows[j].Rating));
      assert.equal(!!target,on===review);
      if(!target)continue;
      const row=b.$('tableBox').innerHTML.split('data-open="'+target+'"').join(' ');
      assert.match(row,/<span class="tier watch">Watch \(under review\)<\/span>/);
      b.open(target,'ast');
      assert.match(b.$('drawerInner').innerHTML,/<span class="tier watch">Watch \(under review\)<\/span>/);
      b.close();
    }
  }
  assert.ok(tough>10&&early>10,tough+' '+early);
  assert.deepEqual([...hardest].sort(),[...groups].sort());
});

test('with a model on, teams that share a raw value are not said to share a rating rank',()=>{
  const b=boot(new Map(),undefined,{...source,model:pageModel(ids)}),plain=boot(),said='The rating uses their shared rank.';
  let ties=0;
  for(const page of [b,plain]){page.setScope('league');page.setRole('G');page.setCat(4)}
  for(const t of ids){
    for(const page of [b,plain])page.open(t,'pm');
    const [now,before]=[b,plain].map(page=>page.$('drawerInner').innerHTML);
    assert.equal(now.includes('teams share this value'),before.includes('teams share this value'));
    assert.equal(before.includes(said),before.includes('teams share this value'));
    assert.ok(!now.includes(said));
    ties+=before.includes(said);
    b.close();plain.close();
  }
  assert.ok(ties);
});

test('team totals and position numbers each mark the slates they cover, and the release window dates both',()=>{
  const start='2026-12-19',through='2026-12-21',model=pageModel(ids),history={through,games:[]},later={...source,positionDate:through};
  assert.ok(source.positionDate<start&&source.boxDate<start);
  const page=(payload,day)=>{const b=boot(new Map(),day+'T17:30:00Z',payload);b.select('date',day);return b};
  const says=(payload,day,scope)=>{const b=page(payload,day);if(scope==='role')b.setRole('G');else if(scope)b.setScope(scope);b.verify();return b.$('callout').textContent.match(/Historical slate.*/)?.[0]??''};
  for(const payload of [later,{...later,model}])for(const scope of ['role','court','fantasy']){
    assert.deepEqual(['2026-12-20','2026-12-21','2026-12-22'].map(day=>!!says(payload,day,scope)),[true,true,false],scope);
    if(scope!=='role')assert.equal(says(payload,through,scope),'Historical slate. The position averages'+(payload.model?' and ratings':'')+' include results through the listed date.');
  }
  // Team totals have their own cutoff.
  assert.equal(says({...later,model},'2026-12-20'),'');
  assert.ok(says({...source,boxDate:'2026-12-20'},'2026-12-20'));
  assert.equal(says({...source,boxDate:'2026-12-20'},'2026-12-20','role'),'');
  const b=page({...later,model,history},'2026-12-22');
  for(const scope of ['court','fantasy']){b.setScope(scope);assert.match(text(b.$('facts').innerHTML),/Position stats through Dec 21/)}
  b.setScope('form');assert.doesNotMatch(b.$('facts').innerHTML,/Position/);
  const release=payload=>{const x=page(payload,'2026-12-22');x.$('release').click();return text(x.$('editionInfo').innerHTML)};
  assert.match(release({...later,model,history}),/Form through Dec 21, 2026 Adjusted gaps through Dec 21, 2026 .*Positions through Dec 21, 2026/);
  assert.match(release({...source,model:null,history}),/Adjusted gaps through Model paused .*Positions through Dec 18, 2026/);
  assert.match(release({...source,dv:null,positionDate:null,history}),/Adjusted gaps through Model paused .*Positions through Unavailable/);
  assert.doesNotMatch(release({...source,model:null}),/Adjusted gaps/);
});

test('with a model on, a game window names the board’s pick, also when one opponent comes twice, and says when a label decided it',()=>{
  const roster=['CHI','MIA','WAS','CLE','DEN','PHI'].flatMap(team=>positions.map(pos=>({id:team+pos,name:team+' '+pos,team,pos}))),sleeper={pts:.5,reb:1,ast:1,pm:.5,stl:2,blk:2,tov:-1};
  const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],order=['Tough','Neutral','Watch','Target'];
  let twice=0,labels=0,reasons=0;
  for(const picks of [true,false]){
    const payload={...source,model:pageModel(ids,{picks})},model=createMatchupModel(payload),b=boot(new Map([['scoutboard.roster.v1',JSON.stringify(roster)]]),undefined,payload);
    b.setScope('fantasy');b.select('date','2026-12-22');
    const entries=b.$('fantasy').innerHTML.split('<article class="fy-grid fy-entry">').slice(1,roster.length+1).map(x=>x.split('</article>')[0]);
    b.$('fy-modal').querySelector=()=>null;
    for(const html of entries){
      const [,team,pos]=html.match(/<b>([A-Z]{3}) (PG|SG|SF|PF|C)<\/b>/),[,v,date]=html.match(/class="fy-strong" data-f="game" data-v="(\d+)" data-date="([\d-]+)"/);
      const games=Array.from(html.matchAll(/class="fy-game [^"]*" data-f="game" data-v="\d+" data-date="([\d-]+)"/g),x=>x[1]).map(d=>{
        const [away,home]=source.games[d].find(g=>g.slice(0,2).includes(team)),opp=away===team?home:away;
        return {d,opp,at:home===team?'vs':'@',rate:model.rate(opp,groupOf[pos],sleeper,raw(opp,pos,sleeper))};
      });
      const ahead=(x,y)=>(picks?0:order.indexOf(x.rate.tier)-order.indexOf(y.rate.tier))||x.rate.lift-y.rate.lift;
      const best=games.reduce((x,y)=>ahead(y,x)>1e-9?y:x);
      assert.equal(best.d,date);
      if(games.filter(g=>g.opp===best.opp).length>1)twice++;
      for(const g of games){
        b.$('fantasy').slots.click({target:{closest:()=>({dataset:{f:'game',v,date:g.d}})}});
        const note=text(b.$('fy-modal').innerHTML.match(/<aside class="fy-decision">[\s\S]*?<\/aside>/)[0]),rival=g.d===best.d?games.filter(x=>x!==best).reduce((x,y)=>ahead(y,x)>1e-9?y:x):g;
        // With its own chance to be the better game, not the other game's.
        assert.ok(note.includes(model.call(groupOf[pos],sleeper,best.opp,rival.opp).text+' · '+days[new Date(date).getUTCDay()]+' '+best.at+' '+best.opp),team+' '+pos+' '+g.d+': '+note);
        // The words after the two gaps say why: a label, or the stat that adds the most to the difference.
        const labelled=note.includes('Picks go by label before size: '+best.rate.tier+' against '+best.opp+', '+rival.rate.tier+' against '+rival.opp+'.');
        assert.equal(labelled,best.rate.lift<rival.rate.lift-1e-9,note);
        labels+=labelled;reasons+=/ add \d/.test(note);
        assert.ok(!labelled||!/ add \d/.test(note));
      }
    }
    b.verify();
  }
  assert.ok(twice&&labels&&reasons,[twice,labels,reasons].join(' '));
});

test('a page without a model says so where position ratings appear, and nowhere else',()=>{
  const real=fs.readFileSync(new URL('./index.html',import.meta.url),'utf8');
  // The release may lack position numbers, so these come from the fixture.
  const live={...JSON.parse(real.split('id="payload" type="application/json">')[1].split('</script>')[0]),dv:source.dv,positionDate:source.positionDate};
  const day=Object.keys(live.games).find(d=>live.games[d].length),said=/Model paused\. Position ratings use raw allowances and the earlier rules\./;
  for(const model of [null,undefined,{v:2},{...pageModel(Object.keys(live.teams)),teams:[]}]){
    const b=boot(new Map(),day+'T17:30:00Z',{...live,model});
    assert.doesNotMatch(b.$('callout').textContent,/Model paused/);
    b.setRole('G');assert.match(b.$('callout').textContent,said);b.verify();
    b.setRole('ALL');
    for(const [scope,shown] of [['court',true],['fantasy',true],['form',false],['lock',false],['slate',false]]){
      b.setScope(scope);b.verify();
      assert.equal(said.test(b.$('callout').textContent),shown,scope);
    }
  }
  const on=boot(new Map(),day+'T17:30:00Z',{...live,model:pageModel(Object.keys(live.teams))});
  for(const scope of ['court','fantasy','form','lock','slate']){on.setScope(scope);on.verify();assert.doesNotMatch(on.$('callout').textContent,/paused/)}
  on.setRole('G');on.verify();assert.doesNotMatch(on.$('callout').textContent,/paused/);
});

test('without position numbers the page keeps team totals, says why and offers no position view',async()=>{
  const history={through:source.boxDate,games:[]},said=/Position numbers unavailable\. ESPN’s player lines could not be verified, so this edition has team totals only\./;
  const roster=JSON.stringify([{name:'Guard',team:'DEN',pos:'PG'},{name:'Wing',team:'LAL',pos:'SF'}]);
  const b=boot(new Map([['scoutboard.roster.v1',roster]]),undefined,{...source,dv:null,positionDate:null,history});
  b.verify();
  assert.match(b.$('callout').textContent,said);
  assert.ok(b.$('leaders').hidden);
  // Every position button is off, and the team tabs drop their position columns.
  for(const p of ['THREE',...groups]){assert.ok(b.button('positions',{'data-position':p}).disabled);b.setRole(p);assert.equal(b.appState().state.p,'ALL')}
  for(const [i,keys] of [[0,['pm','pa','pct','reb','or','oa','wa','bpp','rpp']],[2,['reb','or','dr']]]){
    b.setCat(i);
    assert.deepEqual([...new Set(Array.from(b.$('tableBox').innerHTML.matchAll(/data-sort="(\w+)"/g),x=>x[1]))],['name','rating',...keys]);
    const [row]=await b.exportRows();
    assert.equal(row['Position stats through'],'');
    b.verify();
  }
  b.setCat(0);b.open('DEN','pm');b.verify();
  assert.doesNotMatch(b.$('drawerInner').innerHTML,/By position|quickroles|role-delta/);
  b.close();
  b.$('notes').click();b.verify();
  assert.doesNotMatch(b.$('guideContent').innerHTML,/Position numbers add up|Choose <b>All 3|chart of all three/);
  assert.match(text(b.$('guideContent').innerHTML),/This edition has no position numbers, so only team totals can be selected\./);
  b.click('guideContent','close');
  for(const scope of ['court','fantasy']){b.setScope(scope);b.verify();assert.match(b.$('callout').textContent,said);assert.match(text(b.$('facts').innerHTML),/No position stats/)}
  // Fantasy keeps the calendar and names the missing numbers, not the weights or a date.
  const host=b.$('fantasy'),game=host.innerHTML.match(/data-f="game" data-v="(\d+)" data-date="([\d-]+)"/);
  assert.match(host.innerHTML,/Guard/);
  assert.doesNotMatch(host.innerHTML,/FP unavailable|Adjust the weights|Change the date|Try another|shows opponent rank/);
  assert.match(host.innerHTML,/Waiver targets need position numbers, and this edition has none\./);
  b.$('fy-modal').querySelector=()=>null;
  host.slots.click({target:{closest:()=>({dataset:{f:'game',v:game[1],date:game[2]}})}});
  assert.match(b.$('fy-modal').innerHTML,/fy-splits/);
  assert.doesNotMatch(b.$('fy-modal').innerHTML,/What the |through|Invalid|undefined|NaN/);
  for(const scope of ['form','lock']){b.setScope(scope);b.verify();assert.doesNotMatch(b.$('callout').textContent,said)}
  // A saved link to a position view falls back to the slate.
  const window={location:{protocol:'file:',hostname:'',hash:'#assists'},addEventListener(){}};
  assert.equal(boot(new Map(),undefined,source,{window}).appState().state.p,'THREE');
  assert.equal(boot(new Map(),undefined,{...source,dv:null,positionDate:null},{window}).appState().state.p,'ALL');
});

test('portraits require a unique name and team, handle images and preserve a fallback crest',()=>{
  const create=vm.runInNewContext(script.slice(script.indexOf('function createPlayerLookup('),script.indexOf('function createPlayerForecasts('))+
    script.slice(script.indexOf('function createRosterPortraits('),script.indexOf('function fantasyManager('))+'\ncreateRosterPortraits');
  const listeners={};
  const photos=create({addEventListener(k,fn,capture){assert.equal(capture,true);listeners[k]=fn}},
    [['MIA','Róbin Player Jr.',501],['MIA','Duplicate',502],['MIA','Duplicate',503],['MIA','Invalid','x" onclick="bad()']],
    team=>'crest-'+team,()=>'#22aaff');
  const p={name:'Robin Player',team:'MIA'};
  assert.match(photos.portrait(p),/501\.png/);
  assert.equal(photos.portrait({...p,team:'BOS'}),'crest-BOS');
  for(const name of ['Invalid','Duplicate','',null])assert.equal(photos.portrait({...p,name}),'crest-MIA');
  const target={dataset:{athlete:'501'},naturalWidth:600,naturalHeight:436,parentElement:{classList:new Set()},remove(){this.removed=true}};
  listeners.load({target});
  assert.ok(target.parentElement.classList.has('fy-loaded'));
  target.naturalWidth=0;listeners.error({target});
  assert.equal(target.removed,true);
  assert.equal(photos.portrait(p),'crest-MIA');
});

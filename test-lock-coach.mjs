import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const {lockPlan,lockWeek,createLockCoach} = vm.runInNewContext(
  read('./lock-coach.js') + '\n;({lockPlan,lockWeek,createLockCoach})');
const {games} = JSON.parse(read('./snapshot.json'));
const odds = (low, high=low, highPct=50, dnp=0) => ({low,high,highPct,dnp});
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-9, a+' vs '+b);

test('optimal stopping works from the last game back, without knowing its result on Friday', () => {
  const options = [odds(24,44), odds(36,36,50,20)];
  const expected = lockPlan(35, options);
  assert.equal(expected.action, 'Wait');
  near(expected.steps[1].value,28.8);
  near(expected.wait,36.4);
  assert.equal(expected.steps[0].outcomes[0].action,'Wait');
  assert.equal(expected.steps[0].outcomes[1].action,'Lock');
  const target = lockPlan(35, options, 34);
  assert.equal(target.action, 'Lock');
  assert.equal(target.now,1);
  near(target.wait,.9);
  assert.equal(lockPlan(34,options,34).now,1);
  assert.equal(lockPlan(33.99,options,34).action,'Wait');
});

test('a DNP skips an intermediate decision, but scores zero in the final game', () => {
  const missed = odds(NaN,NaN,50,100);
  assert.equal(lockPlan(35,[missed]).wait,0);
  assert.equal(lockPlan(35,[missed],0).wait,1);
  const result = lockPlan(-2,[missed,odds(-5)]);
  assert.equal(result.wait,-5);
  assert.equal(result.action,'Lock');
  assert.equal(result.steps[0].outcomes[0].action,'Wait');
  assert.equal(lockPlan(0,[odds(0),odds(-1)]).wait,0);
});

test('conditional high odds, fractional FP, exact ties and final-game fallback', () => {
  const options = [odds(5,15,25,20),odds(6.5,6.5,50,20)];
  near(lockPlan(6,options).wait,.8*5.2 + .2*15);
  near(lockPlan(6,options,7).wait,.2);
  assert.equal(lockPlan(7.25,[odds(7.25)]).action,'Even');
  assert.equal(lockPlan(0,[odds(2)],3).action,'Even');
  assert.equal(lockPlan(12,[]).action,'Final');
  assert.equal(lockPlan(12,[]).wait,null);
});

test('invalid inputs cannot silently become forecasts', () => {
  for (const row of [odds(2,1),odds(NaN),odds(1,3,101),odds(0,0,0,-1),odds(3,5,NaN)]) {
    assert.throws(() => lockPlan(35,[row]),{name:'RangeError'});
  }
  assert.throws(() => lockPlan(NaN,[]),{name:'RangeError'});
  assert.throws(() => lockPlan(30,[],Infinity),{name:'RangeError'});
});

test('ET week spans year-end and distinguishes a known empty slate from a missing date', () => {
  const schedule = {'2026-12-31':[['ABC','DEF','18:00']], '2027-01-01':[],
    '2027-01-03':[['DEF','ABC','22:30']], '2027-01-04':[['ABC','GHI','19:00']]};
  const week = lockWeek(schedule,'2027-01-01','ABC');
  assert.equal(week.last,3);
  assert.equal(week.days[week.last].matchup,'@ DEF');
  assert.equal(week.missing.length,1);
  assert.equal(week.missing[0].i,5);
  assert.equal(week.remaining.length,1);
  assert.equal(week.remaining[0].matchup,'vs DEF');
  assert.equal(week.remaining[0].tip,'22:30');
  assert.equal(lockWeek(schedule,'2027-01-03','ABC').remaining.length,0);
  assert.equal(lockWeek(schedule,'2027-01-04','DEF').last,-1);
});

// Simulate delegated handlers and the live result region without a DOM dependency.
function page(schedule = games) {
  const events = {}, live = {};
  const host = {
    addEventListener(type, handler) { events[type] = handler; },
    querySelector(key) { return key === '[data-lc="result"]' ? live : null; },
    set innerHTML(value) { this.markup=value; live.innerHTML=value.split('aria-atomic="true">')[1].split('</aside>')[0]; }
  };
  const fire = (event,lc,props) => events[event]({target:{dataset:{lc},...props}});
  const coach = createLockCoach(host,{games:schedule});
  return {
    render:coach.render, markup:() => host.markup, result:() => live.innerHTML,
    click:key => fire('click',key,{}),
    change:(key,value) => fire('change',key,{value,checked:value}),
    enter:(key,value) => fire('input',key,{type:'number',value:String(value)})
  };
}

test('roster uses only its team schedule, requires eligibility and keeps private text inert', () => {
  const p = page();
  const player = {id:'P1',team:'POR',pos:'PG',name:'<img src=x onerror="bad"> & Guest'};
  p.render('2026-12-22',[player]);
  assert.doesNotMatch(p.markup(),/<img|onerror="bad"/);
  assert.match(p.markup(),/&lt;img .*&quot;bad&quot;&gt; &amp; Guest/);
  assert.match(p.markup(),/Mon, Dec 21 @ BKN/);
  assert.match(p.markup(),/Decide before Wed, Dec 23 @ BOS at 19:30 ET/);
  p.enter('bank',35);
  p.change('started',true);
  assert.match(p.result(),/eligibility/);
  p.change('eligible',true);
  assert.match(p.result(),/Enter an FP estimate/);
  p.enter('low2',22);
  p.enter('low5',40);
  p.enter('low6',31);
  assert.match(p.result(),/<h3>Wait/);
  p.change('eligible',false);
  assert.doesNotMatch(p.result(),/<h3>/);
  p.render('2026-12-27',[player]);
  assert.doesNotMatch(p.markup(),/value="35"/);
  p.enter('bank',0);
  p.change('started',true);
  p.change('eligible',true);
  assert.match(p.result(),/0 FP counts automatically/);
});

test('the example is opt-in and edits never overwrite a manual scenario', () => {
  const p = page();
  p.render('2026-12-23');
  assert.doesNotMatch(p.markup(),/value="35"|36.4 FP/);
  p.click('toggle6');
  p.click('toggle4');
  p.change('started',true);
  p.change('eligible',true);
  p.enter('bank',39);
  p.enter('low4',21);
  p.enter('low6',36);
  assert.match(p.result(),/Lock 39 FP/);
  p.click('example');
  assert.match(p.result(),/36\.4 FP/);
  assert.match(p.result(),/28\.8 FP/);
  p.click('win');
  assert.match(p.result(),/Lock 35 FP/);
  assert.match(p.result(),/100%.*90%/s);
  p.enter('target',36);
  assert.match(p.result(),/<h3>Wait/);
  p.click('example');
  assert.match(p.result(),/Lock 39 FP/);
  p.enter('low4','');
  assert.doesNotMatch(p.result(),/<h3>/);
  p.click('none');
  assert.match(p.result(),/Final game/);
});

test('incomplete schedules cannot trigger last-game or lock advice', () => {
  const p = page({'2026-12-22':[['ABC','DEF','19:00']]});
  p.render('2026-12-22',[]);
  p.change('source','ABC');
  assert.match(p.markup(),/Schedule missing for Wed, Dec 23/);
  assert.doesNotMatch(p.result(),/Final game|Lock now/);
  p.render('2026-12-21',[]);
  assert.match(p.markup(),/No listed game/);
});

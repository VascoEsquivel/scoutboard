import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const teams = JSON.parse(read('snapshot.json')).teams;
const LEAGUE = '123456789012345678', USER = '111111111111';
const roles = ['PG', 'SG', 'SF', 'PF', 'C'];
const directory = Object.fromEntries(Object.keys(teams).slice(0, 15).map((t, i) =>
  [String(1000 + i), {player_id: String(1000 + i), full_name: 'Player ' + i, team: t, position: roles[i % 5], sport: 'nba'}]));
directory['2000'] = {player_id: '2000', full_name: 'Free Agent', team: null, position: 'PG', sport: 'nba'};

function setup({players = ['1000', '1001', '1002', '2000'], settings = {pts: 0.5, reb: 1, ast: 1, tpm: 0.5, stl: 2, blk: 2, to: -1}} = {}) {
  let now = Date.UTC(2026, 11, 20, 17);
  const store = new Map();
  const storage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k)};
  const league = {roster: {roster_id: 1, owner_id: USER, league_id: LEAGUE, players, starters: players.slice(0, 2), reserve: null, taxi: null}, settings};
  const routes = () => ({
    ['/league/' + LEAGUE]: {league_id: LEAGUE, sport: 'nba', season: '2026', name: 'Test league', scoring_settings: league.settings},
    ['/league/' + LEAGUE + '/rosters']: [league.roster],
    ['/league/' + LEAGUE + '/users']: [{user_id: USER, display_name: 'me'}],
    '/players/nba': directory
  });
  const request = async url => {
    const body = routes()[url.replace('https://api.sleeper.app/v1', '')];
    return {status: body ? 200 : 404, ok: !!body, json: async () => body};
  };
  class Clock extends Date {static now() {return now}}
  const scope = {localStorage: storage, AbortSignal, Date: Clock};
  const client = vm.runInNewContext(read('sleeper.js') + '\ncreateSleeperClient', scope)(teams, {request, store: storage, clock: () => now});
  const formats = vm.runInNewContext(read('scoring.js') + '\ncreateLeagueScoring()', scope);
  const log = {changed: [], notify: [], dialogs: []};
  const modal = {open: false, scrollTop: 0, close() {this.open = false}, querySelector: () => null};
  const panel = vm.runInNewContext(read('sleeper-panel.js') + '\ncreateSleeperPanel', scope)({
    client, formats, modal: () => modal, logo: () => '', esc: v => String(v),
    dialog: heading => {log.dialogs.push(heading); modal.open = true},
    changed: f => log.changed.push(f), notify: m => log.notify.push(m)
  });
  return {panel, client, league, log, modal, store, advance: ms => {now += ms}};
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function connect(env, mode = 'sleeper') {
  env.panel.search(LEAGUE);
  for (let i = 0; i < 10 && !env.log.dialogs.includes('Review your team'); i++) await settle();
  assert.ok(env.log.dialogs.includes('Review your team'));
  env.panel.apply(mode, true);
  env.log.changed.length = env.log.notify.length = 0;
}

test('Sleeper float32 scoring values are stored as the intended decimal', () => {
  const {client} = setup();
  const s = client.scoring({pts: 1, reb: Math.fround(1.2), ast: Math.fround(2.3), stl: Math.fround(0.33), blk: 1 / 3, to: Math.fround(-0.04)});
  assert.equal(s.weights.reb, 1.2);
  assert.equal(s.weights.ast, 2.3);
  assert.equal(s.weights.stl, 0.33);
  assert.equal(s.weights.tov, -0.04);
  assert.equal(s.weights.pts, 1);
  assert.ok(Math.abs(s.weights.blk - 1 / 3) < 1e-6 && s.weights.blk !== 0.3333);
});

test('a player with two positions starts in Sleeper’s main one, and a refresh keeps the role chosen here', async () => {
  const wing = directory['3000'] = {player_id: '3000', full_name: 'Two Way', team: Object.keys(teams)[0], position: 'SF', fantasy_positions: ['SG', 'SF'], sport: 'nba'};
  const env = setup({players: ['1000', '3000']}), player = () => env.panel.players().find(p => p.pid === '3000');
  const refresh = async () => {env.advance(25 * 3600000); await env.panel.onVisit()};
  await connect(env);
  assert.deepEqual([player().pos, ...player().positions], ['SF', 'SF', 'SG']);
  assert.ok(env.panel.selectRole('sl-3000', 'SG'));
  assert.ok(!env.panel.selectRole('sl-3000', 'C'));
  await refresh();
  assert.equal(player().pos, 'SG');
  // Sleeper drops the chosen position, so its main one takes over.
  wing.fantasy_positions = ['SF', 'PF'];
  await refresh();
  assert.deepEqual([player().pos, ...player().positions], ['SF', 'SF', 'PF']);
  delete directory['3000'];
});

test('auto-check applies a trade even when an unmatched player stays on the roster', async () => {
  const env = setup();
  await connect(env);
  assert.deepEqual([...env.panel.current().missing], ['2000']);
  env.league.roster = {...env.league.roster, players: ['1000', '1001', '1005', '2000']};
  env.advance(16 * 60000);
  await env.panel.onVisit();
  assert.deepEqual([...env.panel.players().map(p => p.pid)], ['1000', '1001', '1005']);
  assert.doesNotMatch(env.panel.banner(), /Review changes/);
  assert.deepEqual(env.log.notify, []);
});

test('auto-check holds back and announces when a new player cannot be matched', async () => {
  const env = setup({players: ['1000', '1001', '1002']});
  await connect(env);
  env.league.roster = {...env.league.roster, players: ['1000', '1001', '2000']};
  env.advance(16 * 60000);
  await env.panel.onVisit();
  assert.deepEqual([...env.panel.players().map(p => p.pid)], ['1000', '1001', '1002']);
  assert.match(env.panel.banner(), /Review changes with Refresh/);
  assert.deepEqual(env.log.notify, ['Review changes with Refresh. Showing the saved team.']);
  env.log.changed.length = env.log.notify.length = 0;
  env.advance(16 * 60000);
  await env.panel.onVisit();
  assert.deepEqual(env.log.changed, [], 'An unchanged result does not re-render the planner');
  assert.deepEqual(env.log.notify, []);
});

test('switching between local and league scoring restores the last league mode without a dialog', async () => {
  const env = setup();
  await connect(env, 'gamepick');
  const dialogs = env.log.dialogs.length;
  env.panel.localScoring();
  assert.equal(env.panel.current().mode, null);
  assert.equal(env.panel.leagueMode(), 'gamepick');
  assert.equal(env.panel.leagueScoring(), true);
  assert.equal(env.panel.current().mode, 'gamepick');
  assert.match(env.panel.format().name, /Game Pick/);
  assert.equal(env.log.dialogs.length, dialogs);
  const saved = env.client.restore();
  assert.equal(saved.mode, 'gamepick');
  assert.equal(saved.lastMode, 'gamepick');
});

test('league scoring defaults to Lock-In when the team was connected with local scoring', async () => {
  const env = setup();
  await connect(env, '');
  assert.equal(env.panel.current().mode, null);
  assert.equal(env.panel.leagueMode(), 'sleeper');
  assert.equal(env.panel.leagueScoring(), true);
  assert.equal(env.panel.current().mode, 'sleeper');
  assert.equal(env.modal.open, false);
});

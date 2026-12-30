import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hideNames } from '../src/scoring.js';
import { playerGames, playerTeams, seasonHighs, seasonName, seasonOf, totalOf } from '../src/player-season.js';
import { areaOf, areas, byArea, heat } from '../src/shot-map.js';
import { playerPage } from '../src/player-page.js';

const player = (playerId, num, name) => ({ playerId, num, name });
const team = (id, tour, name, ...roster) => [id, { id, tour, name, league: 'l-' + tour, roster }];
const shot = (n, playerId, value, made, side = 'home') => ({ id: 'e' + n, type: 'shot', side, playerId, playerName: 'Alex Ellis', jersey: '12', value, made, period: 1 });
const stat = (n, type, playerId, side = 'home') => ({ id: 's' + n, type, side, playerId, playerName: 'Alex Ellis', jersey: '12', period: 1 });
const game = (id, tour, when, home, away, hs, as, events, status = 'final') => [id, { id, tour, when, home, away, hs, as, status, scoring: { version: 2, period: 1, opening: { home: 0, away: 0 }, audit: [], events } }];
const world = () => ({
  tours: { t1: { sport: 'b' }, t2: { sport: 'b' }, t3: { sport: 'b' }, v: { sport: 'v' } }, leagues: {},
  teams: Object.fromEntries([
    team('a1', 't1', 'Lakeside Lightning', player('p1', '12', 'Alex Ellis'), player('p2', '4', 'Sam')),
    team('b1', 't1', 'Rush', player('q', '5', 'Kim Hart')),
    team('a2', 't2', 'Lakeside  lightning', player('new', '7', 'Álex Ellis'), player('x2', '4', 'Sam')),
    team('b2', 't2', 'Storm', player('z', '12', 'Alex Ellis')),
    team('a3', 't3', 'Lakeside Lightning', player('c', '1', 'Alex Ellis'), player('d', '2', 'Alex Ellis')),
    team('b3', 't3', 'Storm'), team('a4', 'v', 'Lakeside Lightning', player('vb', '1', 'Alex Ellis')),
  ]),
  games: Object.fromEntries([
    game('g1', 't1', '2026-12-01T10:00', 'a1', 'b1', 40, 30, [shot(1, 'p1', 2, true), shot(2, 'p1', 3, false), stat(1, 'rebound', 'p1'), shot(3, 'q', 3, true, 'away')]),
    game('g2', 't2', '2026-11-01T10:00', 'b2', 'a2', 20, 31, [shot(4, 'new', 3, true, 'away'), shot(5, 'new', 1, true, 'away'), stat(2, 'assist', 'new', 'away'), shot(6, 'z', 2, true)]),
    game('g3', 't1', '2026-12-02T10:00', 'a1', 'b1', 10, 0, [{ ...shot(7, 'p1', 2, true), voided: true }]),
    game('g4', 't1', '2026-12-03T10:00', 'a1', 'b1', 0, 0, [shot(8, 'p1', 2, true)], 'forfeit'),
  ]),
});
afterEach(() => hideNames(() => false));

test('a player keeps their games when a new tournament gives them a new id', () => {
  const games = playerGames(world(), 'a1', 'p1');
  assert.deepEqual(games.map(row => [row.game.id, row.points, row.rebounds, row.assists, row.outcome]), [['g2', 4, 0, 1, 'W'], ['g1', 2, 1, 0, 'W']]);
  assert.equal(totalOf(games).points, 6);
  assert.deepEqual(playerGames(world(), 'a2', 'new').map(row => row.game.id), ['g2', 'g1']);
});
test('two people are never added together', () => {
  const same = (id, person) => playerTeams(world(), id, person).map(entry => entry.team);
  assert.deepEqual(same('a1', 'p1'), ['a1', 'a2'], 'not a same-named player on another team, a tournament with two of them, or another sport');
  assert.deepEqual(same('a1', 'p2'), ['a1'], 'a first name alone is not enough');
  assert.deepEqual(same('a3', 'c'), ['a3'], 'two players with one name on one team');
});
test('hidden names still join a season, and never reach the page', () => {
  hideNames(() => true);
  const records = world(), page = playerPage({ records, esc: String, infoTip: () => '', day: String, visible: () => true, canOpen: () => true, canReplay: () => true });
  const html = page.view({ team: 'a1', id: 'p1' });
  assert.match(html, /#12/);
  assert.match(html, /data-id="g2"/);
  assert.doesNotMatch(html, /Alex|Ellis/i);
});
test('seasons run September through August', () => {
  assert.deepEqual(['2026-08-31', '2026-09-01T09:00', '2027-01-05', ''].map(seasonOf), [2025, 2026, 2026, 0]);
  assert.equal(seasonName(2099), '2099–00');
  const records = world();
  records.games.g2.when = '2026-05-01T10:00';
  const page = playerPage({ records, esc: String, infoTip: () => '', day: String, visible: () => true, canOpen: () => true, canReplay: () => true });
  assert.deepEqual(page.read({ team: 'a1', id: 'p1' }).games.map(row => row.game.id), ['g1']);
  assert.deepEqual(page.read({ team: 'a1', id: 'p1', season: '2025' }).games.map(row => row.game.id), ['g2']);
});
test('season highs come from finished games', () => {
  const records = world();
  records.games.g2.status = 'live';
  assert.deepEqual(seasonHighs(playerGames(records, 'a1', 'p1')).map(high => [high.key, high.value]), [['points', 2], ['rebounds', 1]]);
});
test('sample plays add up to the final score', () => {
  const { games, teams } = JSON.parse(readFileSync(new URL('../data/prototype.json', import.meta.url))).collections;
  for (const [id, row] of Object.entries(games)) {
    if (!row.scoring || !row.tour) continue;
    for (const [side, final] of [['home', row.hs], ['away', row.as]]) {
      assert.equal(row.scoring.opening[side] + row.scoring.events.filter(event => event.side === side && event.made).reduce((sum, event) => sum + event.value, 0), final, id);
      for (const event of row.scoring.events) if (event.side === side && event.playerId) assert.ok(teams[row[side]].roster.some(entry => entry.playerId === event.playerId), id);
    }
  }
});

test('each shot lands in one area, on the shooter’s own side at either basket', () => {
  const at = (x, y, value = 2) => areaOf({ spot: { x, y }, value, basket: x > 47 ? 'right' : 'left' });
  assert.deepEqual([at(6, 26), at(18, 25), at(8, 1.5, 3), at(28, 25, 3), at(33, 25, 3), at(24, 44, 3)], ['rim', 'mid', at(8, 1.5, 3), 'top', 'top', at(24, 44, 3)]);
  assert.notEqual(at(8, 1.5, 3), at(8, 48.5, 3));
  assert.equal(at(8, 1.5, 3), at(86, 48.5, 3), 'the same corner after switching ends');
  assert.match(at(8, 1.5, 3), /^corner/);
  const { games } = JSON.parse(readFileSync(new URL('../data/prototype.json', import.meta.url))).collections;
  const shots = Object.values(games).flatMap(row => row.scoring?.events || []).filter(event => event.type === 'shot').map(event => ({ ...event, basket: event.spot?.x > 47 ? 'right' : 'left' }));
  const found = byArea(shots), sum = key => Object.values(found).reduce((total, line) => total + line[key], 0), field = shots.filter(shot => shot.spot && shot.value > 1);
  assert.equal(sum('attempts'), field.length);
  assert.equal(sum('makes'), field.filter(shot => shot.made).length);
  assert.ok(Object.keys(found).every(key => areas[key]));
  assert.ok(heat(shots).every(cell => cell.heat > 0 && cell.heat <= 1));
});
test('the arrows lead back to all games, and the chosen view stays', () => {
  const page = playerPage({ records: world(), esc: String, infoTip: () => '', day: String, visible: () => true, canOpen: () => true, canReplay: () => true });
  const step = (state, way) => page.view({ team: 'a1', id: 'p1', ...state }).match(new RegExp(`shot-step ${way}" data-act="playerGame" data-id="([^"]*)"[^>]*?( disabled)?>`)).slice(1);
  assert.deepEqual([step({}, 'older'), step({}, 'newer')], [['g1', undefined], ['', ' disabled']]);
  assert.deepEqual([step({ game: 'g1' }, 'older'), step({ game: 'g1' }, 'newer')], [['g2', undefined], ['', undefined]]);
  assert.deepEqual([step({ game: 'g2' }, 'older'), step({ game: 'g2' }, 'newer')], [['', ' disabled'], ['g1', undefined]]);
});

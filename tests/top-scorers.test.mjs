import test from 'node:test';
import assert from 'node:assert/strict';
import { topScorers } from '../src/player-season.js';

const roster = names => names.map((name, i) => ({ name, num: String(i + 1), playerId: name }));
const shot = (side, playerId, points, i) => ({ id: `${playerId}${i}`, type: 'shot', side, playerId, playerName: playerId, jersey: '1', value: points, made: true, period: 1 });
const game = (id, when, lines, status = 'final') => ({ id, tour: 't', home: 'a', away: 'b', status, when, hs: 0, as: 0,
  scoring: { version: 1, period: 1, opening: { home: 0, away: 0 }, events: lines.flatMap(([side, player, count]) => Array.from({ length: count }, (_, i) => shot(side, player, 2, `${id}${i}`))) } });
const records = games => ({ leagues: {}, tours: { t: { id: 't' } }, games: Object.fromEntries(games.map(item => [item.id, item])),
  teams: { a: { id: 'a', name: 'A', tour: 't', roster: roster(['ann', 'bo', 'cy']) }, b: { id: 'b', name: 'B', tour: 't', roster: roster(['di', 'ed']) } } });

test('top scorers are ranked by season average, and one big game does not lead', () => {
  const data = records([game('1', '2026-12-01T10:00', [['home', 'ann', 5], ['home', 'bo', 4], ['away', 'di', 3], ['away', 'ed', 20]]),
    game('2', '2026-12-02T10:00', [['home', 'ann', 3], ['home', 'bo', 6], ['away', 'di', 3]]), game('old', '2025-12-02T10:00', [['home', 'cy', 30]])]);
  assert.deepEqual(topScorers(data).map(row => [row.id, row.average]), [['bo', 10], ['ann', 8], ['di', 6]]);
  assert.deepEqual(topScorers(data, { may: id => id === 'b' }).map(row => row.id), ['ed', 'di'], 'one game counts while few players have two');
  assert.deepEqual(topScorers(data, { visible: () => false }), []);
});

test('a big tournament is still quick', () => {
  const teams = {}, games = {};
  for (let t = 0; t < 200; t++) teams[`t${t}`] = { id: `t${t}`, name: `Team ${t}`, tour: 't', roster: roster(Array.from({ length: 10 }, (_, p) => `p${t}x${p}`)) };
  for (let g = 0; g < 400; g++) { const h = g % 200, a = (g * 7 + 1) % 200; if (h === a) continue;
    games[g] = { ...game(String(g), '2026-12-01T10:00', Array.from({ length: 10 }, (_, p) => [['home', `p${h}x${p}`, 4], ['away', `p${a}x${p}`, 3]]).flat()), home: `t${h}`, away: `t${a}` }; }
  const start = performance.now();
  assert.equal(topScorers({ leagues: {}, tours: { t: { id: 't' } }, teams, games }).length, 5);
  console.log('ms', Math.round(performance.now() - start));
  assert.ok(performance.now() - start < 1500);
});

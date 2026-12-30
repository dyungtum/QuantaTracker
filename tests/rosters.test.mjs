import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeRoster, playedFor, readRoster, rosterIssue, saveSquad } from '../src/rosters.js';

const p = (playerId, num, name = playerId) => ({ playerId, num, name });
const base = [p('a', '1'), p('b', '2')];

test('roster changes carry over and leave a tournament’s own changes alone', () => {
  const there = [...base, p('guest', '9')];
  const { roster, blanked } = mergeRoster(there, base, [p('a', '10', 'Ann'), p('c', '3')]);
  assert.deepEqual(roster, [p('a', '10', 'Ann'), p('guest', '9'), p('c', '3')]);
  assert.deepEqual(blanked, []);
});

test('someone who already played stays, and a taken number is left blank', () => {
  const { roster, blanked } = mergeRoster([...base, p('guest', '3')], base, [p('a', '1'), p('c', '03')], new Set(['b']));
  assert.deepEqual(roster, [p('a', '1'), p('b', '2'), p('guest', '3'), p('c', '')]);
  assert.deepEqual(blanked, ['c']);
});

test('two players can swap numbers', () => {
  assert.deepEqual(mergeRoster(base, base, [p('a', '2'), p('b', '1')]).roster, [p('a', '2'), p('b', '1')]);
});

test('saving a team updates its open entries only', () => {
  const entry = (id, more = {}) => ({ id, tour: id, coach: 'me', squad: 's', roster: base, ...more });
  const teams = { open: entry('open'), over: entry('over'), theirs: entry('theirs', { coach: 'you' }), other: entry('other', { squad: 'x' }), skip: entry('skip') };
  const games = { g: { home: 'open', away: 'z', scoring: { events: [{ side: 'home', playerId: 'b' }, { side: 'away', playerId: 'a' }] } } };
  const records = { squads: { s: { id: 's', coach: 'me', name: 'Wolves', roster: base, created: 'then' } }, teams, games };
  const saved = saveSquad(records, { id: 's', coach: 'me', before: base, after: [p('a', '1'), p('c', '3')], at: 'now', open: team => team.id !== 'over', skip: 'skip' });
  assert.deepEqual(Object.keys(saved.teams), ['open']);
  assert.deepEqual(saved.teams.open.roster.map(player => player.playerId), ['a', 'b', 'c'], 'b played, so b stays');
  assert.deepEqual(saved.squads.s.roster.map(player => player.playerId), ['a', 'c']);
  assert.equal(saved.squads.s.created, 'then');
  assert.deepEqual([...playedFor(teams.open, games)], ['b']);
  assert.throws(() => saveSquad(records, { id: 's', coach: 'you', after: [], open: () => true }), /another coach/);
});

test('a change made in another tab is kept', () => {
  const records = { squads: { s: { coach: 'me', roster: [...base, p('new', '7')] } }, teams: {}, games: {} };
  const saved = saveSquad(records, { id: 's', coach: 'me', before: base, after: [p('a', '11'), p('b', '2')], open: () => true });
  assert.deepEqual(saved.squads.s.roster, [p('a', '11'), p('b', '2'), p('new', '7')]);
});

test('a pasted list becomes players', () => {
  assert.deepEqual(readRoster('No.\tFirst\tLast\n12\tAlex\tEllis\n\n4\tJordan\tVale'), [{ num: '12', name: 'Alex Ellis' }, { num: '4', name: 'Jordan Vale' }]);
  assert.deepEqual(readRoster('#12 Alex Ellis\nJordan Vale 4\n00 Sam O’Neil\n7 - Remy Vance\nCameron Reed'), [
    { num: '12', name: 'Alex Ellis' }, { num: '4', name: 'Jordan Vale' }, { num: '00', name: 'Sam O’Neil' }, { num: '7', name: 'Remy Vance' }, { num: '', name: 'Cameron Reed' }]);
  assert.deepEqual(readRoster('Ellis, Alex\n21, Cameron Reed\nDevin Park, 33'), [{ num: '', name: 'Alex Ellis' }, { num: '21', name: 'Cameron Reed' }, { num: '33', name: 'Devin Park' }]);
});

test('a roster needs names and its own numbers', () => {
  assert.equal(rosterIssue([p('a', '1'), p('b', '')]), null);
  assert.equal(rosterIssue([p('a', '0'), p('b', '00')]), null, '0 and 00 are different jerseys');
  assert.match(rosterIssue([p('a', '5', '')]).message, /jersey 5/);
  assert.match(rosterIssue([p('a', '5'), p('b', '05')]).message, /listed twice/);
});

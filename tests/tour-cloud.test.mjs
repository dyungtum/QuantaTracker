import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attention, kinds, merge, tourCloud } from '../src/tour-cloud.js';

const copy = value => value && JSON.parse(JSON.stringify(value));
// Behaves like the save_tournament and delete_tournament functions in the migration.
function aws() {
  const tours = new Map(), rows = new Map();
  let clock = 0;
  const server = {
    down: false, saves: 0, tours, rows,
    async loadTournaments(seen) {
      if (server.down) throw Error('offline');
      const fresh = [...rows.values()].filter(row => row.at > (Number(seen) || 0));
      return { tournaments: [...tours].map(([id, deleted]) => ({ id, deleted })), rows: copy(fresh), cursor: String(clock) };
    },
    async saveTournament(tour, changes) {
      if (server.down) throw Error('offline');
      if (tours.get(tour)) return null;
      tours.set(tour, false);
      const name = change => `${tour}|${change.kind}|${change.id}`;
      const clashes = changes.filter(change => (rows.get(name(change))?.revision || 0) !== (rows.has(name(change)) ? change.was : 0));
      if (clashes.length) return clashes.map(change => copy(rows.get(name(change))));
      server.saves++;
      for (const change of changes) rows.set(name(change), { tour, kind: change.kind, id: change.id, data: copy(change.data), revision: (rows.get(name(change))?.revision || 0) + 1, at: ++clock });
      return [];
    },
    async deleteTournament(tour) {
      if (server.down) throw Error('offline');
      tours.set(tour, true);
      for (const [name, row] of rows) if (row.tour === tour) rows.delete(name);
    },
  };
  return server;
}
function device(server, me = 'ann') {
  const S = { tours: {}, leagues: {}, teams: {}, games: {} };
  let saved;
  const memory = { load: async () => copy(saved), save: async value => { saved = copy(value); } };
  const open = () => tourCloud({ me, api: server, records: () => S, memory, later: () => 0, stop: () => {},
    receive: async changes => { for (const kind of kinds) for (const [id, data] of Object.entries(changes[kind])) if (data) S[kind][id] = data; else delete S[kind][id]; } });
  return { S, open, cloud: open() };
}
const fill = ({ S }, owner = 'ann') => {
  S.tours.t = { id: 't', name: 'Cup', owner };
  S.teams.a = { id: 'a', tour: 't', name: 'A' };
  S.games.g = { id: 'g', tour: 't', home: 'a', when: '2027-01-02T09:00', location: 'Court 1' };
};

test('a tournament made on one device shows up on another', async () => {
  const server = aws(), one = device(server), two = device(server);
  fill(one);
  await one.cloud.start(); await two.cloud.start();
  assert.deepEqual(two.S, one.S);
  const before = server.saves;
  await two.cloud.sync(); await one.cloud.sync();
  assert.equal(server.saves, before, 'nothing is sent when nothing changed');
});

test('only this director’s own tournaments are sent', async () => {
  const server = aws(), one = device(server);
  fill(one, 'ben');
  one.S.tours.demo = { id: 'demo', name: 'Sample' };
  await one.cloud.start();
  assert.equal(server.rows.size, 0);
});

test('two devices changing the same game both keep their change', async () => {
  const server = aws(), one = device(server), two = device(server);
  fill(one); await one.cloud.start(); await two.cloud.start();
  one.S.games.g = { ...one.S.games.g, score: 12 };
  two.S.games.g = { ...two.S.games.g, location: 'Court 2' };
  await one.cloud.sync(); await two.cloud.sync(); await one.cloud.sync();
  for (const { S } of [one, two]) assert.deepEqual([S.games.g.score, S.games.g.location], [12, 'Court 2']);
});

test('changes made offline are sent later, even after the page is reloaded', async () => {
  const server = aws(), one = device(server), two = device(server);
  fill(one); await one.cloud.start(); await two.cloud.start();
  server.down = true;
  one.S.games.g = { ...one.S.games.g, score: 7 };
  delete one.S.teams.a;
  await assert.rejects(one.cloud.sync());
  assert.equal(one.cloud.pending(), true);
  const again = one.open();
  await assert.rejects(again.start());
  server.down = false;
  await again.sync(); await two.cloud.sync();
  assert.equal(again.pending(), false);
  assert.equal(two.S.games.g.score, 7);
  assert.equal(two.S.teams.a, undefined);
});

test('a deleted tournament stays deleted, even from a device that was away', async () => {
  const server = aws(), one = device(server), two = device(server);
  fill(one); await one.cloud.start(); await two.cloud.start();
  two.S.games.g = { ...two.S.games.g, score: 3 };
  await one.cloud.remove('t');
  for (const kind of kinds) one.S[kind] = {};
  await two.cloud.sync(); await one.cloud.sync();
  for (const { S } of [one, two]) assert.equal(Object.keys(S.tours).length + Object.keys(S.games).length, 0);
});

test('a browser that lost its copy gets everything back instead of deleting it', async () => {
  const server = aws(), one = device(server);
  fill(one); await one.cloud.start();
  for (const kind of kinds) for (const id of Object.keys(one.S[kind])) delete one.S[kind][id];
  await one.open().start();
  assert.equal(one.S.tours.t.name, 'Cup');
  assert.ok(one.S.games.g);
});

test('a big tournament is sent in parts, with the tournament first', async () => {
  const server = aws(), one = device(server), two = device(server);
  fill(one);
  for (let i = 0; i < 450; i++) one.S.games['g' + i] = { id: 'g' + i, tour: 't' };
  await one.cloud.start();
  assert.equal(server.saves, 3);
  assert.equal([...server.rows.values()][0].kind, 'tours');
  await two.cloud.start();
  assert.equal(Object.keys(two.S.games).length, 451);
});

test('merging keeps a field removed here', () => {
  assert.deepEqual(merge({ a: 1, b: 1 }, { b: 1 }, { a: 1, b: 2 }), { b: 2 });
});

test('a page left open only keeps checking while games are on', () => {
  const noon = Date.parse('2027-01-02T12:00'), at = (when, status = 'scheduled') => [{ when, status }];
  assert.equal(attention(at('2027-01-02T12:45'), noon, 0), 'play');
  assert.equal(attention(at('2027-01-02T09:30', 'final'), noon, 0), 'play');
  assert.equal(attention(at('2027-01-02T08:00', 'live'), noon, 0), 'play');
  for (const games of [[], at(''), at('2027-01-02T08:00', 'final'), at('2027-01-02T18:00'), at('2027-01-01T12:00', 'live'), at('2027-01-09T12:00')]) {
    assert.equal(attention(games, noon, noon - 11 * 60e3), '');
    assert.equal(attention(games, noon, noon - 9 * 60e3), 'use');
  }
});

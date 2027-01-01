import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { exposure } from '../server/exposure.mjs';
import { exposureLink } from '../server/exposure-link.mjs';
import { afterSending, chooseScore, scoresToSend, settle } from '../src/outside-scores.js';
import { buildImport } from '../src/imports.js';

const teams = { a: { ext: '11' }, b: { ext: '12' }, c: {} };
const game = { id: 'g', ext: '100', home: 'a', away: 'b', status: 'final', hs: 44, as: 40 };
const at = '2027-01-02T15:00:00.000Z', soon = '2027-01-02T15:05:00.000Z', later = '2027-01-02T16:00:00.000Z';
const outside = (now, more) => ({ ...game, outside: { now, ...more } });

test('only final scores of games Exposure knows are sent, once', () => {
  assert.deepEqual(scoresToSend([game], teams), [{ id: 100, home: 11, away: 12, hs: 44, as: 40, was: [] }]);
  for (const change of [{ status: 'live' }, { status: 'scheduled' }, { status: 'forfeit', hs: null, as: null }, { hs: 0, as: 0 }, { hs: '' }, { ext: '' }, { away: 'c' }, { clash: '45-40' }, { outside: { now: '44-40' } }])
    assert.deepEqual(scoresToSend([{ ...game, ...change }], teams), [], JSON.stringify(change));
  assert.deepEqual(scoresToSend([outside('43-40', { was: '42-40' })], teams)[0].was, ['43-40', '42-40']);
});
test('a sent score is remembered, and a fixed one is sent again', () => {
  const sent = afterSending(game, game, { done: true }, at);
  assert.deepEqual(sent.outside, { now: '44-40', at });
  const fixed = { ...sent, hs: 46 }, [next] = scoresToSend([fixed], teams);
  assert.deepEqual(afterSending(fixed, next, { done: true }, soon).outside, { now: '46-40', was: '44-40', at: soon });
  assert.equal(afterSending(game, game, { theirs: '45-40' }, at).clash, '45-40');
  assert.equal(afterSending(game, game, { error: 'no' }, at), game);
});
test('an update from Exposure never undoes a score by accident', () => {
  const sent = outside('46-40', { was: '44-40', at }), ours = { ...sent, hs: 46 };
  assert.equal(settle(ours, '44-40', soon).hs, 46, 'an old answer right after sending');
  assert.equal(settle({ ...outside('44-40'), hs: 46 }, '44-40', later).clash, undefined, 'ours is on its way');
  assert.equal(settle(game, '', later), game, 'not sent yet');
  assert.equal(settle(ours, '', soon), ours);
  assert.equal(settle(ours, '', later).clash, 'none', 'it never arrived');
  assert.equal(settle(outside('44-40', { at }), '45-40', later), null, 'fixed in Exposure, so take it');
  assert.equal(settle(game, '45-40', later).clash, '45-40', 'both entered one');
  assert.equal(settle({ ...outside('44-40', { at }), scoring: { events: [1] } }, '45-40', later).clash, '45-40', 'never over a scorekeeper’s game');
  assert.equal(settle({ ...game, clash: '45-40' }, '44-40', later).clash, undefined, 'they match again');
  assert.equal(settle({ ...game, status: 'scheduled' }, '44-40', later), null);
  const live = { ...game, status: 'live' };
  assert.equal(settle(live, '44-40', later), live);
});
test('the director chooses which score is right', () => {
  const clash = { ...game, clash: '45-40' };
  assert.deepEqual(scoresToSend([chooseScore(clash, true)], teams)[0].was, ['45-40']);
  const theirs = chooseScore(clash, false);
  assert.deepEqual([theirs.hs, theirs.as, theirs.clash], [45, 40, undefined]);
  assert.deepEqual(scoresToSend([theirs], teams), []);
  assert.equal(scoresToSend([chooseScore({ ...outside('44-40', { at }), clash: 'none' }, true)], teams).length, 1);
});
test('a connected import keeps our score and its order, and a file still brings its own', () => {
  const plan = { divisions: [{ key: '1', name: '14U' }], teams: [['11', 'Hawks'], ['12', 'Bulls']].map(([key, name]) => ({ key, name, division: '1', pool: 'A', roster: null })),
    games: [{ key: '100', division: '1', home: '12', away: '11', homeText: '', awayText: '', when: '2027-01-02T09:00', date: '2027-01-02', venue: 'Gym', court: '1', bracket: false, typed: true, label: '', hs: 40, as: 44 }], places: { 11: 1, 12: 2 } };
  const records = { tours: { t: { id: 't', source: { type: 'exposure', connected: true, sendScores: false } } }, leagues: { l: { id: 'l', tour: 't', ext: '1', name: '14U' } },
    teams: { a: { id: 'a', tour: 't', league: 'l', ext: '11', name: 'Hawks' }, b: { id: 'b', tour: 't', league: 'l', ext: '12', name: 'Bulls' } },
    games: { g: { ...game, tour: 't', league: 'l', stage: 'pool', scoring: { events: [1] } } } };
  const run = source => buildImport(plan, { tour: 't', records, details: { name: 'Cup' }, source, sport: 's', now: later, newId: () => 'new' }).changes;
  const made = run({ type: 'exposure' });
  assert.deepEqual(made.games.g.outside, { now: '44-40' }, 'home and away are the other way around there');
  assert.equal(made.games.g.clash, undefined);
  assert.equal(made.tours.t.placesOf, 'g:44-40');
  assert.equal(made.tours.t.source.sendScores, false);
  records.tours.t.source = { type: 'exposure' };
  records.games.g = { ...game, tour: 't', league: 'l', stage: 'pool', hs: 50 };
  assert.deepEqual([run({ type: 'exposure' }).games.g.hs, run({ type: 'exposure' }).games.g.outside], [40, undefined]);
});

const keys = { key: 'KEY1234', secret: 'secret-1' };
function site(games, refuse) {
  const puts = [];
  return { puts, games, send: async (address, options) => {
    const url = new URL(address), method = options.method || 'GET', stamp = options.headers.Timestamp;
    const signed = createHmac('sha256', keys.secret).update(`${keys.key}&${method}&${stamp}&${url.pathname}`.toUpperCase()).digest('base64');
    if (options.headers.Authentication !== `${keys.key}.${signed}`) return Response.json({ Errors: [{ Code: 5, Message: 'Invalid' }] }, { status: 401 });
    if (method === 'GET') { const found = games.find(item => item.Id === +url.searchParams.get('id')); return found ? Response.json({ Game: found }) : Response.json({ Errors: [{ Code: 1, Message: 'Game not found' }] }, { status: 400 }); }
    if (refuse) return Response.json({ Errors: [refuse] }, { status: 400 });
    puts.push(JSON.parse(options.body));
    return Response.json({});
  } };
}
const there = (Id, hs, as, more) => ({ Id, Division: { Event: { Id: 5 } }, HomeTeam: { TeamId: 11, Score: hs }, AwayTeam: { TeamId: 12, Score: as }, ...more });
const one = { id: 100, home: 11, away: 12, hs: 44, as: 40, was: [] };
const go = (exposed, games = [one], event = 5) => exposure({ ...keys, action: 'scores', event, games }, { send: exposed.send }).then(answer => answer.scores);

test('Exposure gets the score and nothing else', async () => {
  const empty = site([there(100, null, null)]);
  assert.deepEqual(await go(empty), [{ id: 100, done: true }]);
  assert.deepEqual(empty.puts, [{ Id: 100, HomeScore: 44, AwayScore: 40 }]);
  const turned = site([there(100, 0, 0, { HomeTeam: { TeamId: 12 }, AwayTeam: { TeamId: 11 } })]);
  await go(turned);
  assert.deepEqual(turned.puts, [{ Id: 100, HomeScore: 40, AwayScore: 44 }]);
});
test('a score that is already there is never sent twice or replaced', async () => {
  const same = site([there(100, 44, 40)]), other = site([there(100, 45, 40)]);
  assert.deepEqual(await go(same), [{ id: 100, done: true }]);
  assert.deepEqual(await go(other), [{ id: 100, theirs: '45-40' }]);
  assert.equal(same.puts.length + other.puts.length, 0);
  assert.deepEqual(await go(other, [{ ...one, was: ['45-40'] }]), [{ id: 100, done: true }]);
  assert.equal(other.puts.length, 1);
});
test('the wrong game, teams or tournament gets nothing, and does not stop the others', async () => {
  const mixed = site([there(100, null, null), there(101, null, null, { AwayTeam: { TeamId: 99 } }), there(103, null, null, { Division: { Event: { Id: 6 } } })]);
  const answers = await go(mixed, [100, 101, 102, 103].map(id => ({ ...one, id })));
  assert.equal(answers[0].done, true);
  assert.ok(answers.slice(1).every(answer => answer.error && !answer.done));
  assert.equal(mixed.puts.length, 1);
  assert.match((await go(site([there(100, null, null)], { Code: 2, Message: 'Score is invalid' })))[0].error, /didn’t take this score.*Score is invalid/);
  for (const games of [[], null, [{ ...one, hs: -1 }], [{ ...one, hs: 1.5 }], [{ ...one, id: '100' }], [{ ...one, hs: 0, as: 0 }], Array(6).fill(one)]) await assert.rejects(go(mixed, games), { status: 400 });
});
test('refused keys stop everything and say so', async () => {
  await assert.rejects(exposure({ key: keys.key, secret: 'wrong-one', action: 'scores', event: 5, games: [one] }, { send: site([there(100)]).send }), { status: 400, message: /didn’t accept/ });
});
test('only the owner can send, for the tournament they connected', async () => {
  const asked = [], rows = { tournaments: [{ id: 't' }], exposure_links: [{ event_id: '5', api_key: 'k', secret: 's' }] };
  const db = tables => ({ from: name => { const self = { select: () => self, eq: () => self, is: () => self, then: done => done({ data: tables[name] || [], error: null }) }; return self; } });
  const link = exposureLink({ asPerson: token => db(token === 'ann' ? rows : {}), asServer: () => db(rows), connect: async input => { asked.push(input); return { scores: [] }; } });
  await link({ action: 'scores', tournament: 't', event: 999, games: [one] }, 'ann');
  assert.deepEqual(asked, [{ key: 'k', secret: 's', action: 'scores', event: 5, games: [one] }]);
  await assert.rejects(link({ action: 'scores', tournament: 't', games: [one] }, 'ben'), { status: 403 });
  await assert.rejects(link({ action: 'scores', tournament: 't', games: [one] }), { status: 401 });
});

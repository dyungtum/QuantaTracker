import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { exposureLink, pause } from '../server/exposure-link.mjs';
import { makeServer } from '../server/connect.mjs';

// Just enough of the database: filters, one update, one upsert.
function table(rows) {
  const query = work => {
    const tests = [];
    const self = {
      eq: (key, value) => (tests.push(row => row[key] === value), self), is: (key, value) => (tests.push(row => (row[key] ?? null) === value), self),
      lt: (key, value) => (tests.push(row => row[key] < value), self), select: () => self,
      then: (resolve, reject) => Promise.resolve().then(() => ({ data: work(row => tests.every(check => check(row))), error: null })).then(resolve, reject),
    };
    return self;
  };
  return {
    select: () => query(match => rows.filter(match)),
    update: change => query(match => rows.filter(match).map(row => Object.assign(row, change))),
    delete: () => query(match => rows.filter(match).map(row => rows.splice(rows.indexOf(row), 1)[0])),
    upsert: row => query(() => { const old = rows.find(item => item.tournament_id === row.tournament_id); if (old) Object.assign(old, row); else rows.push({ ...row }); return [row]; }),
  };
}
const ann = 'a'.repeat(24), ben = 'b'.repeat(24), keys = { key: 'key-12345678', secret: 'secret-12345678' };
function setup(connect = async () => ({ event: { Name: 'Cup' } })) {
  const links = [], asked = [];
  let time = Date.parse('2027-01-01T12:00:00Z');
  const link = exposureLink({
    asPerson: token => ({ from: () => table(token === ann ? [{ id: 't', deleted_at: null }, { id: 'old', deleted_at: '2027' }] : []) }),
    asServer: () => ({ from: name => { assert.equal(name, 'exposure_links'); return table(links); } }),
    connect: async input => { asked.push(input); return connect(input); }, now: () => time,
  });
  return { link, links, asked, wait: ms => { time += ms; } };
}

test('keys are saved once they open the tournament, and never sent back', async () => {
  const { link, links, asked, wait } = setup();
  const kept = await link({ action: 'keep', tournament: 't', event: 5, ...keys }, ann);
  assert.equal(links.length, 1);
  wait(pause + 1);
  const checked = await link({ action: 'check', tournament: 't' }, ann);
  assert.equal(checked.result.event.Name, 'Cup');
  assert.deepEqual(asked.at(-1), { ...keys, action: 'event', event: 5 });
  for (const answer of [kept, checked]) assert.doesNotMatch(JSON.stringify(answer), /12345678/);
});
test('keys that don’t work are not saved', async () => {
  const { link, links } = setup(async () => { throw Object.assign(Error('Exposure said no'), { status: 401 }); });
  await assert.rejects(link({ action: 'keep', tournament: 't', event: 5, ...keys }, ann), /said no/);
  assert.equal(links.length, 0);
});
test('only the signed-in owner gets anything', async () => {
  const { link, asked } = setup();
  await link({ action: 'keep', tournament: 't', event: 5, ...keys }, ann);
  for (const action of ['keep', 'check', 'forget']) {
    await assert.rejects(link({ action, tournament: 't', event: 5, ...keys }, ben), { status: 403 });
    await assert.rejects(link({ action, tournament: 't', event: 5, ...keys }), { status: 401 });
    await assert.rejects(link({ action, tournament: 'old', event: 5, ...keys }, ann), { status: 403 });
  }
  assert.equal(asked.length, 1);
});
test('several devices only ask Exposure once', async () => {
  const { link, asked, wait } = setup();
  assert.deepEqual(await link({ action: 'check', tournament: 't' }, ann), { missing: true });
  await link({ action: 'keep', tournament: 't', event: 5, ...keys }, ann);
  assert.deepEqual(await link({ action: 'check', tournament: 't' }, ann), { wait: true });
  wait(pause + 1);
  const answers = [await link({ action: 'check', tournament: 't' }, ann), await link({ action: 'check', tournament: 't' }, ann)];
  assert.ok(answers[0].result && answers[1].wait);
  assert.equal(asked.length, 2);
  await link({ action: 'forget', tournament: 't' }, ann);
  assert.deepEqual(await link({ action: 'check', tournament: 't' }, ann), { missing: true });
});
test('the server takes the sign-in from the header and only answers our own page', async () => {
  const seen = [], server = makeServer(async () => ({}), async (input, token) => { seen.push([input.action, token]); return { wait: true }; });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const site = `http://127.0.0.1:${server.address().port}`;
  const send = headers => fetch(site + '/connect/link', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{"action":"check"}' });
  try {
    assert.equal((await send({ Origin: 'https://elsewhere.example', Authorization: 'Bearer ' + ann })).status, 403);
    assert.deepEqual(await (await send({ Origin: site, Authorization: 'Bearer ' + ann })).json(), { wait: true });
    await send({ Origin: site });
    assert.deepEqual(seen, [['check', ann], ['check', undefined]]);
  } finally { server.close(); }
});

// Keeps a signed-in director's tournaments the same in this browser and on AWS.
//
// This browser always has a full working copy, so nothing waits for the connection. Every change made here is sent,
// and changes made on other devices are fetched. Each record (a team, a game) travels on its own. If the same one was
// changed in two places, both changes are kept field by field, and the newest one here wins where they disagree.
export const kinds = ['tours', 'leagues', 'teams', 'games'];

const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => [key, sorted(value[key])])) : value;
// AWS gives keys back in its own order, so compare by content.
export const print = value => value ? JSON.stringify(sorted(value)) : '';

export function merge(base, here, there) {
  if (!here || !there) return here || null;
  const result = { ...there };
  for (const key of new Set([...Object.keys(here), ...Object.keys(base || {})])) {
    if (print({ v: here[key] }) === print({ v: base?.[key] })) continue;
    if (here[key] === undefined) delete result[key]; else result[key] = here[key];
  }
  return result;
}

// Every look at the database keeps it awake, and awake is what it charges for. So an open page looks often only while
// games are on or someone is using it. A page left open overnight leaves the database asleep.
//   'play': a game starts within the hour or started in the last three. 'use': someone touched the page lately.
const hour = 36e5;
export const resting = 5 * 60e3;
export function attention(games, now, touched) {
  if (games.some(game => { const from = now - Date.parse(game.when); return from > -hour && from < 3 * hour || game.status === 'live' && from > 0 && from < 6 * hour; })) return 'play';
  return now - touched < resting ? 'use' : '';
}

// records(): {tours,leagues,teams,games} as they are here. receive(changes): write what came from AWS. api: see aws/cloud.js.
// memory: {load,save}, so changes made offline are still known after the page is reloaded.
export function tourCloud({ me, api, records, receive, memory, status = () => {}, later = setTimeout, stop = clearTimeout }) {
  let known = {}, seen = '', timer = 0, working = null, again = false, closed = false, started = false, failures = 0;
  const key = (tour, kind, id) => `${tour}|${kind}|${id}`;
  const remember = () => memory.save({ known, seen });

  function mine() {
    const all = records(), own = new Set(Object.values(all.tours).filter(tour => tour.owner === me).map(tour => tour.id)), list = new Map();
    for (const id of own) list.set(key(id, 'tours', id), { tour: id, kind: 'tours', id, data: all.tours[id] });
    for (const kind of kinds.slice(1)) for (const item of Object.values(all[kind])) if (own.has(item.tour)) list.set(key(item.tour, kind, item.id), { tour: item.tour, kind, id: item.id, data: item });
    return { own, list };
  }

  async function pull() {
    const { tournaments, rows, cursor } = await api.loadTournaments(seen);
    const { own, list } = mine(), changes = { tours: {}, leagues: {}, teams: {}, games: {} };
    let any = false;
    const set = (kind, id, data) => { changes[kind][id] = data; any = true; };
    const live = new Set(tournaments.filter(tour => !tour.deleted).map(tour => tour.id));
    for (const { id, deleted } of tournaments) {
      if (!deleted) continue;
      if (own.has(id)) for (const item of list.values()) if (item.tour === id) set(item.kind, item.id, null);
      for (const name of Object.keys(known)) if (name.startsWith(`${id}|`)) delete known[name];
    }
    for (const row of rows) {
      const name = key(row.tour, row.kind, row.id), before = known[name];
      if (!live.has(row.tour) || before?.revision >= row.revision) continue;
      const here = list.get(name)?.data || null;
      const changed = before && print(here) !== print(before.data);
      const next = changed ? here && row.data ? merge(before.data, here, row.data) : here : row.data;
      known[name] = { revision: row.revision, data: row.data };
      if (print(next) !== print(here)) set(row.kind, row.id, next);
    }
    if (any) await receive(changes);
    seen = cursor;
    remember();
  }

  async function push() {
    const { own, list } = mine(), byTour = new Map();
    const add = (tour, change) => byTour.set(tour, [...byTour.get(tour) || [], change]);
    for (const [name, { tour, kind, id, data }] of list) if (print(data) !== print(known[name]?.data)) add(tour, { kind, id, data, was: known[name]?.revision || 0 });
    for (const [name, { revision, data }] of Object.entries(known)) {
      const [tour, kind, id] = name.split('|');
      if (data && own.has(tour) && !list.has(name)) add(tour, { kind, id, data: null, was: revision });
    }
    let clashed = false;
    for (const [tour, all] of byTour) {
      // The tournament itself goes first, so another device never gets games without it.
      all.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
      for (let i = 0; i < all.length; i += 200) {
        const part = all.slice(i, i + 200), sent = part.map(change => ({ ...change, data: change.data && JSON.parse(print(change.data)) }));
        const clashes = await api.saveTournament(tour, sent);
        if (clashes === null) { await gone(tour); break; }
        if (clashes.length) { clashed = true; break; }
        for (const change of sent) known[key(tour, change.kind, change.id)] = { revision: change.was + 1, data: change.data };
        remember();
      }
    }
    return clashed;
  }
  // Deleted from another device while this one was away.
  async function gone(tour) {
    const changes = { tours: {}, leagues: {}, teams: {}, games: {} };
    for (const item of mine().list.values()) if (item.tour === tour) changes[item.kind][item.id] = null;
    await receive(changes);
    for (const name of Object.keys(known)) if (name.startsWith(`${tour}|`)) delete known[name];
    remember();
  }

  async function round() {
    await pull();
    for (let tries = 0; tries < 4 && await push(); tries++) await pull();
  }
  // One round at a time. Anything that happens during a round is picked up by the next one.
  function sync() {
    if (closed) return Promise.resolve();
    stop(timer); timer = 0;
    if (working) { again = true; return working; }
    working = (async () => {
      try {
        do { again = false; await round(); } while (again && !closed);
        failures = 0;
        status('saved');
      } catch (error) {
        status('waiting', error);
        timer = later(() => sync().catch(() => {}), Math.min(60e3, 3e3 * 2 ** failures++));
        throw error;
      } finally { working = null; }
    })();
    return working;
  }

  return {
    async start() {
      const saved = await memory.load().catch(() => null);
      if (saved?.known) ({ known, seen } = saved);
      started = true;
      // A browser that lost its copy gets everything again.
      if (Object.keys(known).length && !mine().own.size) { known = {}; seen = ''; }
      return sync();
    },
    // Something changed here. Wait a moment, so a burst of plays goes together.
    touch() {
      if (!started || closed || working) { again = Boolean(working) || again; return; }
      if (timer) return;
      timer = later(() => sync().catch(() => {}), 1200);
    },
    sync,
    async remove(tour) {
      await working?.catch(() => {});
      await api.deleteTournament(tour);
      for (const name of Object.keys(known)) if (name.startsWith(`${tour}|`)) delete known[name];
      remember();
    },
    pending() { const { list } = mine(); return [...list].some(([name, item]) => print(item.data) !== print(known[name]?.data)); },
    close() { closed = true; stop(timer); },
  };
}

// What's been sent and fetched, kept next to the tournaments in this browser.
export function cloudMemory(person) {
  const open = () => new Promise((resolve, reject) => {
    const request = indexedDB.open('quantatracker-cloud', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('memory');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const run = async (mode, work) => {
    const database = await open();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('memory', mode), request = work(transaction.objectStore('memory'));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally { database.close(); }
  };
  return { load: () => run('readonly', store => store.get(person)), save: value => run('readwrite', store => store.put(value, person)).catch(() => {}), clear: () => run('readwrite', store => store.delete(person)).catch(() => {}) };
}

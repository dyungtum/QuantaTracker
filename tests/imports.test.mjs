import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { addRosters, buildImport, findTable, isPlaceholder, missingColumns, parseDelimited, planFromExposure, planProblem, readDate, readTable, readTime, rosterFields, scheduleFromTable, usualLength } from '../src/imports.js';
import { needsTies, inferColumns, isExposureTable, isGrid, nameFromExport } from '../src/imports.js';
import { sampleExposure, sampleSchedule } from '../src/import-samples.js';
import { exposure } from '../server/exposure.mjs';
import worker from '../server/profile-worker.mjs';

const today = '2026-12-27', file = async name => new Blob([await readFile(new URL(name, import.meta.url))]);
const read = text => { const table = findTable(parseDelimited(text)); return scheduleFromTable(table, table.columns, today); };
let made = 0;
const build = (plan, records = {}, tour = '', details = { name: 'Cup', city: '' }) => buildImport(plan, { tour, records: { tours: {}, leagues: {}, teams: {}, games: {}, ...records }, details,
  source: { type: 'file' }, sport: 'ball', now: '2026-12-27T10:00', newId: () => `id${++made}` });
const apply = (records, changes) => Object.fromEntries(Object.entries(changes).map(([kind, rows]) =>
  [kind, Object.fromEntries(Object.entries({ ...records[kind], ...rows }).filter(([, row]) => row))]));

test('dates and times are read the ways people and Excel write them', () => {
  for (const [text, want] of [['1/9/2027', '2027-01-09'], ['01/09/27', '2027-01-09'], ['2027-01-09', '2027-01-09'], ['Sat 1/9', '2027-01-09'], ['Saturday, January 9, 2027', '2027-01-09'],
    ['Dec 28', '2026-12-28'], ['46396', '2027-01-09'], ['1/9/2027 9:00 AM', '2027-01-09'], ['2/30/2027', ''], ['soon', '']]) assert.equal(readDate(text, today), want, text);
  for (const [text, want] of [['9:00 AM', '09:00'], ['12:15 PM', '12:15'], ['12:00 am', '00:00'], ['1:30p', '13:30'], ['9 AM', '09:00'], ['14:05', '14:05'], ['0.375', '09:00'], ['9:00 AM - 10:00 AM', '09:00'], ['Noon', '12:00'], ['TBD', '']])
    assert.equal(readTime(text), want, text);
});
test('bracket places are told apart from team names', () => {
  for (const name of ['TBD', 'Winner of Game 5', 'Loser Game 2', 'W12', '1st Pool A', '2nd Place', 'Seed 3', '#4 Seed', 'A1', 'Pool B #2']) assert.ok(isPlaceholder(name), name);
  for (const name of ['3rd Street Ballers', 'Winners Circle Elite'.replace('Winners ', 'Champion '), 'Team 1', 'Hawks 2', 'All In', 'Open Gym Premier', 'A1 Hoops', '4th Quarter Elite']) assert.ok(!isPlaceholder(name), name);
});
test('a spreadsheet becomes divisions, teams and games', () => {
  const plan = read('\uFEFFSpring Cup\n\nGame #,Date,Time,Division,Pool,Home,Visitor,Venue,Court\n1,1/9/2027,9:00 AM,14U,Pool A,"Hawks, Red",Bulls,Main Gym,1\n2,1/9/2027,10:00 AM,14U,A,Bulls,Kings,Main Gym,Court 2\n3,1/10/2027,9:00 AM,14U,,Winner of Game 1,Seed 2,Main Gym,1\n4,1/10/2027,11:00 AM,14U,A,Kings,BYE,Main Gym,1\n5,,,14U,A,Kings,,,\n');
  assert.deepEqual(plan.teams.map(team => [team.name, team.pool]), [['Hawks, Red', 'A'], ['Bulls', 'A'], ['Kings', 'A']]);
  assert.deepEqual(plan.games.map(game => [game.key, game.when, game.court, game.bracket, game.homeText]), [['#1', '2027-01-09T09:00', 'Court 1', false, ''],
    ['#2', '2027-01-09T10:00', 'Court 2', false, ''], ['#3', '2027-01-10T09:00', 'Court 1', true, 'Winner of Game 1']]);
  assert.match(plan.issues.join(' '), /1 row left out.*row 8/);
  assert.match(plan.issues.join(' '), /1 bye left out: row 7/);
});
test('other layouts work: tabs, one matchup column, days on their own line, repeated game numbers', () => {
  const plan = read('Date\tTime\tMatchup\tLocation\nSaturday 1/9/2027\t\t\t\n\t9:00\tHawks vs Bulls\tEast Gym - Court 3\n\t10:00\tKings @ Hawks\tEast Gym Court 4\n');
  assert.deepEqual(plan.games.map(game => [game.when, game.venue, game.court]), [['2027-01-09T09:00', 'East Gym', 'Court 3'], ['2027-01-09T10:00', 'East Gym', 'Court 4']]);
  assert.equal(plan.divisions[0].name, 'All teams');
  const twice = read('Game,Date,Time,Division,Home,Away\n1,1/9/2027,9:00,14U,A Team,B Team\n1,1/9/2027,9:00,16U,A Team,B Team\n');
  assert.deepEqual(twice.games.map(game => game.key), ['14u#1', '16u#1']);
  assert.equal(twice.teams.length, 4);
});
// The three files a director gets from Exposure Events, Scores → Export. Real layout, made-up teams.
const exported = (names, change = text => text) => change(['GameId,Type,Date,Time,Location,Division,Away,Home,AwayScore,HomeScore,StreamingType,StreamingUrl,Label,Status,Note',
  ...[['44481152', 'Pool A', '8:00 AM', 'The High School (1)', '16U', 0, 1], ['44481155', 'Pool A', '8:00 AM', 'The Middle School (Main)', '17U', 3, 4], ['44481153', 'Pool A', '9:00 AM', 'The High School (1)', '16U', 1, 2]]
    .map(([id, type, time, place, division, away, home]) => [id, type, '1/9/2027', time, place, division, names[away], names[home], '', '', '', '', '', '', ''].map(cell => `"${cell}"`).join(','))].join('\r\n') + '\r\n');
const five = ['Lake Hawks', 'Minneapolis Lakers Elite 16U Black', 'Bay Bears', 'Owls', 'Rush'];
test('Exposure’s Default export imports as it is', () => {
  const text = exported(five), table = findTable(parseDelimited(text)), plan = read(text);
  assert.ok(isExposureTable(table) && !isGrid(table));
  assert.deepEqual(plan.issues, []);
  assert.equal(planProblem(plan), '');
  assert.deepEqual(plan.games.map(game => [game.key, game.when, game.venue, game.court, game.bracket]), [['44481152', '2027-01-09T08:00', 'The High School', 'Court 1', false],
    ['44481155', '2027-01-09T08:00', 'The Middle School', 'Main', false], ['44481153', '2027-01-09T09:00', 'The High School', 'Court 1', false]]);
  assert.deepEqual(plan.teams.map(team => [team.name, team.pool]), [[five[1], 'A'], [five[0], 'A'], ['Rush', 'A'], ['Owls', 'A'], ['Bay Bears', 'A']]);
  assert.equal(plan.teams.find(team => team.key === plan.games[0].home).name, five[1], 'the second team is home');
  const scored = read(exported(five, text => text.replace('"Lake Hawks","Minneapolis Lakers Elite 16U Black","",""', '"Lake Hawks","Minneapolis Lakers Elite 16U Black","41","38"')));
  assert.deepEqual([scored.games[0].as, scored.games[0].hs], [41, 38]);
  // Exported again after a game moved: the same game, not a second one.
  const first = build(plan), records = apply({}, first.changes);
  const again = build(read(exported(five, text => text.replace('"9:00 AM","The High School (1)"', '"2:00 PM","The Middle School (Main)"'))), records, first.id);
  assert.deepEqual([again.summary.moved, again.summary.added, again.summary.same], [1, 0, 2]);
});
test('Exposure hides a team’s name until its credit is applied', () => {
  const hidden = '(Apply Credit)', none = read(exported(Array(5).fill(hidden)));
  assert.equal(none.teams.length, 0);
  assert.match(planProblem(none), /hid the team names/);
  const some = read(exported([five[0], hidden, ...five.slice(2)]));
  assert.equal(planProblem(some), '');
  assert.match(some.issues.join(' '), /2 games are missing a team name/);
  assert.deepEqual([some.games[0].home, some.games[0].homeText, some.games[0].bracket], [null, 'TBD', false]);
  // The name fills in on the next export.
  const first = build(some), records = apply({}, first.changes), next = build(read(exported(five)), records, first.id);
  assert.deepEqual([next.summary.added, next.summary.removed], [0, 0]);
  assert.ok(Object.values(apply(records, next.changes).games).every(game => game.home && game.away));
});
test('Exposure’s grids are recognized, and its file name gives the tournament’s name', () => {
  const full = 'Test Tournament\n"","The High School","The Middle School"\n"","1","1"\n"","1/9/2027",""\n"8:00 AM","Hawks\nvs.\nBears\n16U - Pool A","Owls\nvs.\nRush\n17U - Pool A"\n';
  const condensed = 'Test Tournament\n"","The High School","The Middle School"\n"","1","1"\n"","1/9/2027",""\n"8:00 AM","A1 vs. A2\n16U","A1 vs. A2\n17U"\n';
  for (const text of [full, condensed]) assert.ok(isGrid(findTable(parseDelimited(text))));
  assert.ok(!isGrid(findTable(parseDelimited(sampleSchedule(today)))));
  for (const [file, want] of [['test-tournament-game.csv', 'Test Tournament'], ['15th-annual-run-n-slam-game (1).csv', '15th Annual Run N Slam'], ['test-tournament-games_1.csv', 'Test Tournament'], ['schedule.csv', '']]) assert.equal(nameFromExport(file), want);
});
test('missing columns, long seasons and likely typos are pointed out', () => {
  assert.deepEqual(missingColumns(findTable(parseDelimited('Day,Host,Guest\n1/9,A,B')).columns), ['Home team']);
  assert.match(planProblem(read('Date,Home,Away\n1/9/2027,Hawks,Bulls\n2/9/2027,Hawks,Bulls\n')), /32 days/);
  assert.match(planProblem(read('Date,Home,Away\n')), /No games/);
  const plan = read('Date,Time,Home,Away\n1/9/2027,9:00,Lakeside Lightning,Bulls A\n1/9/2027,10:00,Lakeside Lightnin,Bulls B\n');
  assert.equal(plan.issues.filter(issue => /same team/.test(issue)).length, 1);
});
test('an Excel file is read from whichever sheet holds the schedule', async () => {
  const table = await readTable(await file('schedule.xlsx')), plan = scheduleFromTable(table, table.columns, today);
  assert.deepEqual(plan.teams.map(team => team.name), ['Tigers & Co', 'Bears', 'Lions']);
  assert.deepEqual(plan.games.map(game => [game.when, game.venue, game.court, game.hs, game.label]), [['2027-03-06T09:00', 'Main Gym', 'Court 1', null, ''],
    ['2027-03-06T13:30', 'Main Gym', 'Court 2', 41, ''], ['2027-03-07T10:15', 'Main Gym', 'Court 1', null, 'Championship']]);
  await assert.rejects(readTable(new Blob(['%PDF-1.4'])), /PDF/);
});
test('rosters match by team and division, with or without names', () => {
  const plan = read('Date,Division,Home,Away\n1/9/2027,14U,Hawks,Bulls\n1/9/2027,16U,Hawks,Kings\n');
  const table = findTable(parseDelimited('Team,Division,First Name,Last Name,Jersey #\nHawks,16U,Ana,Lee,4\nBulls,,Jo,Kim,12\n,,,,7\nGhosts,,A,B,1\nHawks,,No,Division,9\n'), rosterFields);
  const { players, matched, unknown, teams } = addRosters(plan, table);
  assert.deepEqual([players, matched, unknown], [3, 2, ['Ghosts', 'Hawks']]);
  const { changes } = build({ ...plan, teams });
  assert.deepEqual(Object.values(changes.teams).filter(team => team.roster.length).map(team => team.roster.map(player => [player.num, player.name])), [[['12', 'Jo Kim'], ['7', '#7']], [['4', 'Ana Lee']]]);
});
test('bringing a schedule in again moves games without touching anything recorded here', () => {
  const rows = 'Game,Date,Time,Division,Home,Away,Court\n1,1/9/2027,9:00 AM,14U,Hawks,Bulls,1\n2,1/9/2027,10:00 AM,14U,Kings,Hawks,1\n3,1/9/2027,11:00 AM,14U,Bulls,Kings,1\n4,1/10/2027,9:00 AM,14U,Winner,Seed 2,1\n';
  const first = build(read(rows));
  assert.deepEqual([first.summary.added, Object.keys(first.changes.teams).length], [4, 3]);
  let records = apply({ sports: {} }, first.changes);
  const again = build(read(rows), records, first.id);
  assert.deepEqual([again.summary.same, again.summary.added, Object.keys(again.changes.games).length], [4, 0, 0]);
  const [one, , three] = Object.values(records.games);
  one.scoring = { version: 2, period: 1, opening: { home: 0, away: 0 }, audit: [], events: [{ id: 'x' }] }; one.status = 'live'; one.hs = 9;
  Object.values(records.teams)[0].roster = [{ playerId: 'p', num: '4', name: 'Kept Player' }];
  const next = build(read(rows.replace('9:00 AM,14U,Hawks', '8:00 AM,14U,Hawks').replace('10:00 AM', '1:00 PM').replace(/3,.*\n/, '').replace('Winner,Seed 2', 'Hawks,Kings')), records, first.id);
  assert.deepEqual([next.summary.kept, next.summary.moved, next.summary.removed, next.summary.changed], [1, 1, 1, 1]);
  assert.equal(next.changes.games[one.id], undefined);
  assert.equal(next.changes.games[three.id], null);
  records = apply(records, next.changes);
  assert.equal(Object.values(records.teams)[0].roster[0].name, 'Kept Player');
  assert.equal(records.games[one.id].hs, 9);
  assert.ok(Object.values(records.games).find(game => game.stage === 'playoff').home);
});
test('a result entered here survives an update that has no score for it', () => {
  const rows = 'Game,Date,Time,Type,Home,Away\n1,1/9/2027,9:00,Final,Seed 1,Seed 2\n2,1/9/2027,8:00,Pool,Hawks,Bulls\n';
  const first = build(read(rows)), records = apply({}, first.changes), final = Object.values(records.games).find(game => game.stage === 'playoff'), [hawks, bulls] = Object.values(records.teams);
  Object.assign(final, { home: hawks.id, away: bulls.id, status: 'final', hs: 40, as: 38 });
  const next = build(read(rows), records, first.id);
  assert.deepEqual([next.summary.kept, next.changes.games[final.id]], [1, undefined]);
  const scored = build(read(rows.replace('Away\n', 'Away,Home Score,Away Score\n').replace('Seed 1,Seed 2', 'Hawks,Bulls,41,38')), records, first.id);
  assert.equal(scored.changes.games[final.id].hs, 41);
});
test('without game numbers, a game is still found by its teams', () => {
  const rows = 'Date,Time,Home,Away\n1/9/2027,9:00,Hawks,Bulls\n1/9/2027,12:00,Hawks,Bulls\n';
  const first = build(read(rows)), records = apply({}, first.changes), next = build(read(rows.replace('12:00', '14:00')), records, first.id);
  assert.deepEqual([next.summary.same, next.summary.moved, next.summary.added, next.summary.removed], [1, 1, 0, 0]);
});
test('the sample file and the sample event describe the same tournament', () => {
  const plan = read(sampleSchedule(today)), other = planFromExposure(sampleExposure(today));
  for (const each of [plan, other]) assert.deepEqual([each.divisions.length, each.teams.length, each.games.length, each.games.filter(game => game.bracket).length, each.issues.length], [2, 10, 16, 4, 0]);
  assert.deepEqual(plan.games.map(game => game.when), other.games.map(game => game.when));
  assert.equal(usualLength(plan), 60);
  const booked = new Set();
  for (const game of plan.games) for (const team of [game.home, game.away].filter(Boolean)) { assert.ok(!booked.has(team + game.when)); booked.add(team + game.when); }
});

/* A stand-in for Exposure Events, built from its published documentation. */
const keys = { key: '999a99he0TR297', secret: 'topsecret/Key+1=' };
function exposureSite({ games = 3, calls = [] } = {}) {
  const page = (name, all, url) => { const at = +url.searchParams.get('page'), size = +url.searchParams.get('pagesize'); return { [name]: { Results: all.slice((at - 1) * size, at * size), Page: at, PageSize: size, Total: all.length } }; };
  const team = (Id, Name) => ({ Id, Name, Division: { Id: 120, Name: '14U' }, Pools: [{ Pool: { Name: 'Pool A' }, Number: 1 }], Coaches: [{ Email: 'coach@private.test' }],
    Players: [{ Id: Id * 10, PlayerId: Id * 100, Number: '12', FirstName: 'Alex', LastName: 'Ellis', Birthdate: '1/2/2013', Email: 'kid@private.test', HomePhone: '555', Address: { StreetAddress: '1 Private Rd' }, Guardian: { Phone: '555' } }] });
  const list = Array.from({ length: games }, (_, i) => ({ Id: 64 + i, Date: '1/9/2027', Time: '9:00 AM', Division: { Id: 120, Name: '14U' }, VenueCourt: { Court: { Name: 'Main' }, Venue: { Name: 'High School' } },
    HomeTeam: { Name: 'Hawks', TeamId: 1, Pool: 'A', Score: i ? undefined : 58 }, AwayTeam: { Name: 'Bulls', TeamId: 2, Pool: 'A', Score: i ? undefined : 57 }, ...(i === 2 ? { BracketName: 'Championship', HomeTeam: { Name: 'Winner Game 1' } } : {}) }));
  return async (address, { headers }) => {
    const url = new URL(address);
    calls.push(url.pathname);
    assert.equal(url.host, 'basketball.exposureevents.com');
    assert.match(headers['User-Agent'], /^QuantaTracker/);
    const message = `${keys.key}&GET&${headers.Timestamp}&${url.pathname}`.toUpperCase();
    if (headers.Authentication !== `${keys.key}.${createHmac('sha256', keys.secret).update(message).digest('base64')}`) return Response.json({}, { status: 401 });
    if (url.pathname.endsWith('/events')) return Response.json(url.searchParams.has('id') ? { Event: { Id: 30, Name: 'Hoops Fest', StartDate: '1/9/2027', Address: { City: 'Gilbert' } } } :
      page('Events', [{ Id: 30, Name: 'Hoops Fest', StartDate: '1/9/2027', EndDate: '1/10/2027' }, { Id: 31, Name: 'Old', Archive: true }], url));
    if (url.pathname.endsWith('/teams')) return Response.json(page('Teams', [team(1, 'Hawks'), team(2, 'Bulls')], url));
    return Response.json(page('Games', list, url));
  };
}
test('Exposure Events: signed requests, every page, and nothing private passed on', async () => {
  const calls = [], send = exposureSite({ games: 120, calls });
  assert.deepEqual((await exposure({ ...keys, action: 'events' }, { send })).events.map(event => event.name), ['Hoops Fest']);
  const result = await exposure({ ...keys, action: 'event', event: 30 }, { send });
  assert.equal(result.games.length, 120);
  assert.equal(calls.filter(path => path.endsWith('/games')).length, 3);
  assert.doesNotMatch(JSON.stringify(result), /private|2013|555|topsecret|999a99/);
  const plan = planFromExposure(result);
  assert.deepEqual(plan.teams.map(team => [team.name, team.pool, team.roster]), [['Hawks', 'A', [{ key: '100', num: '12', name: 'Alex Ellis' }]], ['Bulls', 'A', [{ key: '200', num: '12', name: 'Alex Ellis' }]]]);
  assert.deepEqual(plan.games.slice(0, 3).map(game => [game.key, game.when, game.hs, game.bracket, game.homeText]), [['64', '2027-01-09T09:00', 58, false, ''], ['65', '2027-01-09T09:00', null, false, ''], ['66', '2027-01-09T09:00', null, true, 'Winner Game 1']]);
});
test('Exposure Events: blanks, a tournament that isn’t public and missing credits still import', async () => {
  const base = exposureSite({ games: 2 }), json = value => Response.json(value);
  const site = answers => async (address, options) => { const url = new URL(address), kind = url.pathname.split('/').at(-1), own = answers[kind]?.(url); return own === undefined ? base(address, options) : own; };
  const load = answers => exposure({ ...keys, action: 'event', event: 30 }, { send: site(answers) });
  for (const teams of [() => json({ Teams: null }), () => json({ Teams: { Results: null, Total: 0 } }), () => json({}), () => new Response('<html>', { status: 500 })]) {
    const plan = planFromExposure(await load({ teams }));
    assert.deepEqual([plan.games.length, plan.teams.map(team => team.name)], [2, ['Hawks', 'Bulls']]);
  }
  assert.equal((await load({ events: url => url.searchParams.has('id') ? json({ Event: null }) : undefined })).event.name, 'Hoops Fest');
  assert.equal(planFromExposure(await load({ games: () => json({ Games: { Results: null } }) })).games.length, 0);
  const unpublished = planFromExposure(await load({ games: () => json({ Games: { Results: [] } }), events: () => json({ Event: { Id: 30, Name: 'Hoops Fest', Settings: { ShowSchedule: false } } }) }));
  assert.deepEqual([unpublished.published, unpublished.games.length], [false, 0]);
  await assert.rejects(load({ games: () => json({ Games: { Results: 'secret name' } }) }), error => /games.*Results: string/.test(error.message) && !/secret/.test(error.message));
  const hide = async credited => { const result = await load({}); for (const game of result.games) { game.home.name = '(Apply Credit)'; if (!credited) game.away.name = ''; } result.teams = result.teams.filter(team => credited && team.name === 'Bulls'); return planFromExposure(result); };
  const none = await hide(false);
  assert.deepEqual([none.teams.length, none.hidden, none.games[0].homeText], [0, 4, 'TBD']);
  assert.match(planProblem(none), /hid the team names/);
  const some = await hide(true);
  assert.deepEqual([some.teams.map(team => team.name), planProblem(some)], [['Bulls'], '']);
});
test('pool standings follow Exposure’s own order until the scores change', async () => {
  const { outsideOrder, poolOrder, tieOrder } = await import('../src/standings.js');
  // Hawks and Bulls both finish 2-1. Hawks won their game, and Bulls have the better point differential.
  const names = ['Hawks', 'Bulls', 'Comets', 'Waves'], scores = [[0, 1, 45, 43], [2, 0, 47, 42], [0, 3, 41, 38], [1, 2, 52, 40], [1, 3, 56, 37], [3, 2, 44, 41]];
  const side = (i, score) => ({ id: i + 1, name: names[i], pool: 'A', score });
  const sent = standings => planFromExposure({ event: { id: 9, name: 'Cup', start: '1/9/2027' }, standings,
    teams: names.map((name, i) => ({ id: i + 1, name, divisionId: 1, division: '14U', pool: 'A' })),
    games: scores.map(([h, a, hs, as], i) => ({ id: 50 + i, date: '1/9/2027', time: `${8 + i}:00 AM`, divisionId: 1, division: '14U', venue: 'Gym', court: '1', home: side(h, hs), away: side(a, as) })) });
  const place = (i, text, ids = [i + 1]) => ({ ids, name: names[i], place: text });
  const theirs = [place(1, '2nd'), place(0, '1st'), place(3, '3rd', [900, 4]), place(2, '4th', [901])];
  const made = (plan, details = {}) => {
    const { id, changes } = build(plan, {}, '', { name: 'Cup', city: '', ...details });
    const teams = Object.values(changes.teams), games = Object.values(changes.games);
    const rows = teams.map(t => { const mine = games.filter(g => g.status === 'final' && [g.home, g.away].includes(t.id)).map(g => g.home === t.id ? [g.hs, g.as, g.away] : [g.as, g.hs, g.home]);
      const w = mine.filter(([f, a]) => f > a).length, pf = mine.reduce((n, [f]) => n + f, 0), pa = mine.reduce((n, [, a]) => n + a, 0);
      return { t, w, l: mine.length - w, gp: mine.length, pct: w / mine.length, pf, pa, diff: pf - pa, vs: Object.fromEntries(mine.map(([f, a, other]) => [other, { w: +(f > a), l: +(f < a), gp: 1 }])) }; });
    return { tour: changes.tours[id], games, order: list => poolOrder(changes.tours[id], rows, list || games).map(row => row.t.name) };
  };
  const keyed = made(sent(theirs));
  assert.equal(needsTies(sent(theirs)), false);
  assert.equal(outsideOrder(keyed.tour, keyed.games), 'theirs');
  assert.deepEqual(keyed.order(), ['Hawks', 'Bulls', 'Waves', 'Comets']);
  // A coin flip or a director's own choice still wins.
  assert.deepEqual(made(sent([place(0, '2nd'), place(1, '1st'), place(2, '3rd'), place(3, '4th')])).order(), ['Bulls', 'Hawks', 'Comets', 'Waves']);
  const later = keyed.games.map((game, i) => i ? game : { ...game, hs: 99 });
  assert.equal(outsideOrder(keyed.tour, later), 'old');
  // A missing or half-sent order is ignored, and the rule is asked for.
  for (const some of [[], theirs.slice(1), undefined]) { const plan = sent(some); assert.equal(plan.places, null); assert.equal(needsTies(plan), true); }
  assert.deepEqual(made(sent([]), { tiebreakers: 'diff' }).order(), ['Bulls', 'Hawks', 'Comets', 'Waves']);
  assert.deepEqual(made(sent([]), { tiebreakers: 'h2h' }).order(), ['Hawks', 'Bulls', 'Waves', 'Comets']);
  assert.equal(tieOrder({ source: { type: 'file' } })[0], 'h2h');
  assert.equal(tieOrder({})[0], 'diff');

  // The server passes on places only, and no standings never stops an import.
  const base = exposureSite({ games: 2 }), load = reply => exposure({ ...keys, action: 'event', event: 30 }, { send: async (address, options) => new URL(address).pathname.endsWith('/standings') ? reply(new URL(address)) : base(address, options) });
  const groups = { Groups: [{ Name: '2027', List: [{ Name: 'A', Participants: [{ Name: 'Hawks', Id: 7, ParticipantId: 1, Place: '1st', Columns: ['1', '0'] }, { Name: 'Bulls', Id: 8, ParticipantId: 2, Place: '2nd' }] }] }] };
  assert.deepEqual((await load(() => Response.json(groups))).standings, [{ ids: [1, 7], name: 'Hawks', place: '1st' }, { ids: [2, 8], name: 'Bulls', place: '2nd' }]);
  assert.equal((await load(url => Response.json(url.searchParams.has('divisionid') ? groups : { Groups: [] }))).standings.length, 2);
  for (const reply of [() => new Response('no', { status: 500 }), () => Response.json({ Errors: [{ Code: 6, Message: 'Permission denied' }] }, { status: 403 }), () => Response.json({})]) assert.deepEqual((await load(reply)).standings, []);
});
test('keys are signed the way Exposure’s guide shows', async () => {
  const { createHmac: sign } = await import('../server/hmac.mjs');
  assert.equal(await sign('m9E9pk999m9LyZ99JFNgCVb3gz8Ixojy', '999A99HE0TR297&GET&2012-09-27T20:33:55.3564453Z&/API/V1/EVENTS'), '4IyM4Cn6ZYDalubdz7SxJb0E4355KZBzQpJWieBlLns=');
});
test('Exposure Events: wrong keys and outages say what to do', async () => {
  const send = exposureSite();
  await assert.rejects(exposure({ ...keys, secret: 'wrongkey', action: 'events' }, { send }), { status: 400, message: /didn’t accept/ });
  await assert.rejects(exposure({ key: '', secret: '', action: 'events' }, { send }), { status: 400 });
  const says = (status, body) => assert.rejects.bind(null, exposure({ ...keys, action: 'events' }, { send: async () => new Response(body, { status }) }));
  const fault = (Code, Message) => JSON.stringify({ Errors: [{ Code, Message }] });
  await says(403, fault(6, 'Permission denied.'))(/turn on API access.*“Permission denied\.”/);
  await says(200, fault(2, 'Authentication Header is invalid.'))(/didn’t accept.*“Authentication Header is invalid\.”/);
  await says(403, '<html><title>Just a moment</title>')({ status: 502, message: /blocked our connection.*403.*Just a moment/ });
  await assert.rejects(exposure({ ...keys, action: 'event', event: '30/../x' }, { send }), /Choose/);
  await assert.rejects(exposure({ ...keys, action: 'events' }, { send: async () => { throw Error('down'); } }), { status: 502 });
  await assert.rejects(exposure({ ...keys, action: 'events' }, { send: async () => new Response('<html>') }), { status: 502 });
});
test('the live site only connects for its own pages', async () => {
  const call = (origin, body) => worker.fetch(new Request('https://site.test/connect/exposure', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body }), {});
  assert.equal((await call('https://elsewhere.test', '{}')).status, 403);
  const refused = await call('https://site.test', '{"key":"","secret":""}');
  assert.deepEqual([refused.status, (await refused.json()).error], [400, 'Paste both keys from your Exposure Events dashboard.']);
  assert.equal((await call('https://site.test', 'x'.repeat(3000))).status, 400);
});
test('the AWS site only connects for its own pages, and never past the size limit', async t => {
  const { makeServer } = await import('../server/connect.mjs'), seen = [];
  const server = makeServer(async input => { seen.push(input); return { events: [] }; });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (origin, body, path = '/connect/exposure') => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body });
  assert.equal((await call('https://elsewhere.test', '{}')).status, 403);
  assert.equal((await call(base, '{}', '/connect/other')).status, 404);
  assert.equal((await call(base, `"${'x'.repeat(3000)}"`)).status, 400);
  assert.equal((await call(base, 'not json')).status, 400);
  assert.equal(seen.length, 0);
  const good = await call(base, '{"action":"events"}');
  assert.deepEqual([good.status, await good.json(), seen], [200, { events: [] }, [{ action: 'events' }]]);
  assert.equal((await fetch(base + '/connect/exposure', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://quantatracker.com', 'x-forwarded-host': 'quantatracker.com' }, body: '{}' })).status, 200);
});
test('the hosted server connects only for a signed-in organizer', async t => {
  const { openDatabase } = await import('../server/accounts.mjs'), { makeServer } = await import('../server/main.mjs');
  const db = openDatabase(':memory:'), env = { PUBLIC_ORIGIN: 'http://127.0.0.1' }, server = makeServer(db, env);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.close(); server.closeAllConnections(); db.close(); });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/connect/exposure`, { method: 'POST', headers: { 'content-type': 'application/json', origin: env.PUBLIC_ORIGIN }, body: JSON.stringify({ ...keys, action: 'events' }) });
  assert.ok([401, 403].includes(response.status), String(response.status));
});
test('columns are worked out from what is in them when the headings don’t say', () => {
  const infer = text => inferColumns(findTable(parseDelimited(text)), today), named = table => Object.fromEntries(Object.entries(table.columns).map(([id, i]) => [id, table.headings[i]]));
  assert.deepEqual(named(infer('Played on,Tip-time,Lvl,Squad X,Squad Y,Where at\n1/9/2027,9:00 AM,14U,Hawks,Bears,Main\n1/9/2027,10:00 AM,14U,Bears,Owls,Main\n1/9/2027,11:00 AM,14U,Owls,Hawks,East\n')),
    { date: 'Played on', time: 'Tip-time', division: 'Lvl', home: 'Squad X', away: 'Squad Y' });
  assert.equal(named(infer('Day,Contest\n1/9/2027,Hawks vs Bears\n1/9/2027,Owls vs. Rush\n')).matchup, 'Contest');
  // No headings at all: the first row is a game, not a heading.
  const bare = infer('1/9/2027,9:00 AM,Hawks,Bears\n1/9/2027,10:00 AM,Bears,Owls\n1/9/2027,11:00 AM,Owls,Hawks\n'), plan = scheduleFromTable(bare, bare.columns, today);
  assert.equal(plan.games.length, 3);
  assert.deepEqual(plan.issues, []);
  // Two columns that share nothing aren't guessed to be teams.
  assert.deepEqual(missingColumns(infer('Date,Coach,Snack\n1/9/2027,Ann,Chips\n1/9/2027,Ben,Fruit\n').columns), ['Home team', 'Away team']);
});

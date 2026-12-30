import test from 'node:test';
import assert from 'node:assert/strict';
import { readTable } from '../src/imports.js';
import { isCalendar, missingSeasonColumns, planSeason, sameGame, sameTeam, seasonFields, seasonFromCalendar, seasonFromTable } from '../src/season.js';

const read = async (text, options = {}) => {
  const table = await readTable(new Blob([text]), seasonFields);
  return { columns: table.columns, ...seasonFromTable(table, table.columns, { name: 'Cedar Wolves', today: '2026-12-30', ...options }) };
};

test('a team’s own list', async () => {
  const { games, issues } = await read(`My season\n\nDate,Time,Opponent,Location,Court,League,Our score,Opponent score
Jan 10,6:30 PM,vs. Harbor Hawks,Cedar Gym,2,Metro,,
1/17/27,,@ Maple Bears,,,Metro,,
12/5/2026,9:00 AM,Eastview Owls,Eastview,,,41,36
,,,,,,,
Feb 1,5 PM,BYE,,,,,
sometime,5 PM,Falcons,,,,,`);
  assert.deepEqual(games.map(game => [game.when, game.opponent, game.side, game.place, game.us, game.them]), [
    ['2027-01-10T18:30', 'Harbor Hawks', 'home', 'Cedar Gym, Court 2', null, null],
    ['2027-01-17', 'Maple Bears', 'away', '', null, null],
    ['2026-12-05T09:00', 'Eastview Owls', '', 'Eastview', 41, 36],
  ]);
  assert.match(issues[0], /^1 row left out/);
});
test('a league’s whole schedule keeps only this team’s games', async () => {
  const sheet = 'Date,Time,Home,Away\n1/9/2027,9:00 AM,Cedar Wolves 14U,Hawks\n1/9/2027,10:00 AM,Bears,Owls\n1/16/2027,9:00 AM,Owls,Cedar Wolves 14U';
  const mine = await read(sheet);
  assert.equal(mine.us, 'Cedar Wolves 14U');
  assert.deepEqual(mine.games.map(game => [game.opponent, game.side]), [['Hawks', 'home'], ['Owls', 'away']]);
  const unknown = await read(sheet, { name: 'Lightning' });
  assert.equal(unknown.us, '');
  assert.equal(unknown.games.length, 0);
  assert.equal((await read(sheet, { name: 'Lightning', us: 'Bears' })).games.length, 1);
});
test('columns it can’t find are named', async () => {
  assert.deepEqual(missingSeasonColumns((await read('Date,Foo\n1/9/2027,Hawks')).columns), ['opponent']);
  assert.deepEqual(missingSeasonColumns({ date: 0, home: 1, away: 2 }), []);
});
test('a calendar file keeps games and leaves practices out', () => {
  const event = (summary, extra = '') => `BEGIN:VEVENT\r\nUID:${summary}\r\nDTSTART;TZID=America/Chicago:20270110T183000\r\nSUMMARY:${summary}\r\n${extra}END:VEVENT\r\n`;
  const text = `BEGIN:VCALENDAR\r\n${event('Cedar Wolves vs. Hawks', 'LOCATION:Cedar Gym\\, 12 Oak\r\n  St\r\n')}${event('Owls @ Cedar Wolves')}${event('Game at Bears')}${event('Practice at Lincoln Gym')}${event('Team dinner')}${event('vs Rockets', 'STATUS:CANCELLED\r\n')}BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270201\r\nSUMMARY:@ Comets\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20270201T180000Z\r\nSUMMARY:vs Bulls\r\nEND:VEVENT\r\nEND:VCALENDAR`;
  assert.ok(isCalendar(text));
  const { games, issues } = seasonFromCalendar(text, { name: 'Cedar Wolves' });
  assert.deepEqual(games.slice(0, 4).map(game => [game.opponent, game.side, game.when]), [['Hawks', 'home', '2027-01-10T18:30'], ['Owls', 'home', '2027-01-10T18:30'], ['Bears', 'away', '2027-01-10T18:30'], ['Comets', 'away', '2027-02-01']]);
  assert.equal(games[0].place, 'Cedar Gym, 12 Oak St');
  const local = new Date(Date.UTC(2027, 1, 1, 18));
  assert.equal(new Date(games[4].when).getTime(), local.getTime());
  assert.match(issues[0], /^2 calendar entries aren’t games/);
});
test('teams match by whole words', () => {
  assert.ok(sameTeam('Cedar Wolves', 'Cedar Wolves 14U') && sameTeam('St. Paul Heat', 'st paul heat'));
  assert.ok(!sameTeam('Hawks', 'Nighthawks') && !sameTeam('', 'Hawks') && !sameTeam('A', 'Team A'));
});
test('the same schedule twice adds nothing, and a moved game moves', () => {
  const game = (when, opponent, more) => ({ when, opponent, side: '', place: '', event: '', us: null, them: null, ref: '', ...more });
  const saved = [game('2027-01-10T18:30', 'Hawks', { id: 'a', ref: '7', us: 40, them: 30 }), game('2027-01-17T09:00', 'Bears', { id: 'b', place: 'Our gym' })];
  assert.deepEqual(planSeason(saved.map(({ id, us, them, ...rest }) => ({ ...rest, us: null, them: null })), saved), { add: [], change: [], same: saved, covered: [] });
  const { add, change, covered } = planSeason([game('2027-01-11T18:30', 'Hawks', { ref: '7' }), game('2027-01-17', 'Bears'), game('2027-02-01T10:00', 'Owls'), game('2027-02-02T10:00', 'Rush')], saved, [{ when: '2027-02-02T10:20', opponent: 'Riverbend Rush' }]);
  assert.deepEqual(change, [{ ...saved[0], when: '2027-01-11T18:30' }]);
  assert.deepEqual(add.map(item => item.opponent), ['Owls']);
  assert.deepEqual(covered.map(item => item.opponent), ['Rush']);
  // A doubleheader is two games.
  assert.equal(planSeason([game('2027-01-17T09:00', 'Bears'), game('2027-01-17T13:00', 'Bears')], saved).add.length, 1);
  assert.ok(!sameGame(game('2027-01-17T09:00', 'Bears'), game('2027-01-17T13:00', 'Bears')));
});

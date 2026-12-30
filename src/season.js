// A team's own schedule: games its coach typed in, or brought in from a spreadsheet or a calendar file. They can be
// anywhere, with or without QuantaTracker on the court. Nothing here draws or saves anything.
//
//   { squad, coach, when, opponent, side, place, event, us, them, ref }
//
// `when` is a day, or a day and a time when the time is known. `side` is home, away or empty. `ref` is the number the
// other system gave the game, so bringing the schedule in again moves it.
import { readDate, readTime } from './imports.js';

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const plain = value => clean(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const pad = number => String(number).padStart(2, '0');
// "Wolves 14U" and "Cedar Wolves 14U" are the same team.
export const sameTeam = (a, b) => {
  const [one, two] = [plain(a), plain(b)].sort((x, y) => x.length - y.length);
  return Boolean(one) && (one === two || one.length > 3 && ` ${two} `.includes(` ${one} `));
};

export const seasonFields = [
  { id: 'date', label: 'Date', names: ['date', 'game date', 'day', 'start date', 'date/time', 'date time', 'start', 'when'] },
  { id: 'time', label: 'Time', names: ['time', 'game time', 'start time', 'tip', 'tip off', 'tipoff'] },
  { id: 'opponent', label: 'Opponent', names: ['opponent', 'opponent name', 'opposing team', 'opp', 'versus', 'vs', 'vs.', 'against', 'matchup', 'match up', 'teams', 'game', 'event', 'title', 'subject', 'name'] },
  { id: 'home', label: 'Home team', names: ['home', 'home team', 'team 1', 'team a', 'home team name'] },
  { id: 'away', label: 'Away team', names: ['away', 'away team', 'visitor', 'visiting team', 'guest', 'team 2', 'team b', 'away team name'] },
  { id: 'side', label: 'Home or away', names: ['home/away', 'home or away', 'h/a', 'home / away', 'home away'] },
  { id: 'place', label: 'Gym', names: ['location', 'gym', 'venue', 'facility', 'site', 'place', 'where', 'address', 'location name'] },
  { id: 'court', label: 'Court', names: ['court', 'court name', 'court #', 'court number'] },
  { id: 'event', label: 'Tournament or league', names: ['tournament', 'league', 'competition', 'tournament name', 'event name', 'game type', 'type'] },
  { id: 'id', label: 'Game number', names: ['game id', 'game #', 'game number', 'id', '#'] },
  { id: 'us', label: 'Our score', names: ['our score', 'team score', 'points for', 'pf', 'us'] },
  { id: 'them', label: 'Their score', names: ['opponent score', 'their score', 'opp score', 'points against', 'pa', 'them'] },
];
export const missingSeasonColumns = columns => [
  ...'date' in columns ? [] : ['date'],
  ...'opponent' in columns || 'home' in columns && 'away' in columns ? [] : ['opponent'],
];

// "vs Hawks", "@ Hawks", "Wolves at Hawks": who the other team is, and whose gym it is.
function readMatch(text, us) {
  const [, left, word, right] = clean(text).match(/^(.*?)\s*(@|\b(?:vs?\.|vs?|versus|at)(?=\s))\s*(.+)$/i) || [];
  if (!right) return null;
  const at = /^(@|at)$/i.test(word);
  if (us && sameTeam(right, us)) return left ? { opponent: left, side: at ? 'home' : 'away' } : null;
  if (!left || us && sameTeam(left, us) || /^((league|tournament|basketball|home|away|playoff|regular season)\s+)*game\s*:?$/i.test(left)) return { opponent: right, side: at ? 'away' : 'home' };
  return null;
}
const readSide = text => /^(h|home|vs?\.?)$/i.test(text) ? 'home' : /^(a|away|road|visitor|@|at)$/i.test(text) ? 'away' : '';
const list = rows => `row${rows.length === 1 ? '' : 's'} ${rows.slice(0, 5).join(', ')}${rows.length > 5 ? ` and ${rows.length - 5} more` : ''}`;
const game = values => ({
  when: values.when, opponent: clean(values.opponent).slice(0, 80), side: values.side || '', place: clean(values.place).slice(0, 120), event: clean(values.event).slice(0, 80),
  us: values.us ?? null, them: values.them ?? null, ref: clean(values.ref).slice(0, 200),
});

// Reads a team's games out of a spreadsheet. It can be the team's own list, or a whole league's with every team in it:
// `teams` then holds the names found, and `us` the one that was used.
export function seasonFromTable(table, columns, { name, today, us = '' }) {
  const at = (row, id) => id in columns ? clean(row[columns[id]]) : '';
  const whole = 'home' in columns && 'away' in columns;
  const teams = whole ? [...new Set(table.rows.flatMap(row => [at(row, 'home'), at(row, 'away')]).filter(Boolean))].sort((a, b) => a.localeCompare(b)) : [];
  if (whole && !teams.includes(us)) us = teams.find(team => plain(team) === plain(name)) || teams.find(team => sameTeam(team, name)) || '';
  const games = [], unread = [];
  let lastDate = '';
  table.rows.forEach((row, i) => {
    if (!row.some(cell => clean(cell))) return;
    const dateCell = at(row, 'date'), date = readDate(dateCell, today) || (dateCell ? '' : lastDate);
    if (date) lastDate = date;
    let opponent = at(row, 'opponent'), side = readSide(at(row, 'side'));
    if (whole) {
      const home = at(row, 'home'), away = at(row, 'away');
      if (!us || home !== us && away !== us) return;
      [opponent, side] = home === us ? [away, 'home'] : [home, 'away'];
    } else {
      const match = readMatch(opponent, name);
      if (match) { opponent = match.opponent; side = side || match.side; }
    }
    // A day on a line of its own, before that day's games.
    if (!opponent && !dateCell) { lastDate = readDate(row.find(cell => clean(cell)), today) || lastDate; return; }
    if (/^bye\b/i.test(opponent)) return;
    if (!date || !opponent) { unread.push(table.offset + i); return; }
    const time = readTime(at(row, 'time')) || (/[:.]/.test(dateCell) ? readTime(dateCell.replace(/^\S+\s+(?=\d{1,2}:)/, '')) : '');
    const court = at(row, 'court'), score = id => /^\d{1,3}$/.test(at(row, id)) ? +at(row, id) : null, [ours, theirs] = [score('us'), score('them')], scored = ours != null && theirs != null;
    games.push(game({ when: time ? `${date}T${time}` : date, opponent, side, place: [at(row, 'place'), /^#?\d+$/.test(court) ? `Court ${court.replace('#', '')}` : court].filter(Boolean).join(', '),
      event: at(row, 'event'), us: scored ? ours : null, them: scored ? theirs : null, ref: at(row, 'id') }));
  });
  return { games, teams, us, issues: unread.length ? [`${unread.length} row${unread.length === 1 ? '' : 's'} left out, because a date or opponent is missing: ${list(unread)}.`] : [] };
}

// A calendar file (.ics), which most team and league apps can save. Practices and meetings stay out.
export const isCalendar = text => /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text);
export function seasonFromCalendar(text, { name }) {
  const games = [];
  let others = 0;
  for (const [, body] of text.replace(/\r?\n[ \t]/g, '').matchAll(/BEGIN:VEVENT\r?\n([\s\S]*?)END:VEVENT/gi)) {
    const field = id => {
      const [, options = '', value = ''] = body.match(new RegExp(`^${id}((?:;[^:\\r\\n]*)?):(.*)$`, 'im')) || [];
      return { options, value: value.trim().replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1') };
    };
    if (/^cancelled$/i.test(field('STATUS').value)) continue;
    const match = readMatch(field('SUMMARY').value, name), start = field('DTSTART').value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z?))?/);
    if (!match || !start) { others++; continue; }
    const [, y, m, d, hour, minute, utc] = start;
    let when = `${y}-${m}-${d}${hour ? `T${hour}:${minute}` : ''}`;
    // A time in UTC is shown in this device's time zone, like the calendar app does.
    if (utc) { const local = new Date(Date.UTC(+y, m - 1, +d, +hour, +minute)); when = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}`; }
    games.push(game({ ...match, when, place: field('LOCATION').value, ref: field('UID').value }));
  }
  return { games, teams: [], us: '', issues: others ? [`${others} calendar ${others === 1 ? 'entry isn’t a game' : 'entries aren’t games'}, so ${others === 1 ? 'it was' : 'they were'} left out.`] : [] };
}

const minutes = when => when.length > 10 ? +when.slice(11, 13) * 60 + +when.slice(14, 16) : null;
// The same game in two places: same day, same opponent, and close in time when both times are known.
export const sameGame = (a, b) => {
  if (a.when.slice(0, 10) !== b.when.slice(0, 10) || !sameTeam(a.opponent, b.opponent)) return false;
  const one = minutes(a.when), two = minutes(b.when);
  return one == null || two == null || Math.abs(one - two) <= 90;
};

// What a schedule adds and changes. Bringing in the same one again never makes a second copy, and a score or a detail
// the coach added stays when the new list doesn't have one.
export function planSeason(found, saved, tournaments = []) {
  const left = new Set(saved), add = [], change = [], same = [], covered = [];
  const pairs = new Map(), take = (item, test) => { for (const old of left) if (test(old)) { pairs.set(item, old); left.delete(old); return; } };
  for (const item of found) if (item.ref) take(item, old => old.ref === item.ref);
  for (const item of found) if (!pairs.has(item)) take(item, old => old.when === item.when && sameTeam(old.opponent, item.opponent));
  for (const item of found) if (!pairs.has(item)) take(item, old => sameGame(old, item));
  for (const item of found) {
    const old = pairs.get(item);
    if (!old) { (tournaments.some(other => sameGame(other, item)) ? covered : add).push(item); continue; }
    const next = { ...old, ...Object.fromEntries(Object.entries(item).filter(([, value]) => value !== '' && value != null)) };
    if (item.when.length < 11 && old.when.startsWith(item.when)) next.when = old.when;
    (Object.keys(next).some(key => next[key] !== old[key]) ? change : same).push(next);
  }
  return { add, change, same, covered };
}

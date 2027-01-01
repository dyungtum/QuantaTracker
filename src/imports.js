// Bringing a tournament in from another system.
//
// Every source ends in the same plan, and everything after that is shared. To add a source: write a function that
// returns a plan, then add a row to `sources` in src/import-page.js.
//
//   { name, city, divisions: [{key, name}],
//     teams: [{key, name, division, pool, roster}],          roster is null when the source has none
//     games: [{key, division, home, away, homeText, awayText, when, venue, court, bracket, label, hs, as}],
//     issues: [text] }
//
// `home` and `away` are team keys, or null with a text such as "Winner of Game 5" while the team isn't known.
// The other system stays in charge of the schedule. Bringing it in again moves games and never touches recorded plays.
import { readWorkbook } from './workbook.js';
import { settle } from './outside-scores.js';
import { resultsKey } from './standings.js';

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const fold = value => clean(value).toLowerCase();
const pad = number => String(number).padStart(2, '0');
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/* ---------- Reading a spreadsheet ---------- */
export function parseDelimited(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/).find(line => line.trim()) || '';
  const mark = ['\t', ';', ','].reduce((best, next) => first.split(next).length > first.split(best).length ? next : best, ',');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === mark) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  // Blank lines stay, so the row numbers in messages match the file.
  return rows;
}

// A file can hold several sheets. The one with the most columns we recognize is the schedule.
export async function readTable(file, fields = scheduleFields) {
  if (file.size > 8_000_000) throw new Error('This file is too big. Save just the schedule and try again.');
  const bytes = await file.arrayBuffer(), start = new Uint8Array(bytes.slice(0, 4));
  if (start[0] === 0x50 && start[1] === 0x4b) {
    const sheets = await readWorkbook(bytes);
    return sheets.map(rows => findTable(rows, fields)).sort((a, b) => b.found - a.found || b.rows.length - a.rows.length)[0];
  }
  if (start[0] === 0xd0 && start[1] === 0xcf) throw new Error('This is an older Excel file. Open it, save it as .xlsx or CSV, and try again.');
  if (start[0] === 0x25 && start[1] === 0x50) throw new Error('This is a PDF. Look for an Excel or CSV export instead.');
  return findTable(parseDelimited(new TextDecoder().decode(bytes)), fields);
}

export const scheduleFields = [
  { id: 'date', label: 'Date', names: ['date', 'game date', 'day', 'start date', 'date/time', 'date time', 'datetime', 'start'] },
  { id: 'time', label: 'Time', names: ['time', 'game time', 'start time', 'tip', 'tip off', 'tipoff', 'tip time'] },
  { id: 'home', label: 'Home team', names: ['home', 'home team', 'team 1', 'team1', 'team a', 'home team name', 'home name', 'first team'] },
  { id: 'away', label: 'Away team', names: ['away', 'away team', 'visitor', 'visitors', 'visiting team', 'visitor team', 'guest', 'team 2', 'team2', 'team b', 'away team name', 'away name', 'opponent', 'second team'] },
  { id: 'matchup', label: 'Both teams in one column', names: ['matchup', 'match up', 'teams', 'match', 'game teams'] },
  { id: 'division', label: 'Division', names: ['division', 'div', 'age', 'age group', 'grade', 'bracket division', 'division name', 'level', 'category'] },
  { id: 'pool', label: 'Pool', names: ['pool', 'group', 'pool name'] },
  { id: 'venue', label: 'Gym', names: ['venue', 'gym', 'facility', 'location', 'site', 'complex', 'venue name'] },
  { id: 'court', label: 'Court', names: ['court', 'court name', 'field', 'court #', 'court number', 'venue court'] },
  { id: 'id', label: 'Game number', names: ['game', 'game #', 'game number', 'game id', 'game no', 'game no.', '#', 'no', 'no.', 'id', 'match #', 'match number'] },
  { id: 'type', label: 'Pool or bracket', names: ['type', 'game type', 'stage', 'round', 'phase', 'bracket', 'bracket name', 'notes', 'description', 'game name'] },
  { id: 'hs', label: 'Home score', names: ['home score', 'home team score', 'score 1', 'team 1 score', 'home pts', 'home points'] },
  { id: 'as', label: 'Away score', names: ['away score', 'away team score', 'visitor score', 'score 2', 'team 2 score', 'away pts', 'away points'] },
];
export const rosterFields = [
  { id: 'team', label: 'Team', names: ['team', 'team name', 'club', 'squad'] },
  { id: 'division', label: 'Division', names: ['division', 'div', 'age group', 'grade level', 'division name', 'team division'] },
  { id: 'number', label: 'Jersey number', names: ['number', '#', 'jersey', 'jersey #', 'jersey number', 'no', 'no.', 'num', 'uniform', 'uniform number', 'player number'] },
  { id: 'name', label: 'Player name', names: ['name', 'player', 'player name', 'full name', 'athlete'] },
  { id: 'first', label: 'First name', names: ['first', 'first name', 'player first name', 'firstname', 'athlete first name'] },
  { id: 'last', label: 'Last name', names: ['last', 'last name', 'player last name', 'lastname', 'athlete last name'] },
];
// Some systems write headings as one word: "HomeScore" is "home score".
const heading = value => fold(clean(value).replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/[_\-:*]+/g, ' ').replace(/\s+/g, ' ').trim();

export function matchColumns(header, fields = scheduleFields) {
  const cells = header.map(heading), used = new Set(), columns = {};
  // The closest name wins, so "Game #" is a number and "Game Date" is a date whatever order they come in.
  for (let rank = 0; rank < Math.max(...fields.map(field => field.names.length)); rank++) {
    for (const field of fields) {
      if (field.id in columns || !field.names[rank]) continue;
      const at = cells.findIndex((cell, i) => !used.has(i) && cell === field.names[rank]);
      if (at >= 0) { columns[field.id] = at; used.add(at); }
    }
  }
  return columns;
}
// Exports often start with a title and a blank line, so the headings can be a few rows down.
export function findTable(rows, fields = scheduleFields) {
  let best = { found: 0, header: 0, columns: {} };
  rows.slice(0, 20).forEach((row, header) => {
    const columns = matchColumns(row, fields), found = Object.keys(columns).length;
    if (found > best.found) best = { found, header, columns };
  });
  return { ...best, headings: (rows[best.header] || []).map((cell, i) => clean(cell) || `Column ${i + 1}`), rows: rows.slice(best.header + 1), blank: !rows.slice(best.header + 1).some(row => row.some(cell => clean(cell))), offset: best.header + 2 };
}
export const missingColumns = columns => {
  const missing = [];
  if (!('date' in columns)) missing.push('Date');
  if (!('matchup' in columns)) {
    if (!('home' in columns)) missing.push('Home team');
    if (!('away' in columns)) missing.push('Away team');
  }
  return missing;
};

/* ---------- Exposure Events' own export ---------- */
// Scores → Export has three choices. Default is a list with one game per row. Full and Condensed are grids, with the
// times down the side and the courts across the top.
export const isExposureTable = table => ['GameId', 'StreamingType', 'AwayScore'].every(name => table.headings.includes(name));
export const isGrid = table => !('date' in table.columns) && table.rows.some(([time, ...cells]) => /^\d{1,2}:\d\d\s*[ap]m$/i.test(clean(time)) && cells.some(cell => /\bvs\.?\s/i.test(clean(cell))));
// What Exposure writes in place of a team's name until its credit is applied.
const hiddenName = /^\(?apply credit\)?$/i;
// It names the file after the tournament: "spring-classic-game.csv". A second download adds a number.
export const nameFromExport = file => {
  const [, slug] = clean(file).match(/^(.+?)-games?(?:[\s_-]*\(?\d+\)?)?\.csv$/i) || [];
  return slug ? slug.split('-').filter(Boolean).map(word => /^\d/.test(word) ? word : word[0].toUpperCase() + word.slice(1)).join(' ') : '';
};

// When the headings don't say what a column holds, its cells usually do: dates look like dates, and the two team columns
// share the same names. A file with no headings at all starts with its first game.
export function inferColumns(table, today) {
  const isDate = cell => (/[/-]|[a-z]{3}/i.test(cell) || /^[45]\d{4}(\.\d+)?$/.test(cell)) && Boolean(readDate(cell, today));
  if (!table.found && table.headings.some(isDate)) {
    table = { ...table, headings: table.headings.map((_, i) => `Column ${i + 1}`), rows: [table.headings.map(cell => /^Column \d+$/.test(cell) ? '' : cell), ...table.rows], blank: false, offset: table.offset - 1 };
  }
  if (!missingColumns(table.columns).length) return table;
  const columns = { ...table.columns }, sample = table.rows.slice(0, 300), width = Math.max(0, ...sample.map(row => row.length));
  const cells = i => sample.map(row => clean(row[i])).filter(Boolean), free = () => Array.from({ length: width }, (_, i) => i).filter(i => !Object.values(columns).includes(i));
  const guess = (id, test, share = .8) => {
    if (id in columns) return;
    const at = free().find(i => { const list = cells(i); return list.length && list.filter(test).length / list.length >= share; });
    if (at !== undefined) columns[id] = at;
  };
  guess('date', isDate);
  guess('time', cell => /:\d\d|\d\s*[ap]\.?m/i.test(cell) && Boolean(readTime(cell)));
  guess('division', cell => /\b\d{1,2}\s?u\b|grade|varsity|\b(boys|girls|men|women|jv)\b/i.test(cell));
  guess('court', cell => /^(court|ct)\b/i.test(cell));
  if (!('home' in columns) && !('away' in columns)) guess('matchup', cell => /\s(vs?\.?|@|at)\s/i.test(cell), .6);
  if (!('matchup' in columns) && missingColumns(columns).some(name => /team/.test(name))) {
    // Home and away are the two columns with names in common and never the same name twice in a row of the sheet.
    const names = i => new Set(cells(i).filter(cell => /[a-z]{2}/i.test(cell)).map(fold));
    const known = ['home', 'away'].find(id => id in columns), firsts = known ? [columns[known]] : free();
    let best = { score: .25 };
    for (const a of firsts) for (const b of free()) {
      if (a === b || !known && b < a) continue;
      const x = names(a), y = names(b), small = Math.min(x.size, y.size);
      if (small < 2 || sample.some(row => clean(row[a]) && fold(row[a]) === fold(row[b]))) continue;
      const score = [...x].filter(name => y.has(name)).length / small;
      if (score > best.score) best = { score, a, b };
    }
    if (best.b !== undefined) {
      if (known) columns[known === 'home' ? 'away' : 'home'] = best.b;
      else Object.assign(columns, { home: best.a, away: best.b });
    }
  }
  return { ...table, columns };
}

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const real = (y, m, d) => { const at = new Date(Date.UTC(y, m - 1, d)); return at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : ''; };
// Excel stores a date as days since 1899 and a time as part of a day.
export function readDate(value, today) {
  const text = clean(value);
  if (/^\d{5}(\.\d+)?$/.test(text)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+text) * 86400000).toISOString().slice(0, 10);
  let m = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return real(+m[1], +m[2], +m[3]);
  let month, day, year;
  if ((m = text.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/))) [month, day, year] = [+m[1], +m[2], m[3]];
  else if ((m = text.match(/\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?/i)) && months.includes(m[1].toLowerCase()))
    [month, day, year] = [months.indexOf(m[1].toLowerCase()) + 1, +m[2], m[3]];
  else return '';
  if (year) return real(+year < 100 ? 2000 + +year : +year, month, day);
  // Without a year, take the one that puts the date closest to today.
  const now = Date.parse(today);
  return [-1, 0, 1].map(add => real(+today.slice(0, 4) + add, month, day)).filter(Boolean)
    .sort((a, b) => Math.abs(Date.parse(a) - now) - Math.abs(Date.parse(b) - now))[0] || '';
}
export function readTime(value) {
  const text = clean(value);
  if (/^\d*\.\d+$/.test(text)) {
    const minutes = Math.round((+text % 1) * 1440) % 1440;
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  }
  if (/^noon$/i.test(text)) return '12:00';
  const m = text.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?/i) || text.match(/\b(\d{1,2})()\s*([ap])\.?m?\b/i);
  if (!m) return '';
  let hour = +m[1];
  const half = m[3]?.toLowerCase();
  if (half) hour = hour % 12 + (half === 'p' ? 12 : 0);
  return hour < 24 && +(m[2] || 0) < 60 ? `${pad(hour)}:${m[2] || '00'}` : '';
}

const spot = /^(tbd|tba|to be (determined|announced)|open|\?+|-+)$/i;
// A place in the bracket rather than a team: "Winner of Game 5", "W12", "1st Pool A", "Seed 3", "A1".
export const isPlaceholder = name => spot.test(name) || /^(winner|loser)s?\b/i.test(name) || /^[wl]\s?#?\d+$/i.test(name) ||
  /^\d+(st|nd|rd|th)(\s+(place|seed|in|overall|pool|of|[a-z])\b.*)?$/i.test(name) || /^#?\d+\s*seed\b/i.test(name) || /^(seed|#)\s*\d+$/i.test(name) ||
  /^[a-h]\s?-?\d$/i.test(name) || /^\d[a-h]$/i.test(name) || /^pool\s+\w+\s*[-#]?\s*\d+$/i.test(name) || /^wild\s?card\b/i.test(name);
const bracketWords = /bracket|playoff|champ|final|semi|quarter|gold|silver|bronze|consolation|elimination|placement|round of/i;
const poolWords = /pool|round robin|prelim|regular|crossover/i;
const isBye = name => /^bye\b/i.test(name);

function splitPlace(venue, court) {
  venue = clean(venue); court = clean(court);
  if (venue && !court) {
    // "Lincoln High School (1)"
    const inside = venue.match(/^(.+?)\s*\(((?:(?:court|ct\.?|floor)\s*)?#?\d+[a-z]?)\)$/i);
    const parts = inside ? [venue] : venue.split(/\s+[-–|·]\s+|,\s+|:\s+/);
    if (inside) [, venue, court] = inside;
    else if (parts.length > 1 && /\b(court|ct|floor|gym)\b|^\d+$/i.test(parts.at(-1))) { court = parts.pop(); venue = parts.join(' '); }
    else if (/^(court|ct)\b/i.test(venue)) { court = venue; venue = ''; }
    else {
      const tail = venue.match(/^(.+?)\s+((?:court|ct\.?)\s*#?\w+)$/i);
      if (tail) [, venue, court] = tail;
    }
  }
  if (/^#?\d+[a-z]?$/i.test(court)) court = `Court ${court.replace('#', '')}`;
  return { venue, court };
}

export function scheduleFromTable(table, columns, today) {
  const at = (row, id) => id in columns ? clean(row[columns[id]]) : '';
  const divisions = new Map(), teams = new Map(), games = [], unread = [], byes = [], exposure = isExposureTable(table);
  let hidden = 0;
  const team = (name, division, pool) => {
    if (!name || isPlaceholder(name)) return null;
    const key = `${division}|${fold(name)}`;
    if (!teams.has(key)) teams.set(key, { key, name, division, pool: '', roster: null });
    if (pool && !teams.get(key).pool) teams.get(key).pool = pool;
    return key;
  };
  // Exposure always ends the place with the court, whatever the court is called: "Lincoln High School (Main)".
  const place = (venue, court) => {
    const [, gym, inside] = exposure && !court && venue.match(/^(.+?)\s*\(([^()]+)\)$/) || [];
    return splitPlace(gym || venue, inside || court);
  };
  let lastDate = '';
  table.rows.forEach((row, i) => {
    const line = table.offset + i;
    let home = at(row, 'home'), away = at(row, 'away');
    if (!home && !away) [home = '', away = ''] = at(row, 'matchup').split(/\s+(?:vs?\.?|@|at)\s+/i).map(clean);
    const dateCell = at(row, 'date'), timeCell = at(row, 'time');
    // A heading repeated for each day, or a day on a line of its own.
    if (!home && !away) { lastDate = readDate(dateCell || clean(row.find(cell => clean(cell))), today) || lastDate; return; }
    if (matchesHeading(row, table)) return;
    if (hiddenName.test(home) || hiddenName.test(away)) {
      hidden++;
      [home, away] = [home, away].map(name => hiddenName.test(name) ? 'TBD' : name);
    }
    if (isBye(home) || isBye(away)) { byes.push(line); return; }
    const date = readDate(dateCell, today) || lastDate, time = readTime(timeCell) || (/[:.]/.test(dateCell) ? readTime(dateCell.replace(/^\S+\s+(?=\d{1,2}:)/, '')) : '');
    if (!date || !home || !away) { unread.push(line); return; }
    if (dateCell) lastDate = date;
    const divisionName = at(row, 'division') || 'All teams', division = fold(divisionName);
    if (!divisions.has(division)) divisions.set(division, { key: division, name: divisionName });
    const type = at(row, 'type'), poolName = at(row, 'pool') || type.match(/^pool\s+\S+$/i)?.[0] || '', pool = poolName.replace(/^pool\s+/i, '');
    const waiting = isPlaceholder(home) || isPlaceholder(away), poolPlay = poolWords.test(type) || /^pool\b/i.test(poolName);
    const bracket = !poolPlay && (waiting || bracketWords.test(type) || bracketWords.test(poolName));
    const homeKey = team(home, division, bracket ? '' : pool), awayKey = team(away, division, bracket ? '' : pool);
    const score = id => /^\d{1,3}$/.test(at(row, id)) ? +at(row, id) : null, hs = score('hs'), as = score('as'), id = at(row, 'id');
    games.push({
      // The same number Exposure uses when it is connected with keys, so a director can switch between the two.
      key: /\d/.test(id) ? `${exposure ? '' : '#'}${fold(id)}` : '', line, division, home: homeKey, away: awayKey,
      homeText: homeKey ? '' : home, awayText: awayKey ? '' : away, when: time ? `${date}T${time}` : '', date,
      ...place(at(row, 'venue'), at(row, 'court')), bracket, typed: Boolean(type || poolName), label: bracket ? type || (bracketWords.test(poolName) ? poolName : '') : '',
      hs: hs != null && as != null ? hs : null, as: hs != null && as != null ? as : null,
    });
  });
  // Numbers that repeat, such as Game 1 in every division, only identify a game together with its division.
  const seen = new Map();
  for (const game of games) if (game.key) seen.set(game.key, (seen.get(game.key) || 0) + 1);
  for (const game of games) if (seen.get(game.key) > 1) game.key = `${game.division}${game.key}`;
  const twice = new Map();
  for (const game of games) if (game.key) twice.set(game.key, (twice.get(game.key) || 0) + 1);
  for (const game of games) if (twice.get(game.key) > 1) game.key = '';
  const lines = list => `row${list.length === 1 ? '' : 's'} ${list.slice(0, 5).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;
  const issues = [];
  if (unread.length) issues.push(`${plural(unread.length, 'row')} left out, because a date or team is missing: ${lines(unread)}.`);
  if (hidden && teams.size) issues.push(`${plural(hidden, 'game')} ${hidden === 1 ? 'is' : 'are'} missing a team name. ${applyCredit}`);
  if (byes.length) issues.push(`${plural(byes.length, 'bye')} left out: ${lines(byes)}.`);
  return check({ name: '', city: '', divisions: [...divisions.values()], teams: [...teams.values()], games, issues, hidden });
}
const applyCredit = 'Exposure Events shows “(Apply Credit)” until a team’s credit is applied there. Apply it, export Default again and bring in the new file.';
const matchesHeading = (row, table) => ['home', 'away', 'matchup'].some(id => id in table.columns && fold(row[table.columns[id]]) === fold(table.headings[table.columns[id]]));

/* ---------- Exposure Events ---------- */
// The server sends only these fields. See server/exposure.mjs.
export function planFromExposure({ event, teams, games, published = null, standings = [] }) {
  const divisions = new Map(), known = new Map();
  const division = (id, name) => {
    const key = String(id ?? fold(name));
    if (!divisions.has(key)) divisions.set(key, { key, name: clean(name) || 'All teams' });
    return key;
  };
  // Until a team's credit is applied, Exposure sends a note, or nothing, in place of its name.
  const unnamed = name => !clean(name) || hiddenName.test(clean(name));
  let hidden = 0;
  for (const team of teams) {
    if (unnamed(team.name)) continue;
    known.set(String(team.id), {
      key: String(team.id), name: clean(team.name), division: division(team.divisionId, team.division), pool: clean(team.pool).replace(/^pool\s+/i, ''),
      roster: team.players?.length ? team.players.map(player => ({ key: String(player.id ?? ''), num: clean(player.number), name: clean(player.name) })) : null,
    });
  }
  const list = [], unread = [];
  for (const game of games) {
    const date = readDate(game.date, event.start ? readDate(event.start, '2000-01-01') || '2000-01-01' : '2000-01-01');
    if (!date) { unread.push(game); continue; }
    const time = readTime(game.time), bracket = Boolean(clean(game.bracket)), key = division(game.divisionId, game.division);
    const side = value => {
      const id = String(value?.id ?? '');
      if ((value?.id || clean(value?.name)) && unnamed(value.name) && !known.has(id)) { hidden++; return { id: null, text: 'TBD' }; }
      if (!value?.id) return { id: null, text: clean(value?.name) || 'TBD' };
      if (!known.has(id)) known.set(id, { key: id, name: clean(value.name), division: key, pool: '', roster: null });
      const pool = clean(value.pool).replace(/^pool\s+/i, '');
      if (!bracket && pool && !known.get(id).pool) known.get(id).pool = pool;
      return { id, text: '' };
    };
    const home = side(game.home), away = side(game.away);
    const scored = Number.isFinite(game.home?.score) && Number.isFinite(game.away?.score) && game.home.score + game.away.score > 0;
    list.push({
      key: String(game.id), division: key, home: home.id, away: away.id, homeText: home.text, awayText: away.text,
      when: time ? `${date}T${time}` : '', date, ...splitPlace(game.venue, game.court), bracket, typed: true, label: bracket ? clean(game.bracket) : '',
      hs: scored ? game.home.score : null, as: scored ? game.away.score : null,
    });
  }
  const issues = unread.length ? [`${plural(unread.length, 'game')} left out, because the date is missing.`] : [];
  if (hidden && known.size) issues.push(`Some games are missing a team name. ${applyCredit}`);
  return check({ name: clean(event.name), city: clean(event.city), divisions: [...divisions.values()], teams: [...known.values()], games: list, issues, hidden, published, places: placesFrom(standings, known) });
}
// Each team's place in its pool, when Exposure sent one for every team. Half an order would be worse than none.
function placesFrom(standings, known) {
  const places = {}, teams = [...known.values()];
  for (const { ids = [], name, place } of standings) {
    const number = +String(place).match(/\d+/)?.[0], called = teams.filter(team => fold(team.name) === fold(name));
    const team = called.find(item => ids.some(id => String(id) === item.key)) || (called.length === 1 ? called[0] : null);
    if (team && number > 0) places[team.key] = number;
  }
  return teams.length && teams.every(team => places[team.key]) ? places : null;
}

/* ---------- Rosters from a second file ---------- */
export function addRosters(plan, table, columns = table.columns) {
  const at = (row, id) => id in columns ? clean(row[columns[id]]) : '';
  const rosters = new Map(), unknown = new Set();
  let players = 0, last = '';
  for (const row of table.rows) {
    const name = at(row, 'name') || clean(`${at(row, 'first')} ${at(row, 'last')}`), num = at(row, 'number').replace(/^#/, '').replace(/\.0$/, '');
    // Some exports name the team once, then list its players.
    const teamName = at(row, 'team') || last;
    last = teamName;
    if (!teamName || !name && !/^\d{1,2}$/.test(num)) continue;
    const division = fold(at(row, 'division'));
    const matches = plan.teams.filter(team => fold(team.name) === fold(teamName)), named = key => fold(plan.divisions.find(item => item.key === key)?.name);
    const team = matches.find(item => named(item.division) === division) || (matches.length === 1 ? matches[0] : null);
    if (!team) { unknown.add(teamName); continue; }
    if (!rosters.has(team.key)) rosters.set(team.key, []);
    rosters.get(team.key).push({ key: '', num: /^\d{1,2}$/.test(num) ? num : '', name });
    players++;
  }
  return { players, matched: rosters.size, unknown: [...unknown], teams: plan.teams.map(team => rosters.has(team.key) ? { ...team, roster: rosters.get(team.key) } : team) };
}

/* ---------- Checking a plan ---------- */
const lookAlike = (a, b) => {
  const x = fold(a).split(' '), y = fold(b).split(' ');
  if (x.length !== y.length) return false;
  const off = x.map((word, i) => [word, y[i]]).filter(([p, q]) => p !== q);
  if (off.length !== 1) return false;
  // One long word that is one letter off. "Wolves A" and "Wolves B", or "Hawks 1" and "Hawks 2", are different teams.
  const [p, q] = off[0], [short, long] = p.length <= q.length ? [p, q] : [q, p];
  if (short.length < 5 || long.length - short.length > 1 || /\d/.test(p + q)) return false;
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  return short.slice(short.length === long.length ? i + 1 : i) === long.slice(i + 1);
};
function check(plan) {
  const issues = [...plan.issues], untimed = plan.games.filter(game => !game.when).length;
  if (untimed) issues.push(`${plural(untimed, 'game')} ${untimed === 1 ? 'has' : 'have'} no start time yet.`);
  const courts = new Map(), double = [];
  for (const game of plan.games) {
    if (!game.when || !game.court) continue;
    const key = `${game.when}|${fold(game.venue)}|${fold(game.court)}`;
    if (courts.has(key)) double.push(game);
    courts.set(key, game);
  }
  if (double.length) issues.push(`${plural(double.length, 'game')} ${double.length === 1 ? 'shares' : 'share'} a court and start time with another game. Check ${[...new Set(double.map(game => game.court))].slice(0, 3).join(', ')} in the other system.`);
  for (const division of plan.divisions) {
    const names = plan.teams.filter(team => team.division === division.key).map(team => team.name);
    names.forEach((name, i) => names.slice(i + 1).forEach(other => {
      if (lookAlike(name, other)) issues.push(`“${name}” and “${other}” may be the same team. If so, fix the spelling and import it again.`);
    }));
  }
  return { ...plan, issues };
}
export const planDates = plan => [...new Set(plan.games.map(game => game.date))].sort();
// Every team's name is hidden, so there is nothing to bring in yet and the columns aren't the problem.
export const namesHidden = plan => Boolean(plan.hidden) && !plan.teams.length;
export function planProblem(plan) {
  if (!plan.games.length) return 'No games found. Check that the columns are matched to the right headings.';
  if (namesHidden(plan)) return 'Exposure Events hid the team names in this file.';
  const dates = planDates(plan), days = Math.round((Date.parse(dates.at(-1)) - Date.parse(dates[0])) / 86400000) + 1;
  if (days > 7) return `These games cover ${days} days. A tournament can run up to 7, so keep one weekend and import the rest separately.`;
  return '';
}
// The usual gap between games on a court.
export function usualLength(plan) {
  const courts = Map.groupBy ? Map.groupBy(plan.games.filter(game => game.when), game => `${game.date}|${game.venue}|${game.court}`) : new Map();
  const gaps = new Map();
  for (const games of courts.values()) {
    const times = [...new Set(games.map(game => +game.when.slice(11, 13) * 60 + +game.when.slice(14)))].sort((a, b) => a - b);
    times.slice(1).forEach((time, i) => { const gap = time - times[i]; if (gap >= 20 && gap <= 120) gaps.set(gap, (gaps.get(gap) || 0) + 1); });
  }
  return [...gaps].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] || 60;
}

/* ---------- Turning a plan into a tournament, or updating one ---------- */
const started = game => ['live', 'forfeit'].includes(game.status) || Boolean(game.scoring?.events?.length || game.scoring?.audit?.length);
const minutes = time => +time.slice(0, 2) * 60 + +time.slice(3);
const clock = value => `${pad(Math.min(23, Math.floor(value / 60)))}:${value >= 1440 ? '59' : pad(value % 60)}`;

// The one rule a file can't tell us: what decides a tie first. The rest follow in the usual order.
export const tieRules = { h2h: ['h2h', 'diff', 'pa', 'pf'], diff: ['diff', 'h2h', 'pa', 'pf'], pa: ['pa', 'h2h', 'diff', 'pf'] };
export const needsTies = plan => !plan.places && plan.teams.length > 0 && plan.games.some(game => !game.bracket);
// Real children's names stay out of accounts for now, so a player is saved by jersey number only.
export const withoutNames = plan => ({ ...plan, teams: plan.teams.map(team => ({ ...team, roster: team.roster && team.roster.filter(player => player.num).map(player => ({ ...player, name: '' })) })) });
// Whether an automatic check found anything new, apart from the time it was made.
export function newsIn({ id, changes }, current) {
  const plain = tour => JSON.stringify(Object.entries({ ...tour, source: { ...tour?.source, at: '' } }).sort(([a], [b]) => a.localeCompare(b)));
  return ['leagues', 'teams', 'games'].some(kind => Object.keys(changes[kind]).length) || plain(changes.tours[id]) !== plain(current);
}
export function buildImport(plan, { tour = '', records, details, source, sport, now, newId }) {
  const inTour = list => Object.values(list || {}).filter(item => tour && item.tour === tour), current = records.tours?.[tour];
  const id = tour || newId(), changes = { tours: {}, leagues: {}, teams: {}, games: {} };
  const summary = { added: 0, moved: 0, changed: 0, same: 0, removed: 0, kept: 0, players: 0 };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const place = (kind, before, next) => { if (!before || !same(before, next)) changes[kind][next.id] = next; };

  const oldDivisions = inTour(records.leagues), divisionIds = new Map();
  plan.divisions.forEach((division, order) => {
    const before = oldDivisions.find(item => item.ext === division.key) || oldDivisions.find(item => fold(item.name) === fold(division.name));
    const next = { status: 'season', allowTeams: false, requireCheckin: false, noPlayoffs: true, bracket: 'none', maxTeams: '', poolSize: 4, ...before,
      id: before?.id || newId(), name: division.name, tour: id, sport: before?.sport || sport, order, brackets: [], ext: division.key };
    divisionIds.set(division.key, next.id);
    place('leagues', before, next);
  });

  const oldTeams = inTour(records.teams), teamIds = new Map();
  for (const team of plan.teams) {
    const league = divisionIds.get(team.division);
    const before = oldTeams.find(item => item.ext === team.key) || oldTeams.find(item => item.league === league && fold(item.name) === fold(team.name));
    // A player keeps the same id, so their stats stay with them when a name is fixed or a number changes.
    const old = [...(before?.roster || [])], take = test => { const at = old.findIndex(test); return at < 0 ? null : old.splice(at, 1)[0]; };
    const roster = !team.roster ? before?.roster || [] : team.roster.map(player => {
      const prior = take(item => player.key && item.ext === player.key) || take(item => player.name && fold(item.name) === fold(player.name)) ||
        take(item => player.num && item.num === player.num && (!player.name || /^#\d+$/.test(item.name)));
      summary.players++;
      return { ...prior, playerId: prior?.playerId || newId(), num: player.num, name: player.name || prior?.name || `#${player.num}`, ...(player.key ? { ext: player.key } : {}) };
    });
    const next = { members: [], invites: [], requests: [], visibility: 'private', coach: '', created: now, club: '', ...before,
      id: before?.id || newId(), name: team.name, league, tour: id, pool: team.pool, roster, ext: team.key };
    teamIds.set(team.key, next.id);
    place('teams', before, next);
  }

  const oldGames = new Set(inTour(records.games)), matched = new Map();
  const pair = (home, away) => [home, away].join('|');
  const shaped = plan.games.map(game => ({ game, league: divisionIds.get(game.division), home: teamIds.get(game.home) || null, away: teamIds.get(game.away) || null,
    location: [game.venue || (game.court ? 'Gym' : ''), game.court].filter(Boolean).join(' · ') }));
  const claim = test => shaped.forEach(item => {
    if (matched.has(item)) return;
    const found = [...oldGames].find(old => test(item, old));
    if (found) { matched.set(item, found); oldGames.delete(found); }
  });
  claim((item, old) => item.game.key && old.ext === item.game.key);
  // Without a game number: the same teams at the same time, then the same teams, then the same slot in the bracket.
  const loose = (item, old) => old.league === item.league && !(item.game.key && old.ext);
  const teamsMatch = (item, old) => item.home && item.away && [pair(item.home, item.away), pair(item.away, item.home)].includes(pair(old.home, old.away));
  claim((item, old) => loose(item, old) && teamsMatch(item, old) && old.when === item.game.when);
  claim((item, old) => loose(item, old) && teamsMatch(item, old) && (old.stage === 'playoff') === item.game.bracket);
  claim((item, old) => loose(item, old) && (!old.home || !old.away) && old.when === item.game.when && old.location === item.location);

  // What the other system had scored when it sent its order.
  const results = [], shared = Boolean((source?.connected || current?.source?.connected) && source?.type === 'exposure');
  for (const item of shaped) {
    const { game } = item, before = matched.get(item);
    // The teams can be the other way around here.
    const turned = before && item.home && item.home === before.away && item.away === before.home;
    const theirs = game.hs == null ? '' : turned ? `${game.as}-${game.hs}` : `${game.hs}-${game.as}`;
    if (shared && before) {
      const kept = settle(before, theirs, now);
      if (kept) {
        summary.kept++;
        place('games', before, kept);
        const [hs, as] = theirs.split('-');
        if (theirs) results.push({ ...before, status: 'final', hs, as });
        continue;
      }
    }
    // A result entered here stays until the other system has one of its own.
    if (before && (started(before) || before.status === 'final' && game.hs == null)) { summary.kept++; continue; }
    // Once its teams are known, a bracket game looks like any other in a file that doesn't say which is which.
    const bracket = game.bracket || !game.typed && before?.stage === 'playoff';
    const scored = game.hs != null, gid = before?.id || newId();
    const next = { officials: [], checkins: [], notes: '', ...before, id: gid, league: item.league, tour: id, home: item.home, away: item.away, homeText: item.home ? '' : game.homeText,
      awayText: item.away ? '' : game.awayText, when: game.when, location: item.location, stage: bracket ? 'playoff' : 'pool', label: game.label || bracket && before?.label || '', ext: game.key,
      status: scored ? 'final' : 'scheduled' };
    if (scored) Object.assign(next, { hs: game.hs, as: game.as });
    if (scored && shared) { next.outside = { now: `${game.hs}-${game.as}` }; delete next.clash; }
    // Each bracket game stands alone here. The other system decides who moves on.
    if (bracket) Object.assign(next, { bracket: `ext-${gid}`, round: 1, slot: 0 });
    else next.pool = plan.teams.find(team => team.key === game.home)?.pool || '';
    if (!before) summary.added++;
    else if (before.when !== next.when || before.location !== next.location) summary.moved++;
    else if (!same(before, next)) summary.changed++;
    else summary.same++;
    place('games', before, next);
    if (scored) results.push(next);
  }
  // Anything the other system dropped goes, unless it was played here.
  const left = new Set();
  for (const old of oldGames) {
    if (started(old) || old.status === 'final') { summary.kept++; left.add(old.home); left.add(old.away); }
    else { changes.games[old.id] = null; summary.removed++; }
  }
  for (const old of oldTeams) if (![...teamIds.values()].includes(old.id) && !left.has(old.id)) changes.teams[old.id] = null;
  const divisionsLeft = new Set([...divisionIds.values(), ...[...left].map(team => records.teams[team]?.league)]);
  for (const old of oldDivisions) if (!divisionsLeft.has(old.id)) changes.leagues[old.id] = null;

  const dates = planDates(plan), length = +details.gameLen || usualLength(plan), venues = new Map();
  for (const { game } of shaped) {
    const name = game.venue || (game.court ? 'Gym' : '');
    if (!name) continue;
    if (!venues.has(name)) venues.set(name, new Set());
    if (game.court) venues.get(name).add(game.court);
  }
  const days = dates.map(date => {
    const times = plan.games.filter(game => game.date === date && game.when).map(game => minutes(game.when.slice(11)));
    if (!times.length) return { date, start: '08:00', end: '20:00' };
    return { date, start: clock(Math.floor(Math.min(...times) / 60) * 60), end: clock(Math.ceil((Math.max(...times) + length) / 60) * 60) };
  });
  const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  const next = { status: '', created: now, fee: '', regClose: '', bracket: 'none', basis: 'pool', guarantee: 1, bracketStart: 'any', buffer: 0, minRest: 0, maxPerDay: 10, ...current,
    id, sport: current?.sport || sport, name: clean(details.name) || plan.name || 'Tournament', city: clean(details.city), start: dates[0], end: dates.at(-1), days, gameLen: length,
    venues: [...venues].map(([name, courts]) => ({ id: current?.venues?.find(venue => venue.name === name)?.id || newId(), name, courts: [...courts].sort(byName) })),
    allowReg: false, source: { ...source, ...current?.source?.sendScores === false ? { sendScores: false } : {}, at: now } };
  if (details.tiebreakers) next.tiebreakers = tieRules[details.tiebreakers] || current?.tiebreakers;
  if (plan.places) Object.assign(next, { places: Object.fromEntries(Object.entries(plan.places).map(([key, place]) => [teamIds.get(key), place])), placesOf: resultsKey(results) });
  changes.tours[id] = next;
  return { id, changes, summary };
}

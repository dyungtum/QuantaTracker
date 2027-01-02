// One player's games across every tournament. A roster belongs to one tournament, so the same person has an entry
// on each team they have played for. Nothing here draws anything.
import { isStat, playerStats, rosterFor, scoringEvents, sides } from './scoring.js';

// Names are compared for every teammate on every draw, so each one is only worked out once.
const known = new Map();
const plain = text => {
  if (!known.has(text)) {
    if (known.size > 5000) known.clear();
    known.set(text, String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
  }
  return known.get(text);
};
// Saved names, which the screen may show as a number. They decide who is who and never leave this file.
const entries = team => rosterFor(team).map((player, i) => ({ id: player.id, saved: plain(team.roster[i].name) }));
const sportOf = (team, { leagues, tours }) => leagues[team.league]?.sport || tours[team.tour]?.sport || '';

// Every team this person is on: the same player id, or the same full name on a team with the same name. A name only counts
// when one player in that tournament fits, so two players are never added together.
export function playerTeams(records, teamId, playerId) {
  const { teams } = records, team = teams[teamId];
  if (!team) return [];
  const own = { team: teamId, id: playerId };
  const name = entries(team).find(player => player.id === playerId)?.saved || '';
  const full = /\p{L}{2,}.* \p{L}{2,}/u.test(name);
  const club = plain(team.name), sport = sportOf(team, records);
  const fits = group => group.flatMap(other => plain(other.name) === club ? entries(other).filter(player => player.saved === name).map(player => ({ team: other.id, id: player.id })) : []);
  const events = new Map();
  for (const other of Object.values(teams)) {
    if (!other.tour || sportOf(other, records) !== sport) continue;
    if (!events.has(other.tour)) events.set(other.tour, []);
    events.get(other.tour).push(other);
  }
  const alone = full && fits(events.get(team.tour) || []).length === 1;
  const found = [own];
  for (const [tour, group] of events) {
    const same = group.filter(other => other.id !== teamId && entries(other).some(player => player.id === playerId));
    if (same.length) found.push(...same.map(other => ({ team: other.id, id: playerId })));
    else if (alone && tour !== team.tour) {
      const match = fits(group);
      if (match.length === 1) found.push(match[0]);
    }
  }
  return found;
}

// A season runs from September through August, the way youth basketball counts it.
export const seasonOf = when => {
  const [year, month] = String(when || '').split('-').map(Number);
  return year && month ? (month >= 9 ? year : year - 1) : 0;
};
export const seasonName = year => `${year}–${String(year + 1).slice(-2)}`;

// Games with at least one play credited to this player, oldest first.
export function playerGames(records, teamId, playerId, visible = () => true) {
  const on = playerTeams(records, teamId, playerId), out = [];
  for (const game of Object.values(records.games)) {
    if (!['live', 'final'].includes(game.status) || !records.teams[game.home] || !records.teams[game.away]) continue;
    const mine = on.find(entry => game.home === entry.team || game.away === entry.team);
    if (!mine || !visible(game)) continue;
    const side = sides.find(key => game[key] === mine.team), other = side === 'home' ? 'away' : 'home';
    const events = scoringEvents(game).filter(event => event.side === side && event.playerId === mine.id && (event.type === 'shot' || isStat(event.type)));
    if (!events.length) continue;
    const own = Number(side === 'home' ? game.hs : game.as) || 0, against = Number(side === 'home' ? game.as : game.hs) || 0;
    out.push({ game, side, team: mine.team, opponent: game[other], own, against, events, ...playerStats(events),
      outcome: game.status === 'live' ? 'live' : own === against ? 'T' : own > against ? 'W' : 'L' });
  }
  return out.sort((a, b) => String(a.game.when).localeCompare(String(b.game.when)));
}

export const fieldGoals = line => ({ makes: line.byValue[2].makes + line.byValue[3].makes, attempts: line.byValue[2].attempts + line.byValue[3].attempts });
export const totalOf = games => playerStats(games.flatMap(game => game.events));

// The player's best game for each number, from finished games. The latest one wins a tie.
export function seasonHighs(games) {
  const finished = games.filter(game => game.outcome !== 'live');
  return ['points', 'rebounds', 'assists'].map(key => {
    const best = finished.reduce((top, game) => !top || game[key] >= top[key] ? game : top, null);
    return best?.[key] ? { key, value: best[key], game: best } : null;
  }).filter(Boolean);
}

const perGame = (games, key) => totalOf(games)[key] / games.length;
// Where a player stands among teammates this season, by average. Only the top three are named, and never last place.
export function teamRanks(records, teamId, playerId, games, visible) {
  if (!games.length) return {};
  const year = seasonOf(games[0].game.when);
  const others = rosterFor(records.teams[teamId]).filter(player => player.id !== playerId)
    .map(player => playerGames(records, teamId, player.id, visible).filter(row => seasonOf(row.game.when) === year)).filter(rows => rows.length);
  return Object.fromEntries(['points', 'rebounds', 'assists'].map(key => {
    const own = perGame(games, key), values = others.map(rows => perGame(rows, key));
    const better = values.filter(value => value > own + 1e-9).length, worse = values.filter(value => value < own - 1e-9).length;
    return [key, own && better < 3 && worse ? { place: better + 1, tied: better + worse < values.length } : null];
  }));
}
// Points a game in the latest tournament against the one before it. One game is not enough to call a change.
export function pointsTrend(games) {
  const events = new Map();
  for (const row of games) if (row.outcome !== 'live') events.set(row.game.tour, [...events.get(row.game.tour) || [], row]);
  const [before, latest] = [...events.values()].sort((a, b) => String(a.at(-1).game.when).localeCompare(String(b.at(-1).game.when))).slice(-2);
  if (!latest || before.length < 2 || latest.length < 2) return null;
  return { change: Math.round((perGame(latest, 'points') - perGame(before, 'points')) * 10) / 10, since: before[0].game.tour };
}
// The game this player's team is in now, or else the next one from today on.
export function nextGame(records, teamId, playerId, today, visible = () => true) {
  const ids = new Set(playerTeams(records, teamId, playerId).map(entry => entry.team));
  const coming = Object.values(records.games).filter(game => (ids.has(game.home) || ids.has(game.away)) && records.teams[game.home] && records.teams[game.away] && visible(game) &&
    (game.status === 'live' || (!game.status || game.status === 'scheduled') && String(game.when || '').slice(0, 10) >= today))
    .sort((a, b) => (b.status === 'live') - (a.status === 'live') || String(a.when).localeCompare(String(b.when)));
  return coming[0] ? { game: coming[0], opponent: ids.has(coming[0].home) ? coming[0].away : coming[0].home, live: coming[0].status === 'live' } : null;
}

// The top scorers this season, by points a game, with every game behind each number. `may` says whose numbers this person can see.
export function topScorers(records, { visible = () => true, may = () => true, count = 5 } = {}) {
  const entries = new Map();
  let year = 0;
  for (const game of Object.values(records.games)) {
    if (!['live', 'final'].includes(game.status) || !records.teams[game.home] || !records.teams[game.away] || !visible(game)) continue;
    const season = seasonOf(game.when);
    if (season < year) continue;
    const own = new Map();
    for (const event of scoringEvents(game)) {
      if (!event.playerId || !(event.type === 'shot' || isStat(event.type)) || !may(game[event.side])) continue;
      const key = JSON.stringify([game[event.side], event.playerId]);
      own.set(key, (own.get(key) || 0) + (event.type === 'shot' && event.made ? event.value : 0));
    }
    if (!own.size) continue;
    if (season > year) { year = season; entries.clear(); }
    for (const [key, points] of own) {
      const line = entries.get(key) || { points: 0, games: 0 };
      entries.set(key, { points: line.points + points, games: line.games + 1 });
    }
  }
  // Nobody's season average beats their best tournament, so once the next one down is lower than the last place, we are done.
  // One game isn't an average, so players with two or more come first. Early on, when few have that, one game counts.
  const order = [...entries].map(([key, { points, games }]) => [key, points / games]).sort((a, b) => b[1] - a[1]), out = [], once = [], used = new Set();
  const place = (list, row) => { list.push(row); list.sort((a, b) => b.average - a.average); };
  for (const [key, best] of order.slice(0, 40)) {
    if (out.length >= count && out[count - 1].average >= best) break;
    if (used.has(key)) continue;
    const [team, id] = JSON.parse(key), games = playerGames(records, team, id, visible).filter(row => seasonOf(row.game.when) === year);
    for (const row of games) used.add(JSON.stringify([row.team, row.events[0].playerId]));
    place(games.length > 1 ? out : once, { team, id, games, average: perGame(games, 'points') });
  }
  if (out.length < Math.min(3, count)) for (const row of once) place(out, row);
  return out.slice(0, count);
}

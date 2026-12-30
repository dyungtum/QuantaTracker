// One player's games across every tournament. A roster belongs to one tournament, so the same person has an entry
// on each team they have played for. Nothing here draws anything.
import { isStat, playerStats, rosterFor, scoringEvents, sides } from './scoring.js';

const plain = text => String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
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

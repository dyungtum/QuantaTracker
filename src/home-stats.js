// Stats on Home: a few players, and everything the cameras know about the one that's picked.
import { crest, icon } from './identity.js';
import { isNumberOnly, rosterFor } from './scoring.js';
import { shotPicture } from './player-page.js';
import { fieldGoals, totalOf } from './player-season.js';

const percent = ({ makes, attempts }) => `${Math.round(makes / attempts * 100)}%`;
const average = (games, key) => (totalOf(games)[key] / games.length).toFixed(1);

// `rows` are players with at least one recorded game: { team, id, games }.
export function homeStats({ rows, picked, view, teams, esc, canOpen }) {
  const people = rows.map(row => {
    const listed = rosterFor(teams[row.team]).find(player => player.id === row.id), last = row.games.at(-1).events.at(-1);
    const player = listed || { name: last.playerName, number: last.jersey }, points = Number(average(row.games, 'points'));
    return { ...row, name: player.name, number: isNumberOnly(player.name) ? '' : player.number, points };
  });
  const now = people.find(row => row.id === picked?.id && row.team === picked?.team) || people[0], total = totalOf(now.games), team = teams[now.team];
  const peak = Math.max(1, ...people.map(row => row.points));
  const one = new Set(people.map(row => row.team)).size === 1;
  const list = people.length < 2 ? '' : `<div class="shot-games"><p aria-hidden="true"><span>Players</span><span>Points a game</span></p><ul aria-label="Show stats for">${people.map(row =>
    `<li><button type="button" data-act="homePlayer" data-id="${esc(row.id)}" data-b="${esc(row.team)}" aria-pressed="${row === now}">${one ? `<i>${esc(row.number === '' || row.number == null ? '–' : row.number)}</i>` : crest(row.team, teams[row.team].name)}<span><b>${esc(row.name)}</b><small>${one ? `${row.games.length} game${row.games.length === 1 ? '' : 's'}` : esc(teams[row.team].name)}</small></span>
      <strong>${row.points.toFixed(1)}<span class="vh"> points a game</span></strong><i class="points" style="--w:${(row.points / peak).toFixed(3)}"></i></button></li>`).join('')}</ul></div>`;
  const shooting = [['Field goals', fieldGoals(total)], ['3-pointers', total.byValue[3]], ['Free throws', total.byValue[1]]].filter(([, line]) => line.attempts);
  const picture = shotPicture({ rows: now.games, team: team.name, chosen: view, esc, action: 'homeShots' });
  return `<div class="card home-stats">${list}<div class="home-player${picture ? '' : ' plain'}">
    <div class="home-player-line"><header>${crest(now.team, team.name)}<div><h3>${esc(now.name)}</h3><p>${esc([now.number === '' || now.number == null ? '' : `#${now.number}`, team.name, `${now.games.length} game${now.games.length === 1 ? '' : 's'}`].filter(Boolean).join(' · '))}</p></div></header>
      <dl class="home-numbers">${[['points', 'Points'], ['rebounds', 'Rebounds'], ['assists', 'Assists']].map(([key, label]) => `<div><dt>${label}</dt><dd>${average(now.games, key)}</dd></div>`).join('')}</dl>
      ${shooting.length ? `<ul class="player-splits">${shooting.map(([label, line]) => `<li><span>${label}</span><b>${percent(line)}</b><i aria-hidden="true"><i style="--w:${line.makes / line.attempts}"></i></i></li>`).join('')}</ul>` : ''}
      ${canOpen(now.team) ? `<button type="button" class="btn" data-act="playerOpen" data-id="${esc(now.id)}" data-b="${esc(now.team)}">All stats${icon('right')}</button>` : ''}</div>
    ${picture}</div></div>`;
}

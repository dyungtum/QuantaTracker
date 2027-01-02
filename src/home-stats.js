// Stats on Home: one real game, and everything the cameras know about one player in it.
import { crest, icon, matchColors } from './identity.js';
import { isNumberOnly, periodScores, playerLines, rosterFor, sides } from './scoring.js';
import { areas, byArea } from './shot-map.js';
import { shotPicture } from './player-page.js';
import { fieldGoals, totalOf } from './player-season.js';

const percent = ({ makes, attempts }) => attempts ? `${Math.round(makes / attempts * 100)}%` : '–';
const made = ({ makes, attempts }) => `${makes}/${attempts}`;
export const looks = { game: 'Box score', player: 'One player', tour: 'Three cards' };

// `game` is a game with recorded plays, `side` the team to show and `picked` a player's id.
// `season(team, id)` gives that player's games this season.
export function homeStats({ look, game, side, picked, teams, esc, season, when, canOpen, seesPlayer, people }) {
  const team = teams[game[side]], name = key => teams[game[key]].name, live = game.status === 'live';
  const lines = playerLines(game, side, rosterFor(team)).filter(row => row.attempts || row.rebounds || row.assists);
  const now = lines.find(row => row.id === picked) || lines[0], number = isNumberOnly(now.name) || now.number == null ? '' : now.number;
  const games = season(team.id, now.id), row = games.find(item => item.game.id === game.id), total = totalOf(games);
  const score = key => Number(key === 'home' ? game.hs : game.as) || 0;
  const status = live ? `<span class="hs-live"><i class="live-dot"></i>Live</span>` : `Final · ${esc(when(game.when))}`;
  const open = canOpen(game) ? `<button type="button" class="btn sm" data-act="gdOpen" data-id="${esc(game.id)}">Open game${icon('right')}</button>` : '';
  const more = seesPlayer(team.id) ? `<button type="button" class="btn" data-act="playerOpen" data-id="${esc(now.id)}" data-b="${esc(team.id)}">All stats${icon('right')}</button>` : '';

  const periods = periodScores(game).periods.slice(0, 6);
  const scoreTable = `<table class="hs-score" aria-label="Score by quarter"><thead><tr><th scope="col"><span class="vh">Team</span></th>${periods.map((_, i) => `<th scope="col">${i < 4 ? i + 1 : 'OT'}</th>`).join('')}<th scope="col">T</th></tr></thead>
    <tbody>${sides.map(key => `<tr${!live && score(key) < score(key === 'home' ? 'away' : 'home') ? ' class="lost"' : ''}><th scope="row">${crest(game[key], name(key))}<span>${esc(name(key))}</span></th>${periods.map(item => `<td>${item[key] ?? '–'}</td>`).join('')}<td><b>${score(key)}</b></td></tr>`).join('')}</tbody></table>`;
  const box = wide => `<table class="hs-box" aria-label="${esc(team.name)} box score"><thead><tr><th scope="col">${esc(team.name)}</th><th scope="col" aria-label="Points">PTS</th><th scope="col" aria-label="Rebounds">REB</th><th scope="col" aria-label="Assists">AST</th>${wide ? '<th scope="col" aria-label="Field goals">FG</th><th scope="col" aria-label="3-pointers" class="wide">3PT</th>' : ''}</tr></thead>
    <tbody>${lines.slice(0, 8).map(line => `<tr${line === now ? ' class="on"' : ''}><th scope="row"><button type="button" data-act="homePlayer" data-id="${esc(line.id)}" aria-pressed="${line === now}">${isNumberOnly(line.name) || !line.number ? '' : `<small>${esc(line.number)}</small>`}${esc(line.name)}</button></th><td><b>${line.points}</b></td><td>${line.rebounds}</td><td>${line.assists}</td>${wide ? `<td>${made(fieldGoals(line))}</td><td class="wide">${made(line.byValue[3])}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  const numbers = (line, over = 1) => `<dl class="home-numbers">${[['points', 'Points'], ['rebounds', 'Rebounds'], ['assists', 'Assists']].map(([key, label]) => `<div><dt>${label}</dt><dd>${over > 1 ? (line[key] / over).toFixed(1) : line[key]}</dd></div>`).join('')}</dl>`;
  const bars = line => `<ul class="player-splits">${[['Field goals', fieldGoals(line)], ['3-pointers', line.byValue[3]], ['Free throws', line.byValue[1]]].filter(([, shots]) => shots.attempts).map(([label, shots]) =>
    `<li><span>${label}</span><b>${percent(shots)}</b><i aria-hidden="true"><i style="--w:${shots.makes / shots.attempts}"></i></i></li>`).join('')}</ul>`;
  const head = detail => `<header>${crest(team.id, team.name)}<div><h3>${esc(now.name)}</h3><p>${esc([number === '' ? '' : `#${number}`, team.name, detail].filter(Boolean).join(' · '))}</p></div></header>`;
  const map = (rows, view) => shotPicture({ rows, team: team.name, chosen: view, esc, plain: true });

  const spots = rows => `<ul class="hs-spots">${Object.entries(byArea(rows.flatMap(item => item.events.filter(event => event.type === 'shot')))).sort((a, b) => b[1].attempts - a[1].attempts).slice(0, 3)
    .map(([key, line]) => `<li><span>${areas[key]}</span><b>${made(line)}</b></li>`).join('')}</ul>`;

  if (look === 'player') {
    const last = games.slice(-5), peak = Math.max(1, ...last.map(item => item.points));
    return `<div class="hs-player" style="${matchColors(team.id)}"><div class="hs-who">${head(games.length > 1 ? `Average of ${games.length} games` : '1 game')}${numbers(total, games.length)}${bars(total)}
        ${last.length > 1 ? `<div class="hs-form"><span>Points, last ${last.length} games</span><ul>${last.map(item => `<li><b>${item.points}</b><i style="--h:${(item.points / peak).toFixed(3)}"></i><small>${item.outcome === 'live' ? 'Live' : item.outcome}</small></li>`).join('')}</ul></div>` : ''}${more}</div>
      <div class="hs-map">${map(games, 'heat')}</div>
      ${(people || lines).length > 1 ? `<div class="hs-mates" role="group" aria-label="Players">${(people || lines.slice(0, 8)).map(line => `<button type="button" data-act="homePlayer" data-id="${esc(line.id)}" aria-pressed="${line.id === now.id}">${esc(line.name)}</button>`).join('')}</div>` : ''}</div>`;
  }
  if (look === 'tour') return `<div class="hs-three">
      <section class="card"><h3>Every game scored</h3><p>${status}</p>${scoreTable}${box(false)}${open}</section>
      <section class="card"><h3>Every player’s season</h3><p>${games.length > 1 ? `Average of ${games.length} games` : '1 game so far'}</p>${head('')}${numbers(total, games.length)}${bars(total)}${more}</section>
      <section class="card"><h3>Every shot on a map</h3><p>Where ${esc(now.name.split(' ')[0])} shoots from</p>${map(games, 'heat')}${spots(games)}</section></div>`;
  return `<div class="card hs-game"><section class="hs-left"><p class="hs-status">${status}${open}</p>${scoreTable}
      <div class="seg" role="group" aria-label="Team">${sides.map(key => `<button type="button" data-act="homeSide" data-id="${key}" aria-pressed="${key === side}">${esc(name(key))}</button>`).join('')}</div>${box(true)}</section>
    <section class="hs-right">${head('')}${numbers(now)}<div class="hs-shots">${bars(now)}${row ? map([row], 'shots') : ''}</div>${more}</section></div>`;
}

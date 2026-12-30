// One player: the season at a glance, every game as a bar, then the shooting and the game log.
import { court, legend } from './gamecast.js';
import { arenaMark, crest, icon, matchColors } from './identity.js';
import { isNumberOnly, rosterFor } from './scoring.js';
import { byArea, enough, fieldShots, heatMap, onChart, zoneMap } from './shot-map.js';
import { fieldGoals, playerGames, seasonHighs, seasonName, seasonOf, totalOf } from './player-season.js';

const names = { points: 'Points', rebounds: 'Rebounds', assists: 'Assists' };
const percent = ({ makes, attempts }) => attempts ? `${Math.round(makes / attempts * 100)}%` : '–';
const made = ({ makes, attempts }) => `${makes}/${attempts}`;
const average = (total, count) => (total / count).toFixed(1);
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
export const barLimit = 12;
const views = { heat: 'Heat map', zones: 'Zones', shots: 'Shots' };

export function playerPage({ records, esc, infoTip, day, visible, canOpen, canReplay }) {
  const teamName = id => records.teams[id]?.name || 'TBD';
  const result = row => `${row.outcome === 'live' ? 'Live' : row.outcome} ${row.own}–${row.against}`;
  const versus = row => `vs ${teamName(row.opponent)}`;

  // Everything the page and its buttons agree on.
  function read({ team: teamId, id, season, game }) {
    const team = records.teams[teamId];
    if (!team) return null;
    const every = playerGames(records, teamId, id, visible), seasons = [...new Set(every.map(row => seasonOf(row.game.when)))].sort((a, b) => b - a);
    const year = seasons.includes(Number(season)) ? Number(season) : seasons[0];
    const games = every.filter(row => seasonOf(row.game.when) === year);
    const listed = rosterFor(team).find(player => player.id === id);
    const credited = every.findLast(row => row.team === teamId)?.events.at(-1);
    const player = listed || credited && { id, name: credited.playerName, number: credited.jersey };
    return player && { team, player, seasons, year, games, picked: games.find(row => row.game.id === game) };
  }

  function hero({ team, player, games }) {
    const total = totalOf(games), tournaments = new Set(games.map(row => row.game.tour)).size, numbered = isNumberOnly(player.name);
    const tiles = games.length ? [
      ...Object.keys(names).map(key => [names[key], average(total[key], games.length), 'a game']),
      ...[['Field goals', fieldGoals(total)], ['3-pointers', total.byValue[3]], ['Free throws', total.byValue[1]]]
        .filter(([, shots]) => shots.attempts).map(([label, shots]) => [label, percent(shots), made(shots)]),
    ] : [];
    return `<section class="team-hero player-hero"><div class="team-band" style="${matchColors(team.id)}">${arenaMark(team.id)}
        <div class="team-dialog-head">${crest(team.id, team.name)}<div><h1 tabindex="-1">${esc(player.name)}</h1>
          <p><b>${esc(team.name)}</b>${games.length ? `<i> · </i><span>${count(games.length, 'game')}</span>${tournaments > 1 ? ` · <span>${count(tournaments, 'tournament')}</span>` : ''}` : ''}</p></div>
          ${numbered || player.number === '' || player.number == null ? '' : `<strong class="team-record"><span class="vh">Number </span><small aria-hidden="true">#</small>${esc(player.number)}</strong>`}</div></div>
      ${tiles.length ? `<dl class="team-stats">${tiles.map(([label, value, detail]) => `<div><dt>${label}</dt><dd>${value}</dd><small>${detail}</small></div>`).join('')}</dl>` : ''}</section>`;
  }

  function chart({ games, picked }, stat) {
    const shown = games.slice(-barLimit), peak = Math.max(1, ...shown.map(row => row[stat])), mean = totalOf(games)[stat] / games.length;
    const word = names[stat].toLowerCase();
    return `<div class="card player-chart" style="--mean:${Math.min(1, mean / peak).toFixed(4)}">
      <p class="player-mean"><i aria-hidden="true"></i>Average ${mean.toFixed(1)}</p>
      <div class="player-bars${picked ? ' choosing' : ''}" role="group" aria-label="${names[stat]} in each game">${shown.map(row => {
        const on = row === picked;
        return `<button type="button" data-act="playerGame" data-id="${esc(row.game.id)}" aria-pressed="${on}"
          aria-label="${esc(`${day(row.game.when)}, ${versus(row)}, ${row[stat]} ${row[stat] === 1 ? word.slice(0, -1) : word}`)}">
          <span class="player-bar"><b>${row[stat]}</b><i style="--h:${(row[stat] / peak).toFixed(4)}"></i></span>${crest(row.opponent, teamName(row.opponent))}<small>${row.outcome === 'live' ? 'Live' : esc(day(row.game.when))}</small></button>`;
      }).join('')}</div></div>`;
  }

  // The arrows go through the games in order, and All games comes after the latest one.
  function picker({ games, picked }) {
    if (games.length < 2) return '';
    const at = picked ? games.indexOf(picked) : games.length, older = games[at - 1];
    const step = (row, label, way) => `<button type="button" class="shot-step ${way}" data-act="playerGame" data-id="${row ? esc(row.game.id) : ''}" data-b="${way}" aria-label="${label}"${way === 'older' ? older ? '' : ' disabled' : picked ? '' : ' disabled'}>${icon('right')}</button>`;
    return `<div class="shot-picker">${step(older, 'Previous game', 'older')}<select data-ctl="playerPick" id="player-pick" aria-label="Show shots from"><option value="">All games</option>${games.slice().reverse().map(row =>
      `<option value="${esc(row.game.id)}"${row === picked ? ' selected' : ''}>${esc(`${versus(row)} · ${row.outcome === 'live' ? 'Live' : day(row.game.when)}`)}</option>`).join('')}</select>${step(games[at + 1], games[at + 1] || !picked ? 'Next game' : 'All games', 'newer')}</div>`;
  }

  // The season's shots, or one game's, in the view the person chose last.
  function shooting(data, chosen) {
    const { team, games, picked } = data, rows = picked ? [picked] : games, total = totalOf(rows);
    // Teams trade ends and sides, so every shot goes on the same basket.
    const shots = rows.flatMap(row => row.events.filter(event => event.type === 'shot').map(event => ({ ...event, side: 'home', basket: event.basket || (event.spot?.x > 47 ? 'right' : 'left'), from: row.game })).map(onChart));
    const placed = shots.filter(shot => shot.spot), missing = shots.length - placed.length, field = fieldShots(shots).length;
    const view = !field ? 'shots' : views[chosen] ? chosen : 'heat';
    const lines = [['2-pointers', total.byValue[2]], ['3-pointers', total.byValue[3]], ['Free throws', total.byValue[1]]].filter(([, line]) => line.attempts);
    const key = { heat: '<span class="shot-scale"><span>Fewer shots</span><i aria-hidden="true"></i><span>More shots</span></span>', zones: '<span class="shot-scale"><span>Lower %</span><i aria-hidden="true"></i><span>Higher %</span></span>', shots: legend }[view];
    const chart = !placed.length ? '' : view === 'heat' ? heatMap(shots, team.name) : view === 'zones' ? zoneMap(shots) : court({ shots: placed, teams: { home: team.name, away: '' }, side: 'home',
      action: shot => canReplay(shot.from) ? `data-act="gdShotReplay" data-id="${esc(shot.id)}" data-b="${esc(shot.from.id)}"` : 'aria-disabled="true"' });
    const few = view === 'zones' && Object.values(byArea(shots)).some(line => line.attempts < enough) ? `Gray: under ${enough} shots` : '';
    const picture = chart ? `<div class="player-court ${view}${placed.length > 25 ? ' many' : ''}">${field ? `<div class="seg" role="group" aria-label="Shot chart view">${Object.entries(views).map(([id, label]) =>
        `<button type="button" data-act="playerShots" data-id="${id}" aria-pressed="${id === view}">${label}</button>`).join('')}</div>` : ''}<div class="shot-court">${chart}</div>
      <div class="gc-under">${few || missing ? `<span class="gd-feet">${few || `${missing} without a location`}</span>` : ''}${key}</div></div>` : '';
    return `<section class="block player-shooting-block"><header class="block-head"><h2>Shooting</h2>${picker(data)}</header>
      <div class="card">${picked ? `<p class="player-line">${Object.keys(names).map(name => `<span><b>${picked[name]}</b> ${picked[name] === 1 ? name.slice(0, -1) : name}</span>`).join('')}<small>${esc(result(picked))} · ${esc(day(picked.game.when))}</small></p>` : ''}
        ${lines.length ? `<div class="player-shot-grid${picture ? '' : ' plain'}">${picture}<ul class="player-splits">${lines.map(([label, line]) => `<li><span>${label}</span><b>${percent(line)}</b>
          <i aria-hidden="true"><i style="--w:${line.makes / line.attempts}"></i></i><small>${line.makes} of ${line.attempts} made</small></li>`).join('')}</ul></div>`
          : '<p class="muted">No shots recorded.</p>'}
        ${picked && canOpen(picked.game) ? `<button class="btn player-open" type="button" data-act="gdOpen" data-id="${esc(picked.game.id)}">Open game${icon('right')}</button>` : ''}</div></section>`;
  }

  function highs({ games }) {
    const rows = games.length > 1 ? seasonHighs(games) : [];
    return rows.length ? `<section class="block player-highs"><header class="block-head"><h2>Season highs</h2></header>
      <ul class="rows card">${rows.map(({ key, value, game }) => `<li class="has-open"><button type="button" class="row-open" data-act="playerGame" data-id="${esc(game.game.id)}" aria-label="${esc(`${value} ${names[key].toLowerCase()}, ${versus(game)}`)}"></button>
        <strong>${value}</strong><span><span class="who-name">${names[key]}</span><span class="sub-line">${esc(versus(game))} · ${esc(day(game.game.when))}</span></span><span class="row-end">${crest(game.opponent, teamName(game.opponent))}</span></li>`).join('')}</ul></section>` : '';
  }

  function log({ games }) {
    const groups = new Map();
    for (const row of games.slice().reverse()) groups.set(row.game.tour, [...groups.get(row.game.tour) || [], row]);
    const cells = line => `<td><b>${line.points}</b></td><td>${line.rebounds}</td><td>${line.assists}</td><td class="wide">${made(fieldGoals(line))}</td><td class="wide">${made(line.byValue[3])}</td><td class="wide">${made(line.byValue[1])}</td>`;
    return `<section class="block player-log-block"><header class="block-head"><h2>Game log ${infoTip('Games are counted when at least one play is credited to this player. Other tournaments are included when the same player is on the roster of a team with the same name.', 'Which games are included')}</h2></header>
      <div class="card"><table class="player-games" aria-label="Game log"><thead><tr><th scope="col">Opponent</th><th scope="col" aria-label="Points">PTS</th><th scope="col" aria-label="Rebounds">REB</th><th scope="col" aria-label="Assists">AST</th>
        <th scope="col" class="wide" aria-label="Field goals made and attempted">FG</th><th scope="col" class="wide" aria-label="Three-pointers made and attempted">3PT</th><th scope="col" class="wide" aria-label="Free throws made and attempted">FT</th></tr></thead>
        ${[...groups].map(([tour, rows]) => `<tbody><tr class="player-event"><th colspan="7" scope="rowgroup">${esc(records.tours[tour]?.name || 'Tournament')}</th></tr>${rows.map(row => {
          const open = canOpen(row.game);
          return `<tr${open ? ' class="opens"' : ''}><th scope="row"><span class="team-cell">${crest(row.opponent, teamName(row.opponent))}<span>${open ? `<button type="button" data-act="gdOpen" data-id="${esc(row.game.id)}">${esc(teamName(row.opponent))}</button>` : esc(teamName(row.opponent))}
            <small><b class="${row.outcome === 'W' ? 'team-win' : ''}">${esc(result(row))}</b> · ${esc(day(row.game.when))}</small></span></span></th>${cells(row)}</tr>`;
        }).join('')}</tbody>`).join('')}
        ${games.length > 1 ? `<tfoot><tr><th scope="row">Season total</th>${cells(totalOf(games))}</tr></tfoot>` : ''}</table></div></section>`;
  }

  function view(state) {
    const data = read(state), stat = names[state.stat] ? state.stat : 'points';
    const back = `<div class="game-back"><button type="button" class="back" data-act="playerBack">${icon('right')}${esc(state.back || 'Team stats')}</button>${data?.seasons.length > 1
      ? `<label class="field inline">Season<select data-ctl="playerSeason">${data.seasons.map(year => `<option value="${year}"${year === data.year ? ' selected' : ''}>${seasonName(year)}</option>`).join('')}</select></label>` : ''}</div>`;
    if (!data) return `<div class="player-page" data-player-view="">${back}<section class="card empty"><h1 tabindex="-1">Player not found</h1><p>They may have been taken off the roster.</p></section></div>`;
    return `<div class="player-page" data-player-view="${esc(state.id)}">${back}${hero(data)}
      ${data.games.length ? `<section class="block"><header class="block-head"><h2>${data.games.length > barLimit ? `Last ${barLimit} games` : 'Game by game'}</h2>
        <div class="seg" role="group" aria-label="Stat">${Object.entries(names).map(([key, label]) => `<button type="button" data-act="playerStat" data-id="${key}" aria-pressed="${key === stat}">${label}</button>`).join('')}</div></header>${chart(data, stat)}</section>
        <div class="player-cols">${shooting(data, state.view)}${highs(data)}</div>${log(data)}`
        : '<section class="card empty"><h2>No stats yet</h2><p>They show up here once a game’s plays are recorded.</p></section>'}</div>`;
  }
  return { view, read };
}

// One player: who they are and how they are doing, then their games beside the shots, with every number folded away below.
import { court, legend } from './gamecast.js';
import { arenaMark, crest, icon, matchColors } from './identity.js';
import { isNumberOnly, rosterFor } from './scoring.js';
import { byArea, enough, fieldShots, heatMap, onChart, zoneMap } from './shot-map.js';
import { fieldGoals, nextGame, playerGames, pointsTrend, seasonHighs, seasonName, seasonOf, teamRanks, totalOf } from './player-season.js';

const names = { points: 'Points', rebounds: 'Rebounds', assists: 'Assists' };
const percent = ({ makes, attempts }) => attempts ? `${Math.round(makes / attempts * 100)}%` : '–';
const made = ({ makes, attempts }) => `${makes}/${attempts}`;
const average = (total, count) => (total / count).toFixed(1);
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
const place = ({ place: at, tied }) => `${tied ? 'Tied for ' : ''}${['1st', '2nd', '3rd'][at - 1]}${tied ? '' : ' on team'}`;
const views = { heat: 'Heat map', zones: 'Zones', shots: 'Shots' };

// The shots of some games on one basket, as a heat map, zones or single shots. The player's page and Home share it.
export function shotPicture({ rows, team, chosen, esc, action, plain = false, replay = () => false }) {
  // Teams trade ends and sides, so every shot goes on the same basket.
  const shots = rows.flatMap(row => row.events.filter(event => event.type === 'shot').map(event => ({ ...event, side: 'home', basket: event.basket || (event.spot?.x > 47 ? 'right' : 'left'), from: row.game })).map(onChart));
  const placed = shots.filter(shot => shot.spot), missing = shots.length - placed.length, field = fieldShots(shots).length;
  if (!placed.length) return '';
  const view = !field ? 'shots' : views[chosen] ? chosen : 'heat';
  const key = { heat: '<span class="shot-scale"><span>Fewer shots</span><i aria-hidden="true"></i><span>More shots</span></span>', zones: '<span class="shot-scale"><span>0%</span><i aria-hidden="true"></i><span>100% made</span></span>', shots: legend }[view];
  const chart = view === 'heat' ? heatMap(shots, team) : view === 'zones' ? zoneMap(shots) : court({ shots: placed, teams: { home: team, away: '' }, side: 'home',
    action: shot => replay(shot.from) ? `data-act="gdShotReplay" data-id="${esc(shot.id)}" data-b="${esc(shot.from.id)}"` : 'aria-disabled="true"' });
  const few = view === 'zones' && Object.values(byArea(shots)).some(line => line.attempts < enough) ? `Gray: under ${enough} shots` : '';
  return `<div class="player-court ${view}${placed.length > 25 ? ' many' : ''}">${field && !plain ? `<div class="seg" role="group" aria-label="Shot chart view">${Object.entries(views).map(([id, label]) =>
      `<button type="button" data-act="${action}" data-id="${id}" aria-pressed="${id === view}">${label}</button>`).join('')}</div>` : ''}<div class="shot-court">${chart}</div>
    <div class="gc-under">${few || missing ? `<span class="gd-feet">${few || `${missing} without a location`}</span>` : ''}${key}</div></div>`;
}

export function playerPage({ records, esc, infoTip, day, when, today, visible, canOpen, canReplay }) {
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

  // The last five games as bars, and where to be next.
  function now({ team, player, games }) {
    const last = games.slice(-5), peak = Math.max(1, ...last.map(row => row.points)), trend = pointsTrend(games);
    const next = nextGame(records, team.id, player.id, today(), visible);
    const words = trend && (Math.abs(trend.change) >= 1 ? `${trend.change > 0 ? 'Up' : 'Down'} ${Math.abs(trend.change).toFixed(1)} a game` : 'Steady');
    const form = last.length > 1 ? `<div class="player-form"><p><b>Points, last ${last.length} games</b>${words ? `<small>${words}<span> since ${esc(records.tours[trend.since]?.name || 'the last tournament')}</span></small>` : ''}</p>
      <div>${last.map(row => `<button type="button" data-act="playerGame" data-id="${esc(row.game.id)}" data-b="high" aria-label="${esc(`${row.points} points, ${versus(row)}, ${result(row)}`)}"><b>${row.points}</b><i style="--h:${(row.points / peak).toFixed(3)}"></i><small${row.outcome === 'W' ? ' class="won"' : ''}>${row.outcome === 'live' ? 'Live' : row.outcome}</small></button>`).join('')}</div></div>` : '';
    if (!next) return form && `<div class="player-now">${form}</div>`;
    const court = String(next.game.location || '').split(' · ').at(-1), open = canOpen(next.game), tag = open ? 'button' : 'div';
    return `<div class="player-now">${form}<${tag} class="player-next"${open ? ` type="button" data-act="gdOpen" data-id="${esc(next.game.id)}"` : ''}>${crest(next.opponent, teamName(next.opponent))}
      <span><small>${next.live ? '<i class="on-now" aria-hidden="true"></i>Playing now' : 'Next game'}</small><b>vs ${esc(teamName(next.opponent))}</b><small>${esc([next.live ? `${next.game.hs ?? 0}–${next.game.as ?? 0}` : when(next.game.when), court].filter(Boolean).join(' · '))}</small></span>${open ? icon('right') : ''}</${tag}></div>`;
  }

  function hero(data) {
    const { team, player, games } = data, ranks = teamRanks(records, team.id, player.id, games, visible);
    const total = totalOf(games), tournaments = new Set(games.map(row => row.game.tour)).size, numbered = isNumberOnly(player.name);
    const tiles = games.length ? [
      ...Object.keys(names).map(key => [names[key], average(total[key], games.length), `a game${ranks[key] ? `<em>${place(ranks[key])}</em>` : ''}`]),
      ...[['Field goals', fieldGoals(total)], ['3-pointers', total.byValue[3]], ['Free throws', total.byValue[1]]]
        .filter(([, shots]) => shots.attempts).map(([label, shots]) => [label, percent(shots), made(shots)]),
    ] : [];
    return `<section class="team-hero player-hero"><div class="team-band" style="${matchColors(team.id)}">${arenaMark(team.id)}
        <div class="team-dialog-head">${crest(team.id, team.name)}<div><h1 tabindex="-1">${esc(player.name)}</h1>
          <p><b>${esc(team.name)}</b>${games.length ? `<i> · </i><span>${count(games.length, 'game')}</span>${tournaments > 1 ? ` · <span>${count(tournaments, 'tournament')}</span>` : ''}` : ''}</p></div>
          ${numbered || player.number === '' || player.number == null ? '' : `<strong class="team-record"><span class="vh">Number </span><small aria-hidden="true">#</small>${esc(player.number)}</strong>`}</div></div>
      ${tiles.length ? `<dl class="team-stats">${tiles.map(([label, value, detail]) => `<div><dt>${label}</dt><dd>${value}</dd><small>${detail}</small></div>`).join('')}</dl>` : ''}${now(data)}</section>`;
  }

  // All games, then each one, latest first. A column beside the chart, and a strip to swipe on a phone.
  function gameList({ games, picked }) {
    if (games.length < 2) return '';
    const peak = Math.max(1, ...games.map(game => game.points));
    const row = (id, on, body, points, share) => `<li><button type="button" data-act="playerGame" data-id="${id}" data-b="list" aria-pressed="${on}">${body}<strong>${points}<span class="vh"> points</span></strong><i class="points" style="--w:${share.toFixed(3)}"></i></button></li>`;
    return `<div class="shot-games"><p aria-hidden="true"><span>Games</span><span>PTS</span></p><ul aria-label="Show shots from">${row('', !picked, `<i>${icon('games')}</i><span><b>All games</b><small>Average of ${games.length}</small></span>`, average(totalOf(games).points, games.length), totalOf(games).points / games.length / peak)}
      ${games.slice().reverse().map(game => row(esc(game.game.id), game === picked, `${crest(game.opponent, teamName(game.opponent))}<span><b>${esc(versus(game))}</b><small>${esc(result(game))} · ${esc(day(game.game.when))}</small></span>`, game.points, game.points / peak)).join('')}</ul></div>`;
  }

  // The season's shots, or one game's, in the view the person chose last.
  function shooting(data, chosen) {
    const { team, games, picked } = data, rows = picked ? [picked] : games, total = totalOf(rows);
    const lines = [['2-pointers', total.byValue[2]], ['3-pointers', total.byValue[3]], ['Free throws', total.byValue[1]]].filter(([, line]) => line.attempts);
    const picture = shotPicture({ rows, team: team.name, chosen, esc, action: 'playerShots', replay: canReplay });
    return `<section class="block player-shooting-block"><header class="block-head"><h2>Game by game</h2></header>
      <div class="card">${gameList(data)}<div class="shot-side"><div class="player-line">${Object.keys(names).map(name => `<span><b>${total[name]}</b> ${total[name] === 1 ? name.slice(0, -1) : name}</span>`).join('')}
          <small>${picked ? `${esc(result(picked))} · ${esc(day(picked.game.when))}` : `Total in ${count(games.length, 'game')}`}</small>${picked && canOpen(picked.game) ? `<button class="btn sm" type="button" data-act="gdOpen" data-id="${esc(picked.game.id)}">Open game${icon('right')}</button>` : ''}</div>
        ${lines.length ? `<div class="player-shot-grid${picture ? '' : ' plain'}">${picture}<ul class="player-splits">${lines.map(([label, line]) => `<li><span>${label}</span><b>${percent(line)}</b>
          <i aria-hidden="true"><i style="--w:${line.makes / line.attempts}"></i></i><small>${line.makes} of ${line.attempts} made</small></li>`).join('')}</ul></div>`
          : '<p class="muted">No shots recorded.</p>'}</div></div></section>`;
  }

  function highs({ games }) {
    const rows = games.length > 1 ? seasonHighs(games) : [];
    return rows.length ? `<section class="block player-highs"><header class="block-head"><h2>Season highs</h2></header>
      <ul class="rows card">${rows.map(({ key, value, game }) => `<li class="has-open"><button type="button" class="row-open" data-act="playerGame" data-id="${esc(game.game.id)}" data-b="high" aria-label="${esc(`${value} ${names[key].toLowerCase()}, ${versus(game)}`)}"></button>
        <strong>${value}</strong><span><span class="who-name">${names[key]}</span><span class="sub-line">${esc(versus(game))} · ${esc(day(game.game.when))}</span></span><span class="row-end">${crest(game.opponent, teamName(game.opponent))}</span></li>`).join('')}</ul></section>` : '';
  }

  function log({ games }) {
    const groups = new Map();
    for (const row of games.slice().reverse()) groups.set(row.game.tour, [...groups.get(row.game.tour) || [], row]);
    const cells = line => `<td><b>${line.points}</b></td><td>${line.rebounds}</td><td>${line.assists}</td><td class="wide">${made(fieldGoals(line))}</td><td class="wide">${made(line.byValue[3])}</td><td class="wide">${made(line.byValue[1])}</td>`;
    return `<details class="block player-log-block" data-keep-open><summary><h2>All stats</h2></summary>
      <div class="card"><table class="player-games" aria-label="Game log"><thead><tr><th scope="col">Opponent</th><th scope="col" aria-label="Points">PTS</th><th scope="col" aria-label="Rebounds">REB</th><th scope="col" aria-label="Assists">AST</th>
        <th scope="col" class="wide" aria-label="Field goals made and attempted">FG</th><th scope="col" class="wide" aria-label="Three-pointers made and attempted">3PT</th><th scope="col" class="wide" aria-label="Free throws made and attempted">FT</th></tr></thead>
        ${[...groups].map(([tour, rows]) => `<tbody><tr class="player-event"><th colspan="7" scope="rowgroup">${esc(records.tours[tour]?.name || 'Tournament')}</th></tr>${rows.map(row => {
          const open = canOpen(row.game);
          return `<tr${open ? ' class="opens"' : ''}><th scope="row"><span class="team-cell">${crest(row.opponent, teamName(row.opponent))}<span>${open ? `<button type="button" data-act="gdOpen" data-id="${esc(row.game.id)}">${esc(teamName(row.opponent))}</button>` : esc(teamName(row.opponent))}
            <small><b class="${row.outcome === 'W' ? 'team-win' : ''}">${esc(result(row))}</b> · ${esc(day(row.game.when))}</small></span></span></th>${cells(row)}</tr>`;
        }).join('')}</tbody>`).join('')}
        ${games.length > 1 ? `<tfoot><tr><th scope="row">Season total</th>${cells(totalOf(games))}</tr></tfoot>` : ''}</table>
        <p class="muted">Which games are included ${infoTip('Games are counted when at least one play is credited to this player. Other tournaments are included when the same player is on the roster of a team with the same name.', 'Which games are included')}</p></div></details>`;
  }

  function view(state) {
    const data = read(state);
    const back = `<div class="game-back"><button type="button" class="back" data-act="playerBack">${icon('right')}${esc(state.back || 'Team stats')}</button>${data?.seasons.length > 1
      ? `<label class="field inline">Season<select data-ctl="playerSeason">${data.seasons.map(year => `<option value="${year}"${year === data.year ? ' selected' : ''}>${seasonName(year)}</option>`).join('')}</select></label>` : ''}</div>`;
    if (!data) return `<div class="player-page" data-player-view="">${back}<section class="card empty"><h1 tabindex="-1">Player not found</h1><p>They may have been taken off the roster.</p></section></div>`;
    return `<div class="player-page" data-player-view="${esc(state.id)}">${back}${hero(data)}
      ${data.games.length ? `${shooting(data, state.view)}${highs(data)}${log(data)}`
        : '<section class="card empty"><h2>No stats yet</h2><p>They show up here once a game’s plays are recorded.</p></section>'}</div>`;
  }
  return { view, read };
}

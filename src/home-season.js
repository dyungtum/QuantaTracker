// Under the demo game on a visitor's Home: everything one game adds up to, for a player and a team, and then a whole season.
// One demo player is followed all the way through. Every number comes from the scorebook, like on the real pages.
import { arena, fly, homeCourt, wake } from './arena.js';
import { crest, matchColors } from './identity.js';
import { playerStats, rosterFor, scoringEvents } from './scoring.js';
import { fieldGoals, playerGames, totalOf } from './player-season.js';
import { shotPicture } from './player-page.js';
import { onChart, zoneMap } from './shot-map.js';
import { calm } from './motion.js';

const spans = { game: 'One game', season: 'Whole season' };
const lines = [['points', 'Points'], ['rebounds', 'Rebounds'], ['assists', 'Assists']];
const placed = rows => rows.flatMap(row => row.events.filter(event => event.type === 'shot' && event.spot && event.value > 1));
const isPlay = event => event.type === 'shot' || event.type === 'rebound' || event.type === 'assist';

// The player with the most to show: at least three finished games, each with shots on the floor.
export function seasonStory(records, visible) {
  let best = null;
  for (const team of Object.values(records.teams)) {
    if (!team.tour || !Object.values(records.games).some(game => (game.home === team.id || game.away === team.id) && visible(game))) continue;
    for (const { id } of rosterFor(team)) {
      const games = playerGames(records, team.id, id, visible), shots = placed(games).length;
      if (games.length < 3 || games.some(row => placed([row]).length < 5) || games.at(-1).team !== team.id || best?.shots >= shots) continue;
      best = { id, team, games, shots };
    }
  }
  if (!best) return null;
  const { team, games } = best, player = rosterFor(team).find(item => item.id === best.id);
  const mates = rosterFor(team).map(mate => ({ ...mate, games: playerGames(records, team.id, mate.id, visible) })).filter(mate => mate.games.length);
  const ours = games.map(row => ({ ...row, events: scoringEvents(row.game).filter(event => event.side === row.side && isPlay(event)) }));
  // The replay tile shows a make from straight on, tracked the whole way to the rim.
  const aside = event => Math.abs(event.spot.y - 25), away = event => Math.min(event.spot.x, 94 - event.spot.x);
  const film = Object.values(records.games).filter(game => records.tours[game.tour]?.sample).flatMap(scoringEvents)
    .filter(event => event.made && event.spot && away(event) > 16 && event.trace?.length > 1 && event.trace.at(-1)[3] < 10 && event.trace.every((point, i) => !i || point[0] - event.trace[i - 1][0] <= 85))
    .sort((a, b) => aside(a) - aside(b) || away(b) - away(a)).find(event => event.value > 1);
  return { player, team, games, ours, mates, film, opponent: id => records.teams[id]?.name || '' };
}

// Kept outside the page, so a redraw never turns it back or plays it again.
// The demo game above it is one game, so this opens on the season.
let span = 'season';
const arrived = new Set();

const num = (key, value, places = 0, unit = '') => `<span data-hz="${key}" data-value="${value}" data-places="${places}" data-unit="${unit}">${value.toFixed(places)}${unit}</span>`;
const rate = ({ makes, attempts }) => attempts ? makes / attempts : 0;
const bars = (key, line) => `<ul class="hz-bars">${[['Field goals', fieldGoals(line)], ['3-pointers', line.byValue[3]], ['Free throws', line.byValue[1]]].filter(([, shots]) => shots.attempts).map(([label, shots], i) =>
  `<li><span>${label}</span><b>${num(`${key}-rate-${i}`, Math.round(rate(shots) * 100), 0, '%')}</b><i aria-hidden="true"><i style="--w:${rate(shots).toFixed(3)}"></i></i></li>`).join('')}</ul>`;

export function homeSeason({ story, esc }) {
  const { player, team, games, ours, mates, film, opponent } = story, one = span === 'game', last = games.at(-1);
  const rows = one ? [last] : games, count = rows.length, places = one ? 0 : 1, total = totalOf(rows);
  const side = one ? [ours.at(-1)] : ours, club = playerStats(side.flatMap(row => row.events)), sum = key => side.reduce((all, row) => all + row[key], 0) / count;
  const won = games.filter(row => row.outcome === 'W').length, versus = `vs ${opponent(last.opponent)}`;
  const big = (key, line) => `<dl class="hz-numbers">${lines.map(([name, label]) => `<div><dt>${label}</dt><dd>${num(`${key}-${name}`, line[name] / count, places)}</dd></div>`).join('')}</dl>`;
  const peak = Math.max(...games.map(row => row.points));
  const box = mates.map(mate => {
    const own = one ? mate.games.filter(row => row.game.id === last.game.id) : mate.games, line = totalOf(own);
    return own.length ? { mate, values: lines.map(([name]) => line[name] / own.length) } : null;
  }).filter(Boolean).sort((a, b) => b.values[0] - a.values[0]).slice(0, 5);
  return `<section class="home-season" aria-labelledby="season-title"><header><div><h2 id="season-title"><span>Every player.</span> <span>Every team.</span> <span>All season.</span></h2><p>Each game on its own, and how it all adds up. Demo stats.</p></div>
      <div class="seg" role="group" aria-label="Show stats for">${Object.entries(spans).map(([id, label]) => `<button type="button" data-act="homeSpan" data-id="${id}" aria-pressed="${id === span}">${label}</button>`).join('')}</div></header>
    <div class="hz-grid">
      <section class="hz-player" data-panel="player"><div class="hz-who"><h3>Player stats</h3>
          <div class="hz-name">${crest(team.id, team.name)}<p><b>${esc(player.name)}</b><small>${one ? esc(versus) : `Average of ${count} games`}</small></p></div>${big('player', total)}${bars('player', total)}</div>
        <div class="hz-map"><h3>Heat map</h3>${shotPicture({ rows, team: team.name, chosen: 'heat', esc, plain: true })}</div></section>
      <section class="card hz-team" data-panel="team" style="${matchColors(team.id)}"><h3>Team stats</h3>
        <div class="hz-name">${crest(team.id, team.name)}<p><b>${esc(team.name)}</b><small>${one ? `${last.outcome === 'W' ? 'Beat' : 'Played'} ${esc(opponent(last.opponent))}` : `${won}–${games.length - won} this season`}</small></p></div>
        <dl class="hz-score"><div><dt>Points</dt><dd>${num('team-own', sum('own'), places)}</dd></div><div><dt>Allowed</dt><dd>${num('team-against', sum('against'), places)}</dd></div></dl>
        ${bars('team', club)}
        <dl class="hz-small">${lines.slice(1).map(([name, label]) => `<div><dt>${label}</dt><dd>${num(`team-${name}`, club[name] / count, places)}</dd></div>`).join('')}</dl></section>
      <div class="hz-tiles">
        <section class="card" data-panel="box"><h3>${one ? 'Box score' : 'Team averages'}</h3><table class="hz-box"><thead><tr><th scope="col"><span class="vh">Player</span></th><th scope="col" aria-label="Points">PTS</th><th scope="col" aria-label="Rebounds">REB</th><th scope="col" aria-label="Assists">AST</th></tr></thead>
          <tbody>${box.map(({ mate, values }) => `<tr${mate.id === player.id ? ' class="on"' : ''}><th scope="row">${esc(mate.name)}</th>${values.map((value, i) => `<td>${num(`box-${mate.number}-${i}`, value, places)}</td>`).join('')}</tr>`).join('')}</tbody></table></section>
        <section class="card" data-panel="trend"><h3>Game by game</h3><ul class="hz-trend">${games.slice(-6).map(row => `<li${!one || row === last ? ' class="on"' : ''}><b>${row.points}</b><i style="--h:${(row.points / peak).toFixed(3)}"></i>${crest(row.opponent, opponent(row.opponent))}<span class="vh">points ${esc(`vs ${opponent(row.opponent)}`)}</span></li>`).join('')}</ul></section>
        <section class="card" data-panel="zones"><h3>Shooting zones</h3>${zoneMap(rows.flatMap(row => row.events.filter(event => event.type === 'shot').map(event => onChart({ ...event, side: 'home', basket: event.basket || (event.spot?.x > 47 ? 'right' : 'left') }))))}</section>
        ${film ? `<section class="card hz-film" data-panel="film"><h3>3D shot replay</h3>${arena({ kind: 'half', court: film.court || homeCourt, latest: film, name: 'A tracked shot on its way into the basket' }).replace('<svg', '<svg preserveAspectRatio="xMidYMid slice"')}</section>` : ''}
      </div></div></section>`;
}

const ease = t => 1 - (1 - t) ** 3;
// Numbers run from where they were to where they are, bars grow and the heat map fills in from its hottest spot.
function run(panel, was) {
  if (calm()) return;
  const nodes = [...panel.querySelectorAll('[data-hz]')].map(node => ({ node, from: was?.get(node.dataset.hz) ?? 0, to: Number(node.dataset.value), places: Number(node.dataset.places), unit: node.dataset.unit }))
    .filter(({ from, to }) => from !== to), began = performance.now(), turn = panel._turn = (panel._turn || 0) + 1;
  (function step(now) {
    if (!panel.isConnected || panel._turn !== turn) return;
    const t = Math.min(1, Math.max(0, now - began) / 650);
    for (const { node, from, to, places, unit } of nodes) node.textContent = (from + (to - from) * ease(t)).toFixed(places) + unit;
    if (t < 1) requestAnimationFrame(step);
  })(began);
  if (!was) for (const bar of panel.querySelectorAll('.hz-bars i > i')) bar.animate([{ width: 0 }, {}], { duration: 650, easing: 'cubic-bezier(.2,.75,.25,1)' });
  if (!was) panel.querySelectorAll('.hz-trend i').forEach((bar, i) => bar.animate([{ height: 0 }, {}], { duration: 420, delay: i * 70, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'backwards' }));
  for (const cell of panel.querySelectorAll('.shot-heat path')) cell.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: (1 - Number(cell.style.getPropertyValue('--n'))) * 480, fill: 'backwards' });
  panel.querySelectorAll('.shot-zone').forEach((zone, i) => zone.animate([{ opacity: .15 }, { opacity: 1 }], { duration: 300, delay: i * 40, fill: 'backwards' }));
}
let watcher = null, watched = null;
// Called after every draw. Each panel plays once, the first time it is seen.
export function playHomeSeason(root, story) {
  if (!root) { watcher?.disconnect(); watched = null; return; }
  if (watched === root || typeof IntersectionObserver === 'undefined') return;
  watched = root;
  watcher?.disconnect();
  watcher = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      const name = target.dataset.panel;
      watcher.unobserve(target);
      if (arrived.has(name)) continue;
      arrived.add(name);
      run(target);
      if (name === 'film' && story.film && !calm()) fly(wake(target.querySelector('.arena'), story.film.court || homeCourt), story.film);
    }
  }, { threshold: .2 });
  for (const panel of root.querySelectorAll('[data-panel]')) if (!arrived.has(panel.dataset.panel)) watcher.observe(panel);
}
// One game or the season. `draw` puts the new numbers on the page, and they then run from the old ones.
export function showSpan(next, root, draw) {
  if (!spans[next] || next === span) return;
  const was = new Map([...root.querySelectorAll('[data-hz]')].map(node => [node.dataset.hz, Number(node.dataset.value)]));
  span = next;
  draw();
  for (const panel of document.querySelectorAll('.home-season [data-panel]')) if (panel.dataset.panel !== 'film') { arrived.add(panel.dataset.panel); run(panel, was); }
}

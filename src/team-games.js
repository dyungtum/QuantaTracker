// One team's Games page: what it's playing now or next, its whole season, and where it stands in the tournament it's in.
// Nothing here looks anything up. `games` are this team's, oldest first, and each one already says who it's against.
import { arenaMark, crest, icon } from './identity.js';

const letters = { W: 'Won', L: 'Lost', T: 'Tied' };

// { id, when, untimed, live, over, outcome, own, against, opponent, place, event, period, open }
export function teamGames({ team, games, colors, edit, tour, standings, esc, day, words, clock }) {
  const played = games.filter(game => game.outcome), record = ['W', 'L', 'T'].map(key => played.filter(game => game.outcome === key).length), form = played.slice(-5);
  const live = games.find(game => game.live), coming = games.filter(game => !game.live && !game.over), next = live || coming[0], last = played.at(-1);
  const time = game => game.untimed || !game.when ? 'Time TBD' : clock(game.when), open = (game, label, cls) => game.open ? `<button type="button" class="${cls}" data-act="gdOpen" data-id="${esc(game.id)}">${label}</button>` : '';
  const main = live || next || last, [near, date] = main ? words((main.when || '').slice(0, 10)) : [];
  const now = !main ? '<p class="tg-none">No games yet. They show up here once they’re scheduled.</p>'
    : `<p class="tg-state">${live ? `<i class="live-dot"></i>Live${live.period ? ` <span>${esc(live.period)}</span>` : ''}` : main.over ? 'Last game' : 'Next game'}</p>
      <ol>${[[team, main.own, true], [main.opponent, main.against]].map(([who, score]) => `<li${!live && main.over && score < Math.max(main.own, main.against) ? ' class="lost"' : ''}>${crest(who.id, who.name)}<b>${esc(who.name)}</b>${score == null ? '' : `<strong>${score}</strong>`}</li>`).join('')}</ol>
      <p>${live || main.over ? '' : `<b>${esc([near, date].filter(Boolean).join(', '))} · ${esc(time(main))}</b>`}${esc([main.event, main.place].filter(Boolean).join(' · '))}</p>${open(main, live ? 'Follow the game' : 'Open game', live ? 'pri' : 'btn')}`;
  const row = game => {
    const ended = Boolean(game.outcome), [one] = words((game.when || '').slice(0, 10));
    return `<li class="${game.live ? 'on' : ended ? 'over' : ''}${game.open ? ' has-open' : ''}">${game.open ? `<button type="button" class="row-open" data-act="gdOpen" data-id="${esc(game.id)}" aria-label="Open the game against ${esc(game.opponent.name)}, ${esc(day(game.when))}"></button>` : ''}
      <time>${esc(/^(Yesterday|Today|Tomorrow)$/.test(one) ? one : day(game.when))}</time>${crest(game.opponent.id, game.opponent.name)}
      <span><span class="who-name">${esc(game.opponent.name)}</span><span class="sub-line">${esc([game.event, game.place].filter(Boolean).join(' · '))}</span></span>
      <span class="row-end">${game.live ? `<span class="tg-live"><i class="live-dot"></i>Live</span><strong>${game.own}–${game.against}</strong>` : ended ? `<b class="tg-out ${game.outcome}" aria-label="${letters[game.outcome]}">${game.outcome}</b><strong>${game.own}–${game.against}</strong>` : `<strong class="tg-time">${game.over ? 'Played' : esc(time(game))}</strong>`}</span></li>`;
  };
  const list = (title, rows) => rows.length ? `<h3>${title}</h3><ul class="rows">${rows.map(row).join('')}</ul>` : '';
  const results = games.filter(game => game.over).reverse();
  return `<section class="tg-hero" style="${colors}" aria-label="${esc(team.name)}"><div class="tg-team">${arenaMark(team.id)}${crest(team.id, team.name)}<div><h2>${esc(team.name)}</h2>
        ${played.length ? `<p><strong>${record[0]}–${record[1]}${record[2] ? `–${record[2]}` : ''}</strong> this season</p><ul class="tg-form" aria-label="Last ${form.length} games, oldest first">${form.map(game => `<li class="${game.outcome}">${game.outcome}</li>`).join('')}</ul>` : ''}</div></div>
      <div class="tg-now${live ? ' live' : ''}">${now}</div></section>
    <div class="tg-cols${tour ? '' : ' one'}"><section class="block"><header class="block-head"><h2>Season schedule</h2>${edit ? `<button type="button" class="ghost see-all" data-act="seasonOpen" data-id="${esc(edit)}">Edit schedule${icon('right')}</button>` : ''}</header><div class="card tg-season">${list('Coming up', [...live ? [live] : [], ...coming]) + list('Results', results) || '<p class="muted">No games yet.</p>'}</div></section>
      ${tour ? `<section class="block"><header class="block-head"><h2>${esc(tour.name)}</h2><button type="button" class="ghost see-all" data-act="tOpen" data-id="${esc(tour.id)}">Open${icon('right')}<span class="vh"> ${esc(tour.name)}</span></button></header>
        <div class="card tg-tour">${standings ? `<table aria-label="${esc(standings.title)}"><thead><tr><th scope="col">${esc(standings.title)}</th><th scope="col" aria-label="Wins">W</th><th scope="col" aria-label="Losses">L</th></tr></thead><tbody>${standings.rows.map((line, i) => `<tr${line.id === standings.own ? ' class="on"' : ''}><th scope="row"><i>${i + 1}</i>${crest(line.id, line.name)}<span>${esc(line.name)}</span></th><td>${line.w}</td><td>${line.l}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Standings show up here once pools are set.</p>'}</div></section>` : ''}</div>`;
}

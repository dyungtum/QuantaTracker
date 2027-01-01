// Moving games on the Courts view of a schedule. A director drags a game, or chooses it and then a spot. Every open
// spot shows whether the game fits there: good, allowed with a warning, or blocked, and why.
//
// This file draws and listens. The rules come from `check`, and saving goes through `move` and `swap`, so a drag can
// never do anything the Move game form can't.
const near = 5, edge = 60;

export function scheduleGrid({ esc, icon, hm, toMin, fromMin, current, movable, check, move, swap, title, wholeDay, toast, announce, calm, changed = () => {} }) {
  // held: the game being moved. pointer: where it is while it's dragged. Without a pointer, the person taps a spot.
  // mode: 'any' takes a spot or a swap, 'move' only a spot, 'swap' only another game. A drag always takes either.
  let held = null, mode = 'any', pointer = null, ghost = null, over = null, frame = 0, mute = false, waiting = 0;
  const board = () => document.querySelector('#main #court-board');
  const cards = () => [...board()?.querySelectorAll('.cb-g[data-id]') || []];
  const words = { fits: 'Fits here', tight: 'Allowed, with a warning', shut: 'Can’t play here' };

  function clear() {
    for (const node of document.querySelectorAll('.spot, .spot-bar')) node.remove();
    for (const card of document.querySelectorAll('.cb-g')) { card.classList.remove('moving', 'shares-team', 'swap-fits', 'swap-tight', 'swap-shut', 'over'); }
    document.documentElement.classList.remove('moving-game');
    over = null;
  }

  // Every start time on this day that a game could take, on every court shown.
  function spots(event, game) {
    const grid = board(), { day, from, scale } = grid.dataset, length = +event.gameLen || 50, step = length + (+event.buffer || 0);
    const { start, end } = wholeDay(event, day), list = [];
    for (const column of grid.querySelectorAll('.cb-col')) {
      const taken = [...column.querySelectorAll('.cb-g')].filter(card => card.dataset.id !== game.id).map(card => +card.dataset.at);
      const own = game.when?.startsWith(day) && game.location === column.dataset.court ? toMin(game.when.slice(11)) : null;
      if (!column.dataset.court) continue;
      for (let at = toMin(start); at + length <= toMin(end); at += step) {
        if (at === own || taken.some(other => Math.abs(other - at) < length)) continue;
        const place = { when: `${day}T${fromMin(at)}`, location: column.dataset.court };
        list.push({ column, at, place, top: (at - from) * scale + 2, height: length * scale - 4, ...check(event, game, place) });
      }
    }
    // The closest good spots to where it was. A game with no time yet starts from the top of the day.
    const home = game.when ? Math.abs(Date.parse(game.when.slice(0, 10)) - Date.parse(day)) ? toMin(start) : toMin(game.when.slice(11)) : toMin(start);
    list.filter(spot => spot.state === 'fits').sort((a, b) => Math.abs(a.at - home) - Math.abs(b.at - home)).slice(0, 2).forEach(spot => { spot.best = true; });
    return list;
  }

  function draw() {
    clear();
    if (!held) return;
    const found = current(held);
    if (!found || !movable(found.event, found.game)) return stop();
    const { event, game } = found, grid = board();
    document.documentElement.classList.add('moving-game');
    if (grid) {
      const teams = [game.home, game.away].filter(Boolean);
      for (const card of cards()) {
        if (card.dataset.id === game.id) { card.classList.add('moving'); continue; }
        const other = current(card.dataset.id)?.game;
        if (!other) continue;
        card.classList.toggle('shares-team', teams.some(team => team === other.home || team === other.away));
        if (mode === 'move') continue;
        const trade = game.when && movable(event, other) ? check(event, game, { when: other.when, location: other.location }, other) : { state: 'shut', why: game.when ? 'This game has started, so it can’t trade places.' : 'There’s a game here already.' };
        card.classList.add(`swap-${trade.state}`);
        card.dataset.why = trade.why || '';
      }
      if (mode !== 'swap') for (const spot of spots(event, game)) {
        const node = document.createElement('button');
        node.type = 'button';
        node.className = `spot ${spot.state}${spot.best ? ' best' : ''}`;
        node.style.cssText = `top:${spot.top}px;height:${spot.height}px`;
        Object.assign(node.dataset, { when: spot.place.when, court: spot.place.location, state: spot.state, why: spot.why || '' });
        const time = hm(fromMin(spot.at));
        node.innerHTML = `<b>${spot.state === 'fits' ? icon('plus') : spot.state === 'tight' ? '<em aria-hidden="true">⚠</em>' : ''}${esc(time)}${spot.best ? '<i>Best</i>' : ''}</b>${spot.why ? `<span>${esc(spot.short || spot.why)}</span>` : ''}`;
        node.setAttribute('aria-label', `${time}, ${spot.place.location}. ${words[spot.state]}${spot.best ? ', best spot' : ''}.${spot.why ? ` ${spot.why}` : ''}`);
        if (spot.state === 'shut') { node.tabIndex = -1; node.setAttribute('aria-disabled', 'true'); }
        spot.column.append(node);
      }
    }
    const bar = document.createElement('div');
    bar.className = 'spot-bar';
    bar.innerHTML = `<div><b>${esc(title(game))}</b><span data-spot-note>${pointer ? 'Drop it on an open spot, or on a game to swap.' : grid ? mode === 'swap' ? 'Choose the game to trade places with.' : mode === 'move' ? 'Choose an open spot.' : 'Choose an open spot, or a game to swap with.' : 'There are no courts to show on this day.'}</span></div><button type="button" class="btn" data-spot-cancel>Cancel</button>`;
    document.body.append(bar);
  }

  function hover(target) {
    if (target === over) return;
    over?.classList.remove('over');
    over = target;
    over?.classList.add('over');
    const note = document.querySelector('[data-spot-note]');
    if (!note) return;
    const swapping = over?.matches('.cb-g'), state = !over ? '' : swapping ? ['fits', 'tight', 'shut'].find(name => over.classList.contains(`swap-${name}`)) : over.dataset.state;
    note.className = state || '';
    note.textContent = !over ? pointer ? 'Drop it on an open spot, or on a game to swap.' : mode === 'swap' ? 'Choose the game to trade places with.' : 'Choose an open spot.' : over.dataset.why || (swapping ? 'These two games can trade places.' : 'Both teams are free and rested.');
  }
  const under = (x, y) => document.elementFromPoint(x, y)?.closest('.spot, .cb-g:not(.moving)[data-id]') || null;

  async function drop(target) {
    const id = held, blocked = target?.matches('.spot.shut, .cb-g.swap-shut'), why = target?.dataset.why;
    if (blocked) {
      // While tapping, stay put so another spot can be chosen.
      if (pointer) { stop(); toast(why || 'That spot doesn’t work.'); }
      else { hover(target); announce(why || 'That spot doesn’t work.'); }
      return;
    }
    stop();
    if (!target) return;
    if (target.matches('.spot')) await move(id, { when: target.dataset.when, location: target.dataset.court });
    else await swap(id, target.dataset.id);
  }

  function stop() {
    held = pointer = null; mode = 'any';
    ghost?.remove(); ghost = null;
    cancelAnimationFrame(frame); clearTimeout(waiting); waiting = 0;
    clear();
    changed();
  }
  function cancel() {
    const id = held, dragging = pointer;
    stop();
    if (!dragging) { document.querySelector(`#main [data-id="${CSS.escape(id)}"]`)?.focus(); announce('Move canceled.'); }
  }

  // Close to an edge, the page or the board follows the game.
  function follow() {
    if (!pointer) return;
    const { x, y } = pointer, grid = board(), pull = (at, size) => at < edge ? (at - edge) / 5 : at > size - edge ? (at - size + edge) / 5 : 0;
    scrollBy(0, pull(y, innerHeight - (document.querySelector('.spot-bar')?.offsetHeight || 0)));
    if (grid) { const box = grid.getBoundingClientRect(); if (y > box.top && y < box.bottom) grid.scrollLeft += pull(x - box.left, box.width); }
    ghost.style.translate = `${x - pointer.dx}px ${y - pointer.dy}px`;
    hover(under(x, y));
    // Rest on another day to open it.
    const day = document.elementFromPoint(x, y)?.closest('.schedule-dates button[aria-pressed=false]');
    if (day && !waiting) waiting = setTimeout(() => { waiting = 0; if (pointer) document.elementFromPoint(pointer.x, pointer.y)?.closest('.schedule-dates button')?.click(); }, 450);
    if (!day && waiting) { clearTimeout(waiting); waiting = 0; }
    frame = requestAnimationFrame(follow);
  }

  addEventListener('pointerdown', event => {
    const card = event.target.closest?.('#court-board .cb-g[data-id], .unplaced-games li[data-id]');
    if (!card || held || event.button || event.pointerType !== 'mouse' || event.target.closest('.unplaced-games button')) return;
    const found = current(card.dataset.id);
    if (!found || !board() || !movable(found.event, found.game)) return;
    const box = card.getBoundingClientRect(), from = { x: event.clientX, y: event.clientY };
    const moved = next => {
      if (!pointer) {
        if (Math.hypot(next.clientX - from.x, next.clientY - from.y) < near) return;
        getSelection()?.removeAllRanges();
        held = found.game.id; mode = 'any';
        const width = Math.min(box.width, 260);
        ghost = card.cloneNode(true);
        ghost.removeAttribute('id'); ghost.removeAttribute('data-act'); ghost.removeAttribute('data-id');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.className = `${card.className} spot-ghost${calm() ? '' : ' lifted'}`;
        ghost.style.cssText = `--dc:${card.style.getPropertyValue('--dc')};width:${width}px;height:${box.height}px`;
        pointer = { x: next.clientX, y: next.clientY, dx: Math.min(from.x - box.left, width - 12), dy: from.y - box.top };
        document.body.append(ghost);
        draw();
        follow();
      }
      pointer.x = next.clientX; pointer.y = next.clientY;
      next.preventDefault();
    };
    const done = async next => {
      removeEventListener('pointermove', moved); removeEventListener('pointerup', done); removeEventListener('pointercancel', done);
      if (!pointer) return;
      // The click that ends a drag must not open the game.
      mute = true; setTimeout(() => { mute = false; });
      if (next.type === 'pointercancel') return stop();
      await drop(under(next.clientX, next.clientY));
    };
    addEventListener('pointermove', moved); addEventListener('pointerup', done); addEventListener('pointercancel', done);
  });
  addEventListener('dragstart', event => { if (pointer) event.preventDefault(); });
  addEventListener('click', event => {
    if (mute) { event.preventDefault(); event.stopPropagation(); return; }
    if (!held || pointer) return;
    if (event.target.closest('[data-spot-cancel]')) { event.preventDefault(); event.stopPropagation(); return cancel(); }
    const target = event.target.closest('.spot, #court-board .cb-g[data-id]');
    if (!target) return;
    // Moving, and another game was clicked: pick that one up instead.
    if (mode === 'move' && target.matches('.cb-g:not(.moving)')) return stop();
    event.preventDefault(); event.stopPropagation();
    if (target.matches('.moving')) return cancel();
    drop(target);
  }, true);
  const choice = event => event.target.closest?.(mode === 'move' ? '.spot' : '.spot, #court-board .cb-g[data-id]:not(.moving)') || null;
  for (const kind of ['pointerover', 'focusin']) addEventListener(kind, event => { if (held && !pointer) hover(choice(event)); });
  addEventListener('keydown', event => { if (held && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); } }, true);

  return {
    hold(id) { held = id; mode = 'any'; pointer = null; },
    // Choose a spot by tapping or with the keyboard.
    pick(id, wanted = 'any') {
      held = id; mode = wanted; pointer = null;
      draw();
      changed();
      if (mode === 'swap') return announce(`Choose the game to trade places with ${title(current(id)?.game || {})}.`);
      const first = document.querySelector('.spot.best') || document.querySelector('.spot.fits, .spot.tight');
      first?.scrollIntoView({ block: mode === 'move' ? 'nearest' : 'center', inline: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
      first?.focus({ preventScroll: true });
      const fits = document.querySelectorAll('.spot.fits').length;
      announce(`Moving ${title(current(id)?.game || {})}. ${fits} open ${fits === 1 ? 'spot fits' : 'spots fit'} the rules.`);
    },
    get moving() { return held; },
    clear,
    // After a redraw: put the spots back, or stop if the schedule is no longer on screen.
    refresh() { if (!held) return; if (!board() && !document.querySelector('[data-tour-schedule]')) stop(); else draw(); },
    stop,
  };
}

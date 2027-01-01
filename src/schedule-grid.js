// Moving games on the Courts view of a schedule. A director drags a game to an open spot, or onto another game to trade
// places. On a touch screen, pressing and holding picks it up. Every spot shows whether the game fits there, and why not.
//
// This file draws and listens. The rules come from `check`, and saving goes through `move` and `swap`, so a drag can
// never do anything the edit form can't.
const near = 5, edge = 60, holdFor = 300;

export function scheduleGrid({ esc, icon, hm, toMin, fromMin, current, movable, check, move, swap, title, wholeDay, toast, calm }) {
  // held: the game being dragged. pointer: where it is.
  let held = null, pointer = null, ghost = null, over = null, frame = 0, mute = 0, waiting = 0;
  const board = () => document.querySelector('#main #court-board');
  const cards = () => [...board()?.querySelectorAll('.cb-g[data-id]') || []];
  const hint = 'Drop it on an open spot, or on a game to swap.';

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
        const trade = game.when && movable(event, other) ? check(event, game, { when: other.when, location: other.location }, other) : { state: 'shut', why: game.when ? 'This game has started, so it can’t trade places.' : 'There’s a game here already.' };
        card.classList.add(`swap-${trade.state}`);
        card.dataset.why = trade.why || '';
      }
      for (const spot of spots(event, game)) {
        const node = document.createElement('div');
        node.className = `spot ${spot.state}${spot.best ? ' best' : ''}`;
        node.style.cssText = `top:${spot.top}px;height:${spot.height}px`;
        Object.assign(node.dataset, { when: spot.place.when, court: spot.place.location, state: spot.state, why: spot.why || '' });
        const time = hm(fromMin(spot.at));
        node.innerHTML = `<b>${spot.state === 'fits' ? icon('plus') : spot.state === 'tight' ? '<em aria-hidden="true">⚠</em>' : ''}${esc(time)}${spot.best ? '<i>Best</i>' : ''}</b>${spot.why ? `<span>${esc(spot.short || spot.why)}</span>` : ''}`;
        spot.column.append(node);
      }
    }
    const bar = document.createElement('div');
    bar.className = 'spot-bar';
    bar.innerHTML = `<div><b>${esc(title(game))}</b><span data-spot-note>${grid ? hint : 'There are no courts to show on this day.'}</span></div>`;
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
    note.textContent = !over ? hint : over.dataset.why || (swapping ? 'These two games can trade places.' : 'Both teams are free and rested.');
  }
  const under = (x, y) => document.elementFromPoint(x, y)?.closest('.spot, .cb-g:not(.moving)[data-id]') || null;

  async function drop(target) {
    const id = held, blocked = target?.matches('.spot.shut, .cb-g.swap-shut'), why = target?.dataset.why;
    stop();
    if (blocked) return toast(why || 'That spot doesn’t work.');
    if (!target) return;
    if (target.matches('.spot')) await move(id, { when: target.dataset.when, location: target.dataset.court });
    else await swap(id, target.dataset.id);
  }

  function stop() {
    held = pointer = null;
    ghost?.remove(); ghost = null;
    cancelAnimationFrame(frame); clearTimeout(waiting); waiting = 0;
    clear();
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
    mute = 0;
    const card = event.target.closest?.('#court-board .cb-g[data-id], .unplaced-games li[data-id]');
    if (!card || held || event.button || !event.isPrimary || event.target.closest('.cb-edit, .unplaced-games button')) return;
    const found = current(card.dataset.id);
    if (!found || !board() || !movable(found.event, found.game)) return;
    const box = card.getBoundingClientRect(), from = { x: event.clientX, y: event.clientY }, touch = event.pointerType === 'touch';
    const lift = () => {
      getSelection()?.removeAllRanges();
      held = found.game.id;
      const width = Math.min(box.width, 260);
      ghost = card.cloneNode(true);
      for (const name of ['id', 'data-act', 'data-id']) ghost.removeAttribute(name);
      ghost.setAttribute('aria-hidden', 'true');
      ghost.className = `${card.className} spot-ghost${calm() ? '' : ' lifted'}`;
      ghost.style.cssText = `--dc:${card.style.getPropertyValue('--dc')};width:${width}px;height:${box.height}px`;
      pointer = { ...from, dx: Math.min(from.x - box.left, width - 12), dy: from.y - box.top };
      document.body.append(ghost);
      draw();
      follow();
    };
    // A finger that moves right away is scrolling. One that rests picks the game up.
    const resting = touch ? setTimeout(lift, holdFor) : 0;
    const moved = next => {
      if (next.pointerId !== event.pointerId) return;
      if (!pointer) {
        if (Math.hypot(next.clientX - from.x, next.clientY - from.y) < (touch ? 10 : near)) return;
        if (touch) return end();
        lift();
      }
      pointer.x = next.clientX; pointer.y = next.clientY;
      next.preventDefault();
    };
    const end = () => { clearTimeout(resting); removeEventListener('pointermove', moved); removeEventListener('pointerup', done); removeEventListener('pointercancel', done); };
    const done = async next => {
      if (next.pointerId !== event.pointerId) return;
      end();
      if (!pointer) return;
      // The click that ends a drag must not open the game.
      mute = performance.now() + (touch ? 400 : 30);
      if (next.type === 'pointercancel') return stop();
      await drop(under(next.clientX, next.clientY));
    };
    addEventListener('pointermove', moved); addEventListener('pointerup', done); addEventListener('pointercancel', done);
  });
  addEventListener('dragstart', event => { if (pointer) event.preventDefault(); });
  // A long press would open the phone's own menu.
  addEventListener('contextmenu', event => { if (event.target.closest?.('#court-board .cb-g[data-id], .unplaced-games li[data-id]') && (pointer || event.pointerType === 'touch')) event.preventDefault(); });
  addEventListener('click', event => { if (performance.now() < mute) { event.preventDefault(); event.stopPropagation(); } }, true);
  addEventListener('keydown', event => { if (held && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stop(); } }, true);
  // The page must not scroll under a finger that is carrying a game.
  const still = event => { if (pointer && event.cancelable) event.preventDefault(); };

  return {
    get moving() { return held; },
    clear,
    // After a redraw: put the spots back, or stop if the schedule is no longer on screen.
    refresh() {
      for (const list of document.querySelectorAll('#court-board, .unplaced-games ol')) for (const node of [list, ...list.querySelectorAll('[data-id]')]) node.addEventListener('touchmove', still, { passive: false });
      if (!held) return;
      if (!board() && !document.querySelector('[data-tour-schedule]')) stop(); else draw();
    },
    stop,
  };
}

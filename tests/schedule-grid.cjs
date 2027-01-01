// Moving games on the schedule: drag, swap, warnings, blocked spots, another day, the edit form, touch and Undo.
// node tests/schedule-grid.cjs, with the static demo on port 3000. Everything stays in a throwaway browser.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.QUANTATRACKER_TEST_URL || 'http://127.0.0.1:3000/';

(async () => {
  const browser = await chromium.launch();
  const open = async (width, query, options = {}) => {
    const page = await browser.newPage({ viewport: { width, height: width > 500 ? 1500 : 850 }, serviceWorkers: 'block', ...options });
    page.setDefaultTimeout(6000);
    page.errors = [];
    page.on('pageerror', error => page.errors.push(error.message));
    await page.goto(base + query);
    await page.locator('#main h1').waitFor();
    return page;
  };
  const places = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.cb-g')].map(card => [card.dataset.id, `${card.closest('.cb-col').dataset.court} ${card.dataset.at}`])));
  const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }); };
  const drag = async (page, from, to, hold) => {
    const a = await from.boundingBox();
    await page.mouse.move(a.x + 40, a.y + 24); await page.mouse.down(); await page.mouse.move(a.x + 52, a.y + 34, { steps: 3 });
    await page.locator('.spot-ghost').waitFor();
    const b = await (typeof to === 'function' ? await to() : to).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await page.waitForTimeout(80);
    if (hold) await hold();
    await page.mouse.up();
  };
  // A broken rule asks first. Either way it ends with the message.
  const agree = async (page, message) => {
    const ask = page.locator('#modal').getByRole('button', { name: /anyway$/ }), said = page.locator('#toast').getByText(message);
    await ask.or(said).first().waitFor();
    if (await ask.isVisible()) await ask.click();
    await said.waitFor();
  };
  const idle = page => page.waitForFunction(() => !document.querySelector('.spot, .spot-bar, .spot-ghost, .moving-game'));
  const river = '?event=demo-river-city&signin=organizer&tab=board';

  // A draft on a computer.
  {
    const page = await open(1280, river);
    await page.click('[data-act=tBuild][data-b=random]');
    await page.locator('.cb-g').first().waitFor();
    const before = await places(page), card = page.locator('.cb-g').nth(2), id = await card.getAttribute('data-id');
    // Nothing overlaps an existing game, and every spot that isn't fine says why.
    await drag(page, card, () => page.locator('.spot.shut').first(), async () => {
      const spots = await page.evaluate(() => [...document.querySelectorAll('.spot')].map(spot => [spot.dataset.state, spot.dataset.why]));
      assert.ok(spots.length > 2);
      assert.ok(spots.every(([, why]) => why.length < 90), 'reasons stay short');
      assert.ok((await page.locator('.spot').allInnerTexts()).every(text => text.length < 12), 'no sentences on the spots');
      assert.ok(spots.every(([state, why]) => (state === 'fits') === !why), 'a reason for every spot that breaks a rule');
      assert.match(await page.locator('[data-spot-note]').innerText(), /already playing|^(Court|Coach|Out of|Can’t)/);
      await shot(page, 'shut');
    });
    await idle(page);
    assert.deepEqual(await places(page), before, 'a blocked spot changes nothing');
    assert.equal(await page.locator('#modal').isVisible(), false, 'letting go of a drag does not open the game');

    // A broken rule asks first.
    await drag(page, page.locator(`.cb-g[data-id="${id}"]`), () => page.locator('.spot.tight').first(), async () => { assert.match(await page.locator('[data-spot-note]').innerText(), /^[^:]+: .*(short rest|in a row)/); await shot(page, 'tight'); });
    await page.waitForTimeout(process.env.SHOT ? 500 : 0);
    await shot(page, 'ask');
    await page.getByRole('button', { name: 'Move anyway' }).click();
    await page.getByText('Game moved.').waitFor();
    assert.notEqual((await places(page))[id], before[id]);
    await page.click('#toast .toast-undo');
    await page.waitForFunction(([key, was]) => { const now = document.querySelector(`.cb-g[data-id="${key}"]`); return `${now?.closest('.cb-col').dataset.court} ${now?.dataset.at}` === was; }, [id, before[id]]);

    // Dropping a game on another trades their places.
    let other;
    await drag(page, page.locator(`.cb-g[data-id="${id}"]`), async () => {
      other = await page.locator('.cb-g:is(.swap-fits, .swap-tight)').first().getAttribute('data-id');
      return page.locator(`.cb-g[data-id="${other}"]`).boundingBox().then(box => ({ boundingBox: () => box }));
    }, () => shot(page, 'swap'));
    await agree(page, 'Games swapped.');
    await page.waitForFunction(([key, was]) => `${document.querySelector(`.cb-g[data-id="${key}"]`)?.closest('.cb-col').dataset.court} ${document.querySelector(`.cb-g[data-id="${key}"]`)?.dataset.at}` === was, [id, before[other]]);
    const after = await places(page);
    assert.deepEqual([after[id], after[other]], [before[other], before[id]]);

    // Undo and Redo, with the buttons and the keyboard. A new change clears Redo.
    const undo = page.getByRole('button', { name: 'Undo', exact: true }).and(page.locator('[data-act=tStep]')), redo = page.getByRole('button', { name: 'Redo', exact: true });
    const at = wanted => page.waitForFunction(all => { const now = {}; for (const card of document.querySelectorAll('.cb-g')) now[card.dataset.id] = `${card.closest('.cb-col').dataset.court} ${card.dataset.at}`; return JSON.stringify(now, Object.keys(now).sort()) === JSON.stringify(all, Object.keys(all).sort()); }, wanted);
    assert.equal(await redo.isDisabled(), true);
    await undo.click(); await at(before);
    await redo.click(); await at(after);
    await page.keyboard.press('Control+z'); await at(before);
    assert.equal(await undo.isDisabled(), true, 'nothing left to undo');
    await page.keyboard.press('Control+Shift+z'); await at(after);

    // Escape puts a dragged game back.
    const box = await page.locator(`.cb-g[data-id="${id}"]`).boundingBox();
    await page.mouse.move(box.x + 30, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 90, box.y + 80, { steps: 4 });
    await page.locator('.spot-ghost').waitFor();
    await page.keyboard.press('Escape');
    await idle(page);
    await page.mouse.move(box.x + 120, box.y + 130, { steps: 4 });
    assert.equal(await page.locator('.spot-ghost').count(), 0, 'it stays put while the button is still down');
    await page.mouse.up();
    assert.deepEqual(await places(page), after);

    // A click does nothing by itself. The pencil in the corner opens one form for everything else.
    const game = key => page.locator(`.cb-g[data-id="${key}"]`), pencil = key => game(key).getByRole('button', { name: /^Edit / });
    assert.equal(await page.locator('.draft-tools, .spot-bar').count(), 0, 'no side panel');
    await page.waitForTimeout(100);
    await game(id).click({ position: { x: 20, y: 30 } });
    assert.equal(await page.locator('#modal').isVisible(), false);
    await page.mouse.move(2, 2);
    await page.waitForFunction(key => getComputedStyle(document.querySelector(`.cb-g[data-id="${key}"] .cb-edit`)).opacity === '0', id);
    await game(id).hover();
    await page.waitForFunction(key => getComputedStyle(document.querySelector(`.cb-g[data-id="${key}"] .cb-edit`)).opacity === '1', id);
    await shot(page, 'pencil');
    await pencil(id).click();
    const form = page.locator('#modal #f');
    await page.waitForTimeout(process.env.SHOT ? 500 : 0);
    await shot(page, 'edit');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(100);
    assert.deepEqual(await places(page), after, 'undo waits while a form is open');
    await form.locator('[name=time]').fill('03:13');
    await form.getByRole('button', { name: 'Save' }).click();
    await form.locator('#ferr').getByText(/hours|open/i).waitFor();
    assert.equal(await form.locator('[name=time]').inputValue(), '03:13', 'what was typed stays');
    await form.locator('[name=away]').selectOption(await form.locator('[name=home]').inputValue());
    await form.getByRole('button', { name: 'Save' }).click();
    await form.locator('#ferr').getByText('Choose two different teams.').waitFor();
    await form.getByRole('button', { name: 'Cancel' }).click();
    // Changing who plays keeps the time and court.
    const where = (await places(page))[id];
    await pencil(id).click();
    const wanted = await form.locator('[name=away]').evaluate(select => [...select.options].map(option => option.value).find(value => value !== select.value && value !== select.form.home.value));
    await form.locator('[name=away]').selectOption(wanted);
    await form.getByRole('button', { name: 'Save' }).click();
    const ask = page.locator('#modal').getByRole('button', { name: /anyway$/ }), said = page.locator('#toast').getByText('Game updated.');
    await ask.or(said).or(form.locator('#ferr:not(:empty)')).first().waitFor();
    if (await ask.isVisible()) await ask.click();
    if (await form.isVisible()) await form.getByRole('button', { name: 'Cancel' }).click(); else await said.waitFor();
    assert.equal((await places(page))[id], where);

    // Remove puts it in the row above the courts. The keyboard can do all of this.
    await pencil(id).focus();
    await page.keyboard.press('Enter');
    await form.getByRole('button', { name: 'Remove' }).click();
    await page.locator('.schedule-draft .unplaced-games li').waitFor();
    assert.equal(await game(id).count(), 0);
    // From the list of games that need a time, straight onto the schedule.
    await drag(page, page.locator('.unplaced-games li').first(), () => page.locator('.spot:not(.shut)').first(), () => shot(page, 'tray'));
    await agree(page, 'Game placed.');
    await page.locator('.unplaced-games').waitFor({ state: 'detached' });
    assert.deepEqual(page.errors, []);
    await page.close();
  }

  // An empty schedule still shows its courts, so the first game has somewhere to go.
  {
    const page = await open(1280, river);
    await page.click('[data-act=tBuild][data-b=manual]');
    await page.locator('#court-board').waitFor();
    await drag(page, page.locator('.unplaced-games li').first(), () => page.locator('.spot.fits').first(), () => shot(page, 'empty'));
    await page.getByText('Game placed.').waitFor();
    assert.equal(await page.locator('.cb-g').count(), 1);
    assert.deepEqual(page.errors, []);
    await page.close();
  }

  // A published schedule: another day, and a game that has been played stays put.
  {
    const page = await open(1280, '?event=demo-hoops-classic&signin=organizer&tab=board');
    await page.locator('#court-board').waitFor();
    const days = page.locator('.schedule-dates button');
    const final = page.locator('.cb-g:has(.w)').first();
    if (await final.count()) {
      const box = await final.boundingBox();
      await page.mouse.move(box.x + 30, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 90, box.y + 90, { steps: 4 });
      assert.equal(await page.locator('.spot-ghost').count(), 0, 'a finished game can’t be dragged');
      await page.mouse.move(box.x + 30, box.y + 20); await page.mouse.up();
      if (await page.locator('#modal').isVisible()) await page.keyboard.press('Escape');
    }
    const id = await page.evaluate(() => [...document.querySelectorAll('.cb-g')].map(card => card.dataset.id).find(key => key === 'demo-b-1' || key === 'demo-b-3'));
    if (id && await days.count() > 1) {
      const card = page.locator(`.cb-g[data-id="${id}"]`), box = await card.boundingBox();
      await page.mouse.move(box.x + 40, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 70, box.y + 50, { steps: 4 });
      if (await page.locator('.spot-ghost').count()) {
        const day = page.locator('.schedule-dates button[aria-pressed=false]').first(), name = await day.innerText(), target = await day.boundingBox();
        await page.mouse.move(target.x + 20, target.y + 15, { steps: 6 });
        await page.locator('.schedule-dates button[aria-pressed=true]', { hasText: name }).waitFor();
        await page.locator('.spot').first().waitFor();
        await page.keyboard.press('Escape');
      }
      await page.mouse.up();
      await idle(page);
    }
    assert.deepEqual(page.errors, []);
    await page.close();
  }

  // The game being dragged rocks a little, and stays still with reduced motion.
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await open(1280, river, { reducedMotion });
    await page.click('[data-act=tBuild][data-b=random]');
    const card = page.locator('#court-board .cb-g').first();
    await drag(page, card, card, async () => {
      const tilt = () => page.locator('.spot-ghost').evaluate(node => getComputedStyle(node).rotate);
      const seen = new Set();
      for (let i = 0; i < 8; i++) { seen.add(await tilt()); await page.waitForTimeout(60); }
      if (reducedMotion === 'reduce') assert.deepEqual([...seen], ['none']);
      else { assert.ok(seen.size > 3, 'it rocks'); assert.ok([...seen].every(value => Math.abs(parseFloat(value) || 0) <= 1.3), 'only a little'); }
    });
    assert.deepEqual(page.errors, []);
    await page.close();
  }

  // A phone: the pencil always shows, a quick swipe scrolls, and holding a game picks it up.
  {
    const page = await open(390, river, { hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await page.click('[data-act=tBuild][data-b=random]');
    await page.locator('#court-board .cb-g').first().waitFor();
    const touch = await page.context().newCDPSession(page);
    const finger = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const card = page.locator('.cb-g').nth(2), id = await card.getAttribute('data-id');
    assert.equal(await card.locator('.cb-edit').evaluate(node => getComputedStyle(node).opacity), '1');
    await page.evaluate(() => document.querySelector('.cb-g').scrollIntoView({ block: 'start' }));
    await page.evaluate(() => scrollBy(0, -160));
    await page.waitForTimeout(300);
    const before = await places(page), y0 = await page.evaluate(() => scrollY);
    let box = await card.boundingBox();
    await finger('touchStart', box.x + 30, box.y + 30);
    for (let i = 1; i < 8; i++) await finger('touchMove', box.x + 30, box.y + 30 - i * 15);
    await finger('touchEnd');
    await page.waitForTimeout(400);
    assert.ok(await page.evaluate(() => scrollY) > y0, 'a swipe still scrolls');
    assert.deepEqual(await places(page), before);

    box = await card.boundingBox();
    await finger('touchStart', box.x + 30, box.y + 30);
    await page.locator('.spot-ghost').waitFor();
    await page.locator('.spot').first().waitFor({ state: 'attached' });
    await page.waitForTimeout(100);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page does not scroll sideways');
    const goal = await page.evaluate(() => { for (const spot of document.querySelectorAll('.spot:not(.shut)')) { const b = spot.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2; if (x > 70 && x < innerWidth - 70 && y > 140 && y < innerHeight - 180) return { x, y }; } return null; });
    assert.ok(goal, 'an open spot is on screen');
    const still = await page.evaluate(() => scrollY);
    for (let i = 1; i <= 8; i++) await finger('touchMove', box.x + 30 + (goal.x - box.x - 30) * i / 8, box.y + 30 + (goal.y - box.y - 30) * i / 8);
    await page.waitForTimeout(120);
    await shot(page, 'phone');
    assert.equal(await page.evaluate(() => scrollY), still, 'the page stays put under the finger');
    await finger('touchEnd');
    await agree(page, 'Game moved.');
    await idle(page);
    assert.notEqual((await places(page))[id], before[id]);
    await page.locator('.cb-g .cb-edit').first().tap();
    await page.locator('#modal').getByRole('heading', { name: 'Edit game' }).waitFor();
    await page.waitForTimeout(process.env.SHOT ? 500 : 0);
    await shot(page, 'phone-edit');
    assert.deepEqual(page.errors, []);
    await page.close();
  }
  await browser.close();
  console.log('Passed moving games on the schedule');
})().catch(error => { console.error(error); process.exit(1); });

// A coach types a roster once, enters a tournament with it, and changes it in one place.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.QUANTATRACKER_TEST_URL || process.env.FIELDHOUSE_TEST_URL || 'http://127.0.0.1:3000/';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

(async () => {
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const open = async query => { await page.goto(new URL(query, base).href); await page.locator('#main h1').first().waitFor({ state: 'attached' }); };
    const dialog = page.locator('.sheet').last(), names = () => page.locator('#main .coach-roster span').allInnerTexts();
    const saved = async () => { await dialog.locator('#f .pri').click(); await page.locator('#modal').waitFor({ state: 'hidden' }); };

    await open('?signin=coach&screen=teams');
    assert.equal((await names()).length, 4);
    await page.click('[data-act=squadEdit]');
    await dialog.locator('[data-roster-add]').click();
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '3\tRiver Stone\n5\tKai Moreno');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    assert.equal(await dialog.locator('.team-roster-player').count(), 6, 'the empty row is used first');
    // Add player sits under the last player and stays in view.
    const [last, button, foot] = await Promise.all(['.team-roster-player >> nth=-1', '[data-roster-add]', '.schedule-builder-actions'].map(part => dialog.locator(part).boundingBox()));
    assert.ok(button.y >= last.y + last.height && button.y + button.height <= foot.y + 1);
    // Only digits fit in a jersey box, typed or pasted.
    const jersey = dialog.locator('[data-jersey]').last();
    for (const [typed, kept] of [['a1 b-2c3', '12'], ['# !', ''], ['00', '00'], ['5', '5']]) {
      await jersey.fill('');
      await jersey.pressSequentially(typed);
      assert.equal(await jersey.inputValue(), kept);
    }
    await jersey.fill('# 5');
    assert.equal(await jersey.inputValue(), '5');
    await saved();
    assert.deepEqual((await names()).slice(0, 3), ['Lennon Cole', 'River Stone', 'Kai Moreno'], 'in jersey order');

    await open('?signin=coach&event=demo-hoops-classic&tab=teams');
    assert.equal((await names()).length, 6, 'the tournament follows the saved roster');

    await open('?signin=coach&event=demo-river-city');
    await page.locator('[data-act=tRegister]').first().click();
    assert.equal(await dialog.locator('[name=name]').inputValue(), 'Cedar Wolves');
    assert.match(await dialog.locator('.roster-summary').innerText(), /#5 Kai Moreno/);
    await dialog.locator('#f .pri').click();
    await dialog.getByRole('heading', { name: /You’re registered/ }).waitFor();
    await open('?signin=coach&event=demo-river-city&tab=teams');
    assert.equal((await names()).length, 6);

    // A guest player for one tournament stays out of the others.
    await page.click('[data-act=tEditTeam]');
    await dialog.locator('[data-roster-add]').click();
    await page.keyboard.type('Guest Player');
    await dialog.locator('[name=keepRoster]').uncheck();
    await saved();
    assert.equal((await names()).length, 7);
    await open('?signin=coach&screen=teams');
    assert.equal((await names()).length, 6);
    // A later change reaches both tournaments and leaves the guest where they are.
    await page.click('[data-act=squadEdit]');
    await dialog.locator('.team-roster-player', { has: page.locator('input[value="Kai Moreno"]') }).getByRole('button').click();
    await saved();
    await open('?signin=coach&event=demo-river-city&tab=teams');
    const players = await names();
    assert.ok(players.includes('Guest Player') && !players.includes('Kai Moreno'));

    // Other people don't get the page or the names.
    await open('?signin=guest&screen=teams');
    assert.equal(await page.locator('.squad').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`Passed a coach’s rosters at ${width}px`);
    await page.context().close();
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });

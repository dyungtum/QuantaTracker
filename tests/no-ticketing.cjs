// While ticketing is put away, nobody sees it: every kind of account, every tournament page, every menu and old link.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.QUANTATRACKER_TEST_URL || 'http://127.0.0.1:3000/';
const words = /ticket|admission|check-in at the door|door check-in|box office/i;

(async () => {
  const browser = await chromium.launch();
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' });
    const errors = [];
    let seen = 0;
    page.on('pageerror', error => errors.push(error.message));
    // The words on the page, plus the names only a screen reader hears.
    const clean = async where => {
      const found = await page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('[aria-label],[title],[placeholder]')].map(node => `${node.ariaLabel || ''} ${node.title || ''} ${node.placeholder || ''}`)].join('\n'));
      const line = found.split('\n').find(text => words.test(text));
      assert.equal(line, undefined, where);
      seen++;
    };
    const open = async query => { await page.goto(base + query); await page.locator('#main h1').first().waitFor({ state: 'attached' }); };

    await open('');
    await clean('home, signed out');
    await page.locator('.top [data-act=switchRole], .top [data-act=signIn], .top .gd-account-button').first().click();
    await clean('sign in');
    for (const who of ['organizer', 'scorekeeper', 'coach', 'parent', 'guest']) {
      for (const screen of ['', '&screen=tournaments']) {
        await open(`?signin=${who}${screen}`);
        await clean(`${who} ${screen || 'home'}`);
      }
      await page.locator('.top [data-act=switchRole], .top .gd-account-button').first().click();
      await clean(`${who} account menu`);
      for (const event of ['demo-hoops-classic', 'demo-river-city']) {
        // The last three are links from before. They fall back to a normal page.
        for (const tab of ['info', 'board', 'divs', 'stats', 'teams', 'tickets', 'door', 'mytix']) {
          await open(`?event=${event}&signin=${who}&tab=${tab}`);
          assert.equal(await page.locator('[data-tab=tickets],[data-tab=door],[data-tab=mytix],[data-act=tBuy]').count(), 0);
          await clean(`${who} ${event} ${tab}`);
          const menu = page.locator('.tour-heading [data-menu]');
          if (tab === 'info' && await menu.count()) { await menu.first().click(); await clean(`${who} ${event} menu`); }
        }
      }
    }
    assert.deepEqual(errors, []);
    console.log(`Passed ${seen} screens without ticketing at ${width}px`);
    await page.close();
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });

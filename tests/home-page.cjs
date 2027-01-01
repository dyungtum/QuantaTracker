// The top of Home: a visitor, an organizer, a coach and a parent, on a phone and a computer. Needs the site on port 3000.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.QUANTATRACKER_TEST_URL || 'http://127.0.0.1:3000/';

(async () => {
  const browser = await chromium.launch();
  for (const [width, height] of [[360, 780], [768, 1024], [1024, 768], [1440, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' }), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() === 404) errors.push(`missing ${response.url()}`); });
    const open = async query => { await page.goto(base + query); await page.locator('.home-hero').waitFor(); };
    const fits = async where => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${where} fits at ${width}px`);
    const hero = page.locator('.home-hero');

    await open('');
    assert.match(await hero.locator('h2').innerText(), /Every shot,\s*tracked\./);
    assert.match(await hero.locator('.home-hero-chip').innerText(), /22[\s\S]*20/);
    assert.ok(await hero.locator('.ar-shot').count() > 10, 'the court shows the game’s own shots');
    assert.equal(await hero.locator('.ar-flight .ar-arc').count() > 0, true, 'and the newest tracked one');
    assert.ok(await page.locator('.poster').count() >= 2);
    assert.equal(await page.locator('.poster').first().locator('.event-crests > *').count(), 8, 'a tournament shows its teams');
    await fits('a visitor’s Home');

    await open('?signin=organizer');
    assert.equal(await hero.locator('[data-score=home]').innerText(), '22');
    await hero.getByRole('button', { name: 'Keep score' }).waitFor();
    // Long names wrap beside the score and stay off the court.
    await hero.locator('.tile-team b').evaluateAll(names => names.forEach(name => { name.textContent = 'Minneapolis Northside Lakers Elite 16U Black'; }));
    await fits('long team names');
    if (width >= 900) assert.ok(await page.evaluate(() => Math.max(...[...document.querySelectorAll('.home-hero-teams strong')].map(node => node.getBoundingClientRect().right)) < document.querySelector('.home-court').getBoundingClientRect().left + 40), 'the score stays off the court');

    await open('?signin=coach');
    assert.match(await hero.innerText(), /next game[\s\S]*9:00 AM/i);
    assert.equal(await hero.locator('.ar-shot').count(), 0, 'no shots are made up before a game');
    await fits('a coach’s Home');
    await open('?signin=parent');
    await hero.getByRole('button', { name: 'Follow the game' }).click();
    await page.locator('#game-scoreboard').waitFor();
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('Passed Home for a visitor, an organizer, a coach and a parent');
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });

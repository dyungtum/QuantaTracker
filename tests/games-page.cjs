// The Games page for a visitor, a fan who follows a team, a coach, a parent and an organizer. Needs the site on port 3000.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.QUANTATRACKER_TEST_URL || 'http://127.0.0.1:3000/';

(async () => {
  const browser = await chromium.launch();
  for (const [width, height] of [[360, 780], [820, 1000], [1440, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' }), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const games = async query => { await page.goto(base + query); await page.locator('#nav [data-id=games]').click(); await page.locator('[data-games]').waitFor(); };
    const fits = async where => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${where} fits at ${width}px`);
    const hero = page.locator('.tg-hero'), season = page.locator('.tg-season'), whose = page.locator('.games-whose [aria-pressed=true]');

    // A visitor sees what following a team is like, with the demo team.
    await games('');
    assert.equal(await whose.innerText(), 'Lakeside Lightning');
    assert.match(await hero.innerText(), /5–1 this season[\s\S]*Live[\s\S]*22[\s\S]*20/);
    assert.match(await season.innerText(), /Coming up[\s\S]*Summit Select[\s\S]*Metro Waves[\s\S]*Results[\s\S]*Riverbend Rush[\s\S]*62–55/);
    assert.match(await page.locator('.tg-tour .on').innerText(), /Lakeside Lightning\s*1\s*0/);
    assert.match(await page.locator('.games-demo').innerText(), /Demo team/);
    await fits('the demo team’s page');
    await hero.getByRole('button', { name: 'Follow the game' }).click();
    await page.locator('#game-scoreboard').waitFor();

    // Following a real choice replaces the demo team, and unfollowing brings it back.
    await games('');
    await page.locator('.games-demo button').click();
    await page.locator('.follow-dialog').getByRole('button', { name: 'Follow Cedar Wolves' }).click();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.games-whose [aria-pressed=true]')?.textContent === 'Cedar Wolves');
    assert.equal(await page.locator('.games-demo').count(), 0, 'no demo label on their own team');
    assert.match(await hero.innerText(), /Next game[\s\S]*Oakwood Rockets[\s\S]*9:00 AM/);
    await page.locator('.games-whose [data-id=all]').click();
    await page.locator('[data-games=next] .group-live').waitFor();
    await page.evaluate(() => localStorage.clear());

    await games('?signin=coach');
    assert.match(await season.innerText(), /Oakwood Rockets[\s\S]*Maple Grove Bears[\s\S]*Results[\s\S]*Northside Falcons/, 'tournament games and the coach’s own season are one list');
    await page.getByRole('button', { name: 'Edit schedule' }).click();
    await page.locator('.season-heading').waitFor();

    await games('?signin=parent');
    assert.deepEqual(await page.locator('.games-whose button').allInnerTexts(), ['Lakeside Lightning', 'Southport Sharks', 'My tournaments']);
    await page.locator('.games-whose button').nth(1).click();
    assert.match(await hero.innerText(), /Southport Sharks/i);
    await fits('a parent’s page');

    await games('?signin=organizer');
    await page.locator('[data-games=next]').waitFor();
    assert.equal(await page.locator('.games-whose').count(), 0, 'an organizer sees every game');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('Passed Games for a visitor, a fan, a coach, a parent and an organizer');
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });

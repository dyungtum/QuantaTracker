// A director uploads the file Exposure Events makes, gets a tournament, and uploads it again after a change.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.QUANTATRACKER_TEST_URL || 'http://127.0.0.1:3000/';
const day = (() => { const date = new Date(Date.now() + 9 * 864e5); return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`; })();
const listed = (teams, late = '9:00 AM') => ['GameId,Type,Date,Time,Location,Division,Away,Home,AwayScore,HomeScore,StreamingType,StreamingUrl,Label,Status,Note',
  ...[['701', '8:00 AM', 0, 1], ['702', late, 1, 2]].map(([id, time, away, home]) => [id, 'Pool A', day, time, 'Lincoln High (1)', '16U', teams[away], teams[home], '', '', '', '', '', '', ''].map(cell => `"${cell}"`).join(','))].join('\r\n');
const teams = ['Lake Hawks', 'Minneapolis Elite Black', 'Bay Bears'];
const grid = `Test Tournament\n"","Lincoln High"\n"","1"\n"","${day}"\n"8:00 AM","A1 vs. A2\n16U"\n`;

(async () => {
  const browser = await chromium.launch();
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const add = (name, text) => page.locator('[data-import-file=schedule]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
    const main = () => page.locator('#main').innerText(), heading = name => page.getByRole('heading', { name, level: 1 }).waitFor();

    await page.goto(base + '?signin=organizer&screen=import');
    await page.getByRole('button', { name: 'Exposure Events' }).click();
    await heading('Drop in your schedule');
    assert.match(await main(), /Scores[\s\S]*Export[\s\S]*Default/);
    await add('test-tournament-games_1.csv', grid);
    await page.getByRole('alert').getByText(/grids.*Default/).waitFor();
    await add('test-tournament-game.csv', listed(Array(3).fill('(Apply Credit)')));
    await heading('So close. The team names are hidden.');
    assert.match(await main(), /2 games found/i);
    assert.equal(await page.locator('.import-found .tile').count(), 2, 'what the file did have is on the page');
    assert.equal(await page.locator('[data-import-form=save]').count(), 0);
    assert.equal(await page.locator('[data-column]').count(), 0, 'nobody is asked about columns');

    await add('spring-classic-game.csv', listed(teams));
    await heading('Spring Classic');
    assert.equal(await page.locator('[data-column]').count(), 0);
    assert.equal(await page.locator('[data-detail=name]').inputValue(), 'Spring Classic');
    await page.locator('[data-detail=name]').fill('Spring Fling');
    await page.locator('.import-band').getByText('Spring Fling').waitFor();
    await page.locator('[data-detail=name]').fill('Spring Classic');

    assert.match(await main(), /Lincoln High · Court 1/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // A file can't say how ties are broken, so it's asked once.
    await page.locator('[data-import-form=save] .pri').click();
    await page.getByText('Choose what decides a tie.').waitFor();
    await page.locator('[name=ties][value=h2h]').check();
    await page.getByText('Choose what decides a tie.').waitFor({ state: 'detached' });
    assert.equal(await page.locator('[name=ties][value=h2h]').isChecked(), true);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-ties-${width}.png`, fullPage: true });
    await page.locator('[data-import-form=save] .pri').click();
    await heading('Spring Classic is in');
    assert.match(await main(), /What’s next[\s\S]*Update schedule/);
    await page.getByRole('button', { name: 'Open tournament' }).click();

    await page.locator('#main [data-menu]').first().click();
    await page.locator('[data-act=tImport]:visible').first().click();
    await heading('Drop in the latest schedule');
    await add('spring-classic-game (1).csv', listed(teams, '2:00 PM'));
    await page.getByText('Ready to update').waitFor();
    assert.match(await main(), /1 game moved[\s\S]*1 game the same/);
    assert.equal(await page.locator('[name=ties][value=h2h]').isChecked(), true, 'the answer is kept');
    await page.locator('[data-import-form=save] .pri').click();
    await page.getByText('Tournament updated.').waitFor();

    // Its card on the Tournaments page shows the first game, not an empty space.
    await page.locator('nav').getByText('Tournaments', { exact: true }).locator('visible=true').first().click();
    const card = page.locator('.tcard', { hasText: 'Spring Classic' });
    assert.match(await card.innerText(), /Schedule ready[\s\S]*First game[\s\S]*Lake Hawks/);

    // Hidden names don't stop an import. They fill in with a later export.
    await page.goto(base + '?signin=organizer&screen=import');
    await page.getByRole('button', { name: 'Exposure Events' }).click();
    const elsewhere = text => text.replaceAll('Lincoln High', 'Roosevelt High').replace(/"70(\d)"/g, '"80$1"');
    await add('winter-open-game.csv', elsewhere(listed(Array(3).fill('(Apply Credit)'))));
    await heading('So close. The team names are hidden.');
    await page.locator('.import-file').getByText('winter-open-game.csv').waitFor();
    await page.getByRole('button', { name: 'Continue without names' }).click();
    await heading('Winter Open');
    await page.locator('[data-import-form=save] .pri').click();
    await heading('Winter Open is in');
    await page.getByRole('button', { name: 'Open tournament' }).click();
    await page.locator('#main [data-menu]').first().click();
    await page.locator('[data-act=tImport]:visible').first().click();
    await add('winter-open-game (1).csv', elsewhere(listed(teams)));
    await page.locator('.import-hoop.shot').waitFor();
    await page.getByText('Ready to update').waitFor();
    assert.doesNotMatch(await main(), /\d+ games? (new|removed)/);
    if (await page.locator('[name=ties]').first().isVisible()) await page.locator('[name=ties][value=h2h]').check();
    await page.locator('[data-import-form=save] .pri').click();
    await page.getByText('Tournament updated.').waitFor();
    assert.match(await main(), /Lake Hawks/);

    // A spreadsheet that names its columns oddly is still read. Only a real gap is asked about.
    const sheet = async (text, wanted) => {
      await page.goto(base + '?signin=organizer&screen=import');
      await page.getByRole('button', { name: 'Any other system' }).click();
      await add('mine.csv', text);
      await heading(wanted);
    };
    await sheet(`When we play,Tip,Squad one,Squad two\n${day},9:00 AM,Hawks,Bears\n${day},10:00 AM,Bears,Owls\n${day},11:00 AM,Owls,Hawks`, 'Your tournament');
    assert.match(await main(), /Hawks[\s\S]*Bears/);
    await sheet(`Date,Home,Host city\n${day},Hawks,Eagan\n${day},Bears,Edina`, 'One quick question');
    assert.equal(await page.locator('[data-column]').count(), 1);
    // Connected with keys: the games come in, and "Check again" picks up the names once credits are applied.
    let named = false, published = false;
    const side = (id, name) => ({ id, name: named ? name : '(Apply Credit)', pool: 'A', score: null });
    await page.route('**/connect/exposure', route => route.fulfill({ json: route.request().postDataJSON().action === 'events' ? { events: [{ id: 30, name: 'Key Classic', start: day, end: day, city: 'Eagan' }] } :
      { event: { id: 30, name: 'Key Classic', city: 'Eagan', start: day }, published, teams: [], standings: [{ ids: [1], name: named ? 'Lake Hawks' : '', place: '2nd' }, { ids: [2], name: named ? 'Bay Bears' : '', place: '1st' }], games: !published ? [] : [{ id: 901, date: day, time: '9:00 AM', divisionId: 1, division: '16U', venue: 'Key Gym', court: '1', bracket: '', home: { ...side(1, 'Lake Hawks'), score: 50 }, away: { ...side(2, 'Bay Bears'), score: 40 } }] } }));
    await page.goto(base + '?signin=organizer&screen=import');
    await page.getByRole('button', { name: 'Exposure Events' }).click();
    await page.getByText('Connect with keys instead').click();
    await page.locator('[data-key=key]').fill('abcd1234');
    await page.locator('[data-key=secret]').fill('abcd1234');
    await page.getByRole('button', { name: 'Find my tournaments' }).click();
    await page.getByRole('button', { name: 'Key Classic' }).click();
    await heading('Exposure is holding back the games');
    assert.match(await main(), /isn’t published/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-hold-${width}.png` });
    await page.getByRole('button', { name: 'Upload the file instead' }).click();
    await heading('Drop in your schedule');
    await page.getByText('Connect with keys instead').click();
    await page.getByRole('button', { name: 'Find my tournaments' }).click();
    await page.getByRole('button', { name: 'Key Classic' }).click();
    await heading('Exposure is holding back the games');
    published = true;
    await page.getByRole('button', { name: 'Check again' }).click();
    await heading('So close. The team names are hidden.');
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${width}.png` });
    named = true;
    await page.getByRole('button', { name: 'Check again' }).click();
    await heading('Key Classic');
    assert.match(await main(), /in the order Exposure Events gives them/);
    assert.doesNotMatch(await main(), /What decides a tie/);
    await page.locator('[data-import-form=save] .pri').click();
    await heading('Key Classic is in');
    assert.match(await main(), /Lake Hawks/);
    // Exposure put the Bay Bears first, so they stay first here, whatever our own sums say.
    await page.getByRole('button', { name: 'Open tournament' }).click();
    await page.getByRole('tab', { name: /Pools|Standings/ }).click();
    await page.locator('.pool table').waitFor();
    assert.match(await page.locator('.pool table').innerText(), /Bay Bears[\s\S]*Lake Hawks/);
    assert.match(await main(), /Same order as Exposure Events/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-order-${width}.png` });
    assert.deepEqual(errors, []);
    console.log(`Passed importing from Exposure Events at ${width}px`);
    await page.close();
  }
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });

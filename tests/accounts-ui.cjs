// A real account, with a stand-in for AWS: two devices share one roster, and nobody else sees it.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.QUANTATRACKER_TEST_URL || 'http://127.0.0.1:3000/';
const rows = { accounts: {}, teams: {}, games: {} };
const answer = (who, call, value) => {
  if (call === 'loadAccount') return rows.accounts[who] || null;
  if (call === 'saveAccount') return void (rows.accounts[who] = value);
  if (call === 'loadTeams') return Object.fromEntries(Object.entries(rows.teams).filter(([, team]) => team.coach === who));
  if (call === 'deleteTeam') return void delete rows.teams[value];
  if (call === 'loadGames') return Object.fromEntries(Object.entries(rows.games).filter(([, game]) => game.coach === who));
  if (call === 'addGames') return void value.forEach(game => { rows.games[game.id] = game; });
  if (call === 'changeGame') return void (rows.games[value.id] = value);
  if (call === 'deleteGame') return void delete rows.games[value];
  const saved = rows.teams[value.id];
  assert.equal(value.revision || 0, saved?.revision || 0, 'an older copy never replaces a newer one');
  return rows.teams[value.id] = { ...value, coach: who, revision: (saved?.revision || 0) + 1 };
};
const fake = who => `export const available=true,ready=Promise.resolve(),unreachable=()=>false,user=()=>({id:'${who}',email:'${who}@example.com'}),signInUrl=()=>'/',signOut=async()=>{};
  const call=(name,value)=>window.aws(name,value);
  export const loadAccount=()=>call('loadAccount'),saveAccount=v=>call('saveAccount',v),loadTeams=()=>call('loadTeams'),saveTeam=v=>call('saveTeam',v),deleteTeam=v=>call('deleteTeam',v),loadGames=()=>call('loadGames'),addGames=v=>call('addGames',v),changeGame=v=>call('changeGame',v),deleteGame=v=>call('deleteGame',v),loadInvites=async()=>({}),loadMembers=async()=>[],loadPlayers=async()=>[];`;

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const device = async (who, width) => {
    const page = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' });
    page.on('pageerror', error => errors.push(error.message));
    await page.exposeFunction('aws', (call, value) => answer(who, call, value));
    await page.route('**/src/cloud.js', route => route.fulfill({ contentType: 'text/javascript', body: fake(who) }));
    return page;
  };
  const save = async page => { await page.locator('#f .pri').click(); await page.locator('#modal').waitFor({ state: 'hidden' }); };
  const names = page => page.locator('#main .coach-roster span').allInnerTexts();
  const add = async (page, name) => { await page.click('[data-roster-add]'); await page.locator('[data-player-name]').last().fill(name); };

  const laptop = await device('ann', 1280);
  await laptop.goto(base + '?account=1');
  await laptop.getByRole('heading', { name: 'Welcome to QuantaTracker' }).waitFor();
  assert.equal(new URL(laptop.url()).searchParams.has('account'), false);
  await laptop.fill('[name=name]', 'Ann Lee');
  await laptop.check('[name=kind][value=coach]');
  await save(laptop);
  await laptop.getByRole('heading', { name: 'My teams' }).waitFor();
  await laptop.click('[data-act=squadNew]');
  await laptop.fill('[name=name]', 'Lake Hawks');
  await add(laptop, 'River Stone');
  await save(laptop);
  assert.deepEqual(await names(laptop), ['River Stone']);

  const phone = await device('ann', 390);
  await phone.goto(base + '?screen=teams');
  await phone.locator('.squad').waitFor();
  await laptop.click('[data-act=squadEdit]');
  await phone.click('[data-act=squadEdit]');
  await add(phone, 'From Phone');
  await save(phone);
  await add(laptop, 'From Laptop');
  await save(laptop);
  assert.deepEqual((await names(laptop)).sort(), ['From Laptop', 'From Phone', 'River Stone'], 'both changes are kept');

  // Home holds this coach's own games, and none of the sample ones.
  await laptop.goto(base);
  await laptop.getByRole('heading', { name: 'No upcoming games' }).waitFor();
  assert.equal(await laptop.locator('.lead-game').count(), 0);
  assert.doesNotMatch(await laptop.locator('#main').innerText(), /Up next|Latest scores|Cedar Wolves/);

  await laptop.goto(base + '?event=demo-river-city');
  await laptop.locator('[data-act=tRegister]').first().click();
  assert.equal(await laptop.locator('[name=name]').inputValue(), 'Lake Hawks');

  const other = await device('ben', 1280);
  await other.goto(base + '?account=1');
  await other.fill('[name=name]', 'Ben Fox');
  await other.check('[name=kind][value=coach]');
  await save(other);
  await other.getByRole('heading', { name: 'Add your team once' }).waitFor();
  assert.equal(await other.locator('.squad').count(), 0);
  // A parent with two players on two teams can open either one.
  const parent = await browser.newPage({ viewport: { width: 390, height: 850 }, serviceWorkers: 'block' });
  parent.on('pageerror', error => errors.push(error.message));
  await parent.goto(base + '?signin=parent');
  await parent.getByRole('heading', { name: 'My players' }).waitFor();
  for (const player of ['Finley Ellis', 'Alex Ellis']) {
    await parent.goto(base + '?signin=parent');
    await parent.getByRole('button', { name: `Open ${player}’s history` }).click();
    await parent.getByRole('heading', { level: 1, name: player }).waitFor();
  }
  await parent.locator('.child-picker').getByRole('button', { name: 'Finley Ellis' }).click();
  await parent.getByRole('heading', { level: 1, name: 'Finley Ellis' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Passed real accounts on two devices, and one that sees nothing');
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });

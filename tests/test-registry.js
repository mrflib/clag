const puppeteer = require('puppeteer-core');
const path = require('path');

const APP = 'file://' + path.resolve(__dirname, '../index.html');
let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  [' + extra + ']' : ''));
  if (!ok) failures++;
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: 'new'
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());

  await page.goto(APP, { waitUntil: 'load' });
  // seed history containing a player NOT in the roster (old departed player)
  await page.evaluate(() => {
    localStorage.clear();
    const mk = (i, players, totals) => ({
      id: 'h' + i, date: new Date(2026, 2, i + 1).toISOString(), players, scoringMode: 'made',
      rounds: [{ cards: 3, type: 'normal', bids: players.map(() => 1), made: players.map(() => true), scores: players.map(() => 12) }],
      totals
    });
    localStorage.setItem('clagHistory', JSON.stringify([
      mk(0, ['Pete', 'Rachel', 'GrandpaJoe'], [50, 40, 30]),
      mk(1, ['Pete', 'Rachel'], [45, 55])
    ]));
  });
  await page.reload({ waitUntil: 'load' });

  // migration: registry built from history + roster
  const reg = await page.evaluate(() => JSON.parse(localStorage.getItem('clagSettings')).registry.map(r => r.name));
  check('registry built from history + roster', reg.includes('GrandpaJoe') && reg.includes('Pete') && reg.includes('Tom'),
    reg.length + ' names');

  await page.click('#adjustBtn');
  // GrandpaJoe not in roster -> appears in restore area
  check('historic player offered for restore', await page.$eval('#restoreArea', el => el.innerText.includes('GrandpaJoe')));

  // restore GrandpaJoe to quick list
  await page.evaluate(() => {
    [...document.querySelectorAll('#restoreArea [data-restore]')].find(b => b.textContent.includes('GrandpaJoe')).click();
  });
  check('restored to quick list', await page.$eval('#roster', el => el.innerText.includes('GrandpaJoe')));
  check('restore area no longer lists him', await page.$eval('#restoreArea', el => !el.innerText.includes('GrandpaJoe')));

  // hide him again -> back in restore area, registry intact
  await page.evaluate(() => {
    const chip = [...document.querySelectorAll('#roster .r-chip')].find(c => c.innerText.includes('GrandpaJoe'));
    chip.querySelector('.rx').click();
  });
  check('hidden chip returns to restore area', await page.$eval('#restoreArea', el => el.innerText.includes('GrandpaJoe')));
  const reg2 = await page.evaluate(() => JSON.parse(localStorage.getItem('clagSettings')).registry.map(r => r.name));
  check('registry never loses a name', reg2.includes('GrandpaJoe'));

  // his stats survive on the honours board
  await page.click('#statsBtn');
  check('hidden player still on honours board', await page.$eval('#statsBody', el => el.innerText.includes('GrandpaJoe')));

  // duplicate checks: try adding "pete" (case-insensitive dup of seated Pete)
  await page.click('#statsBack');
  // setup detail is still open from earlier — do not toggle it closed
  await page.type('#newName', 'pete');
  await page.click('#addNameBtn');
  check('duplicate of seated player rejected', await page.$eval('#setupErr', el => /already at the table/.test(el.textContent)));
  const players = await page.$$eval('#pList .pname', els => els.map(e => e.textContent));
  check('no duplicate seated', players.filter(p => p.toLowerCase() === 'pete').length === 1, players.join(','));

  // adding "grandpajoe" reuses the canonical account, no new registry entry
  await page.evaluate(() => { document.getElementById('newName').value = ''; });
  await page.type('#newName', 'grandpajoe');
  await page.click('#addNameBtn');
  const players2 = await page.$$eval('#pList .pname', els => els.map(e => e.textContent));
  check('existing account reused with canonical name', players2.includes('GrandpaJoe'), players2.join(','));
  const regCount = await page.evaluate(() => {
    const r = JSON.parse(localStorage.getItem('clagSettings')).registry;
    return r.filter(x => x.name.toLowerCase() === 'grandpajoe').length;
  });
  check('no duplicate account created', regCount === 1, 'entries=' + regCount);

  // trophy cabinet tab — seed a history rich enough for real holders first
  await page.evaluate(() => {
    const mk = (i, totals) => ({
      id: 'r' + i, date: new Date(2026, 3, i + 1).toISOString(),
      players: ['Pete', 'Rachel', 'Dan'], scoringMode: 'made',
      rounds: [{ cards: 3, type: 'normal', bids: [1, 1, 1], made: [true, true, false], scores: [12, 12, 0] }],
      totals
    });
    const hist = [];
    for (let i = 0; i < 8; i++) hist.push(mk(i, [60, 40, 20]));
    localStorage.setItem('clagHistory', JSON.stringify(hist));
  });
  await page.click('#statsBtn');
  await page.click('#segTrophy');
  const cab = await page.$eval('#statsBody', el => el.innerText);
  check('trophy cabinet renders full catalogue', /trophy cabinet/i.test(cab) && /of 33 honours claimed/i.test(cab));
  check('unclaimed honours listed', /Unclaimed/.test(cab));
  const badgeCount = await page.$$eval('#statsBody .badge', b => b.length);
  check('all 33 achievements listed', badgeCount === 33, badgeCount);

  // holder chip navigates to profile
  const hasHolder = await page.evaluate(() => !!document.querySelector('#statsBody .holder'));
  if (hasHolder) {
    const holderName = await page.$eval('#statsBody .holder', el => el.textContent);
    await page.click('#statsBody .holder');
    const profName = await page.$eval('#statsBody h2', el => el.textContent);
    check('holder chip opens profile', profName === holderName, holderName + '/' + profName);
    check('tab switched back to table', await page.$eval('#segTable', el => el.classList.contains('sel')));
    check('profile shows "at the table since"', await page.$eval('#statsBody', el => /At the table since/.test(el.innerText)));
  } else {
    check('holder chip opens profile', false, 'no holders rendered');
  }

  // cabinet works with empty history too
  await page.evaluate(() => localStorage.removeItem('clagHistory'));
  await page.click('#segTrophy');
  const cabEmpty = await page.$eval('#statsBody', el => el.innerText);
  check('cabinet renders with no history', /0 of 33 honours claimed/.test(cabEmpty));

  const realErrors = errors.filter(e => !/manifest|CORS|Failed to load/.test(e));
  check('no page errors', realErrors.length === 0, realErrors.slice(0, 2).join('|'));

  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL REGISTRY TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

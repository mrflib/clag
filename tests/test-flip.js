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
    headless: 'new',
    args: ['--autoplay-policy=no-user-gesture-required']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());

  await page.goto(APP, { waitUntil: 'load' });
  // 3 players, small game
  await page.evaluate(() => {
    localStorage.setItem('clagSettings', JSON.stringify({
      players: ['Pete', 'Rachel', 'Dan'], roster: ['Pete', 'Rachel', 'Dan'], scoringMode: 'made',
      maxCards: 3, middle: ['misere'], blindTrumps: true, misereTrumps: false, sound: false
    }));
    localStorage.removeItem('clagGame');
    localStorage.removeItem('clagHistory');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');

  check('flip button visible in game', await page.$eval('#flipBtn', el => el.offsetParent !== null));

  async function clickUntilDone(fn) {
    for (let guard = 0; guard < 30; guard++) {
      const more = await page.evaluate(fn);
      if (!more) return;
      await new Promise(r => setTimeout(r, 20));
    }
    throw new Error('stuck');
  }
  async function playRound() {
    const isBid = await page.evaluate(() => !!document.getElementById('lockBtn'));
    if (isBid) {
      await clickUntilDone(() => {
        const row = [...document.querySelectorAll('#entryPanel .p-row')].find(r => !r.querySelector('.chip.sel'));
        if (!row) return false;
        row.querySelectorAll('.chip:not(.hooked):not([disabled])')[0].click();
        return true;
      });
      await page.click('#lockBtn');
    }
    await clickUntilDone(() => {
      const row = [...document.querySelectorAll('#entryPanel .p-row')].find(r => !r.querySelector('.mm.sel'));
      if (!row) return false;
      row.querySelector('.mm.yes').click();
      return true;
    });
    await page.click('#scoreBtn');
    await new Promise(r => setTimeout(r, 30));
  }

  // play round 1 normally
  await playRound();
  const rowsBefore = await page.$$eval('#entryPanel .p-row', r => r.length);
  check('3 bid rows in round 2', rowsBefore === 3, rowsBefore);

  // Rachel flips the table mid round 2
  await page.click('#flipBtn');
  check('picker overlay shows', await page.$eval('#flipOverlay', el => !el.classList.contains('hidden')));
  // cancel path first
  await page.click('#flipCancel');
  check('cancel works', await page.$eval('#flipOverlay', el => el.classList.contains('hidden')));
  await page.click('#flipBtn');
  await page.evaluate(() => {
    [...document.querySelectorAll('#flipCard [data-fpick]')].find(b => b.textContent === 'Rachel').click();
  });
  check('confirmation step shows', await page.$eval('#flipCard', el => /really\?/.test(el.innerText)));
  // calm-down path
  await page.click('#flipCalm');
  check('calm down aborts', await page.$eval('#flipOverlay', el => el.classList.contains('hidden')));
  // now actually flip
  await page.click('#flipBtn');
  await page.evaluate(() => {
    [...document.querySelectorAll('#flipCard [data-fpick]')].find(b => b.textContent === 'Rachel').click();
  });
  await page.click('[data-fgo]');
  check('flip animation shows', await page.$eval('#flipAnim', el => !el.classList.contains('hidden')));
  check('animation names the flipper', await page.$eval('#flipAnim', el => /RACHEL HAS LEFT/.test(el.innerText)));
  await new Promise(r => setTimeout(r, 3000));
  check('animation dismisses itself', await page.$eval('#flipAnim', el => el.classList.contains('hidden')));

  // Rachel no longer asked for input
  const rowNames = await page.$$eval('#entryPanel .p-row .p-name', els => els.map(e => e.textContent.trim()));
  check('flipped player not asked to bid', !rowNames.join().includes('Rachel'), rowNames.join(','));
  check('leaderboard shows flip tag', await page.$eval('#leaderBoard', el => el.innerHTML.includes('fliptag')));
  check('game state saved with quitAt', await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    return g.away && g.away[1].length === 1 && g.away[1][0].from === 1;
  }));

  // finish the game (remaining rounds with 2 active players)
  const total = await page.$$eval('#track .tick', t => t.length);
  for (let i = 1; i < total; i++) await playRound();
  await page.waitForSelector('#winOverlay:not(.hidden)', { timeout: 3000 });
  check('game completes after a flip', true);
  check('winner list tags the flipper', await page.$eval('#winList', el => el.innerHTML.includes('fliptag')));

  // grid shows dashes for flipped rounds
  await page.click('#winReview');
  const dashes = await page.$eval('#gridWrap', el => (el.innerHTML.match(/&mdash;|—/g) || []).length);
  check('grid dashes out flipped rounds', dashes >= total - 1, dashes);

  // history + achievements
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('clagHistory'))[0]);
  check('history records quitAt', rec.quitAt && rec.quitAt[1] === 1, JSON.stringify(rec.quitAt));
  await page.click('#newGameBtn');
  await new Promise(r => setTimeout(r, 200));
  await page.click('#statsBtn');
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#statsBody .standing')];
    rows.find(r => r.querySelector('.st-name').textContent === 'Rachel').click();
  });
  const rachelText = await page.$eval('#statsBody', el => el.innerText);
  check('Table Flipper achievement earned', /The Table Flipper/.test(rachelText));
  check('Tables flipped stat row shows', /Tables flipped/.test(rachelText));
  check('past game line tags flipper', await page.$eval('#statsBody', el => el.innerHTML.includes('fliptag')));

  // flip down to one player -> game ends immediately
  await page.click('#statsBack');
  await page.evaluate(() => {
    localStorage.setItem('clagSettings', JSON.stringify({
      players: ['Pete', 'Rachel'], roster: ['Pete', 'Rachel'], scoringMode: 'made',
      maxCards: 3, middle: ['misere'], blindTrumps: true, misereTrumps: false, sound: false
    }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');
  await page.click('#flipBtn');
  await page.evaluate(() => document.querySelector('#flipCard [data-fpick]').click());
  await page.click('[data-fgo]');
  await new Promise(r => setTimeout(r, 3000));
  check('last-two flip ends the game', await page.$eval('#winOverlay', el => !el.classList.contains('hidden')));

  // audio file reachable relative to page
  const audioOk = await page.evaluate(() => new Promise(res => {
    const a = new Audio('arnie.mp3');
    a.addEventListener('canplaythrough', () => res(true));
    a.addEventListener('error', () => res(false));
    a.load();
    setTimeout(() => res(false), 4000);
  }));
  check('arnie.mp3 loads and is playable', audioOk);

  const realErrors = errors.filter(e => !/manifest|CORS|Failed to load resource/.test(e));
  check('no page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL FLIP TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

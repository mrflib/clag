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
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload({ waitUntil: 'load' });

  // toggle test mode via the UI
  await page.click('#adjustBtn');
  await page.click('#togTest');
  check('test toggle turns on', await page.$eval('#togTest', el => el.classList.contains('on')));
  check('quick start flags TEST MODE', await page.$eval('#qsRules', el => /TEST MODE/.test(el.innerText)));

  await page.click('#startBtn');
  check('test banner shows in game', await page.$eval('#testBanner', el => el.offsetParent !== null));
  check('auto-fill buttons present', await page.evaluate(() =>
    !!document.getElementById('autoRoundBtn') && !!document.getElementById('autoGameBtn')));

  // auto-fill one round
  await page.click('#autoRoundBtn');
  const r1scored = await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    return !!g.rounds[0].scores && g.idx === 1;
  });
  check('auto-fill scores a round and advances', r1scored);

  // trick-counting mode auto-fill must sum to cards: switch settings and verify via a fresh game
  // (stay in made mode here; tricks covered below)

  // auto-play to the end
  await page.click('#autoGameBtn');
  await page.waitForSelector('#winOverlay:not(.hidden)', { timeout: 5000 });
  check('auto-play reaches full time', true);
  check('winner note says test game', await page.$eval('#winBook', el => /Test game/.test(el.innerText)));
  const hist = await page.evaluate(() => JSON.parse(localStorage.getItem('clagHistory') || '[]'));
  check('nothing recorded to history', hist.length === 0, 'len=' + hist.length);

  // honours board still empty
  await page.click('#winNew');
  await page.click('#statsBtn');
  check('honours board empty after test game', await page.$eval('#statsBody', el => /No games on record/.test(el.innerText)));
  await page.click('#statsBack');

  // tricks mode: auto-filled tricks must total the cards each round
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('clagSettings'));
    s.scoringMode = 'tricks'; s.maxCards = 3; s.middle = ['misere'];
    localStorage.setItem('clagSettings', JSON.stringify(s));
    localStorage.removeItem('clagGame');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');
  await page.click('#autoGameBtn');
  await page.waitForSelector('#winOverlay:not(.hidden)', { timeout: 5000 });
  const tricksValid = await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    return g.rounds.every(r => r.tricks.reduce((a, b) => a + b, 0) === r.cards);
  });
  check('auto-filled tricks always total the cards', tricksValid);
  const bidsValid = await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    return g.rounds.every((r, i) => {
      if (r.type === 'misere') return r.bids === null;
      const sum = r.bids.reduce((a, b) => a + b, 0);
      return sum !== undefined; // bids exist
    }) && g.rounds.filter(r => r.type !== 'misere').every(r => r.bids.reduce((a, b) => a + b, 0) !== r.cards);
  });
  check('dealer hook respected in auto bids (bids never sum to cards)', bidsValid);

  // resume screen labels a test game
  await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    g.phase = 'bid'; g.idx = 2;
    localStorage.setItem('clagGame', JSON.stringify(g));
  });
  await page.reload({ waitUntil: 'load' });
  check('resume screen labels test game', await page.$eval('#resumeInfo', el => /test game/.test(el.innerText)));
  await page.click('#resumeNewBtn');

  // turning test mode OFF records again
  await page.click('#adjustBtn');
  await page.click('#togTest');
  check('test toggle turns off', await page.$eval('#togTest', el => !el.classList.contains('on')));
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('clagSettings'));
    s.players = ['Pete', 'Rachel']; s.maxCards = 3; s.middle = ['misere']; s.scoringMode = 'made';
    localStorage.setItem('clagSettings', JSON.stringify(s));
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');
  check('no banner in a real game', await page.$eval('#testBanner', el => el.offsetParent === null));
  check('no auto-fill buttons in a real game', await page.evaluate(() => !document.getElementById('autoRoundBtn')));

  const realErrors = errors.filter(e => !/manifest|CORS|Failed to load/.test(e));
  check('no page errors', realErrors.length === 0, realErrors.slice(0, 2).join('|'));

  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL TEST-MODE TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

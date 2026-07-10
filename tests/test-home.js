const puppeteer = require('puppeteer-core');
let failures = 0;
const check = (n, ok, x) => { console.log((ok ? 'PASS' : 'FAIL') + '  ' + n + (x ? '  [' + x + ']' : '')); if (!ok) failures++; };

const mock = require('./mock-firestore');
const fs = require('fs');

(async () => {
  const { server: mockSrv, store: mockStore } = await mock.start(8792);
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new'
  });
  const page = await browser.newPage();
  await mock.reroute(page, 8792);
  page.on('dialog', d => d.accept());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 390, height: 900 });

  // served over http so URLSearchParams + replaceState behave like production
  const APP = 'http://localhost:8646/index.html';
  await page.goto(APP, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });

  // --- home structure
  check('hero card present', await page.$eval('.home-card', el => /tonight/i.test(el.innerText)));
  check('no quiet text links on home', await page.evaluate(() => {
    const setup = document.getElementById('setup');
    return ![...setup.querySelectorAll(':scope > .panel .btn-quiet, :scope > div > .btn-quiet')]
      .some(b => b.offsetParent !== null && !b.closest('#setupDetail'));
  }));
  check('record book teaser empty state', await page.$eval('#homeChamp', el => /Nothing in the book/i.test(el.innerText)));
  check('group card offers setup', await page.$eval('#homeFam', el => /Set up group sync/i.test(el.innerText)));
  check('honours board button present', await page.evaluate(() => !!document.getElementById('statsBtn')));
  check('no "family" anywhere on the home screen', await page.evaluate(() =>
    !/family/i.test(document.getElementById('setup').innerText)));

  // rules screen
  await page.click('#rulesBtn');
  const rulesText = await page.$eval('#rules', el => el.innerText);
  check('rules screen opens', await page.evaluate(() => !document.getElementById('rules').classList.contains('hidden')));
  check('rules cover scoring and the hook', /10 points/.test(rulesText) && /hooked/.test(rulesText) && /Becky/.test(rulesText));
  await page.click('#rulesBack');
  check('rules back returns home', await page.evaluate(() => !document.getElementById('setup').classList.contains('hidden')));

  // info capsules in the middle rounds panel
  await page.click('#adjustBtn');
  await page.click('#midAdd .icap');
  check('info capsule shows its note', await page.evaluate(() => {
    const t = document.getElementById('tipNote');
    return !!t && /trump/i.test(t.textContent);
  }));
  await page.click('#midAdd .icap');
  check('tapping the capsule again closes it', await page.evaluate(() => !document.getElementById('tipNote')));
  check('capsule did not add a round', await page.evaluate(() =>
    JSON.parse(localStorage.getItem('clagSettings') || '{}').middle === undefined ||
    JSON.parse(localStorage.getItem('clagSettings')).middle.length === 5));
  await page.click('#adjustBtn');

  // app version stays in step with the service worker cache name
  const appV = fs.readFileSync(__dirname + '/../index.html', 'utf8').match(/APP_VERSION='([^']+)'/)[1];
  const swV = fs.readFileSync(__dirname + '/../sw.js', 'utf8').match(/CACHE = 'clag-([^']+)'/)[1];
  check('APP_VERSION matches sw.js CACHE', appV === swV, appV + ' vs ' + swV);

  // update checker against the local server (same sw.js = already current)
  await page.click('#adjustBtn');
  await page.evaluate(() => navigator.serviceWorker.ready);
  check('app panel shows the version', await page.$eval('#appBody', el => /Version v\d+/.test(el.innerText)));
  await page.click('#updCheck');
  let updText = '';
  for (let i = 0; i < 20 && !/latest version/i.test(updText); i++) {
    await new Promise(r => setTimeout(r, 400));
    updText = await page.evaluate(() => {
      const h = document.getElementById('updHint');
      return h ? h.textContent : '';
    });
  }
  check('update check reports up to date', /latest version/i.test(updText), updText.slice(0, 60));
  await page.click('#adjustBtn');

  // champion teaser with history
  await page.evaluate(() => {
    localStorage.setItem('clagHistory', JSON.stringify([{
      id: 'c1', date: '2026-07-01T19:00:00Z', players: ['Rachel', 'Pete'], scoringMode: 'made',
      rounds: [{ cards: 2, type: 'normal', bids: [1, 1], made: [true, true], scores: [12, 12] }],
      totals: [40, 30], up: 1
    }]));
  });
  await page.reload({ waitUntil: 'load' });
  const champ = await page.$eval('#homeChamp', el => el.innerText);
  check('champion teaser names last winner', /Rachel/.test(champ) && /Reigning champion/i.test(champ), champ.slice(0, 60));

  // family setup button opens + scrolls to the sync panel
  await page.click('#homeFamSetup');
  await new Promise(r => setTimeout(r, 400));
  check('setup detail opened by family button', await page.$eval('#setupDetail', el => !el.classList.contains('hidden')));

  // create a family -> QR appears on home
  await page.evaluate(() => document.getElementById('syncCreate').click());
  await new Promise(r => setTimeout(r, 3000));
  const code = await page.evaluate(() => JSON.parse(localStorage.getItem('clagSettings')).famCode);
  check('family created', code && code.length === 24);
  check('QR rendered on home', await page.evaluate(() => !!document.querySelector('#qrHome svg')));
  check('code shown on home', await page.$eval('#homeFam', el => el.innerText.includes(
    JSON.parse(localStorage.getItem('clagSettings')).famCode)));
  // QR encodes the invite URL: decode by checking module count parity is impossible cheaply;
  // instead assert the library was fed the right string by regenerating and comparing markup
  const qrMatches = await page.evaluate(() => {
    const q = qrcode(0, 'M');
    q.addData('https://mrflib.github.io/clag/?join=' + JSON.parse(localStorage.getItem('clagSettings')).famCode);
    q.make();
    const d = document.createElement('div');
    d.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    return d.innerHTML === document.getElementById('qrHome').innerHTML;
  });
  check('QR encodes the invite link', qrMatches);

  // --- invite flow on a second fresh "phone"
  const ctxB = await browser.createBrowserContext();
  const B = await ctxB.newPage();
  await mock.reroute(B, 8792);
  B.on('dialog', d => d.accept());
  await B.setViewport({ width: 390, height: 900 });
  await B.goto(APP + '?join=' + code, { waitUntil: 'load' });
  await B.evaluate(() => localStorage.clear());
  await B.reload({ waitUntil: 'load' }); // reload keeps the query? cleaned by replaceState; go again with param
  await B.goto(APP + '?join=' + code, { waitUntil: 'load' });
  check('invite card shows', await B.$eval('#inviteArea', el => /invited/i.test(el.innerText)));
  check('url cleaned after arrival', await B.evaluate(() => !location.search.includes('join')));
  // decline path
  await B.click('#joinNo');
  check('not-now dismisses invite', await B.$eval('#inviteArea', el => el.innerHTML === ''));
  // accept path
  await B.goto(APP + '?join=' + code, { waitUntil: 'load' });
  await B.click('#joinYes');
  await new Promise(r => setTimeout(r, 3500));
  const codeB = await B.evaluate(() => JSON.parse(localStorage.getItem('clagSettings')).famCode);
  check('join sets the family code', codeB === code);
  const histB = await B.evaluate(() => (JSON.parse(localStorage.getItem('clagHistory') || '[]')).length);
  check('joined phone pulled the record book', histB === 1, 'games=' + histB);
  // arriving again with the same param while joined: no invite
  await B.goto(APP + '?join=' + code, { waitUntil: 'load' });
  check('already-joined ignores invite param', await B.$eval('#inviteArea', el => el.innerHTML === ''));

  // invalid code ignored
  await B.goto(APP + '?join=short', { waitUntil: 'load' });
  check('bad code ignored', await B.$eval('#inviteArea', el => el.innerHTML === ''));

  const famCodeB = () => B.evaluate(() => JSON.parse(localStorage.getItem('clagSettings')).famCode);
  const histLenB = () => B.evaluate(() => JSON.parse(localStorage.getItem('clagHistory') || '[]').length);

  // --- switching families: a rival QR while already joined shows the switch card
  const code2 = 'abcdefghjkmnpqrstuvwxy23';
  await B.goto(APP + '?join=' + code2, { waitUntil: 'load' });
  check('rival QR shows the switch card', await B.$eval('#inviteArea', el => /different group/i.test(el.innerText)));
  await B.click('#switchNo');
  check('stay-put dismisses the switch card', await B.$eval('#inviteArea', el => el.innerHTML === ''));
  check('stay-put keeps the old family', (await famCodeB()) === code);

  // merge path: bring the record book along
  await B.goto(APP + '?join=' + code2, { waitUntil: 'load' });
  await B.click('#switchBring');
  await new Promise(r => setTimeout(r, 3000));
  check('merge switch sets the new code', (await famCodeB()) === code2);
  check('merge switch keeps the record book', (await histLenB()) === 1);
  check('merge switch uploads the book to the new family',
    [...mockStore.keys()].some(k => k.startsWith('families/' + code2 + '/games/')));

  // clean path: switch again, leaving the book behind
  const code3 = 'bcdefghjkmnpqrstuvwxy234';
  await B.goto(APP + '?join=' + code3, { waitUntil: 'load' });
  await B.click('#switchClean');
  await new Promise(r => setTimeout(r, 3000));
  check('clean switch sets the new code', (await famCodeB()) === code3);
  check('clean switch empties the record book', (await histLenB()) === 0);
  check('clean switch keeps the quick list', await B.evaluate(() =>
    JSON.parse(localStorage.getItem('clagSettings')).roster.length > 0));
  check('clean switch uploads no old games',
    ![...mockStore.keys()].some(k => k.startsWith('families/' + code3 + '/games/')));

  // typing a different code in settings while joined shows the same card
  await B.click('#adjustBtn');
  await B.type('#syncCodeIn', code);
  await B.evaluate(() => document.getElementById('syncJoin').click());
  check('typed code while joined shows the switch card', await B.$eval('#inviteArea', el => /different group/i.test(el.innerText)));
  await B.click('#switchNo');

  // leave from the home Family card (confirm dialog auto-accepted)
  await B.click('#homeLeave');
  check('home leave takes the phone out', (await famCodeB()) === '');

  // home fallback code box joins when the QR won't scan
  await B.type('#homeCodeIn', code);
  await B.click('#homeJoin');
  await new Promise(r => setTimeout(r, 3000));
  check('home code box joins the family', (await famCodeB()) === code);
  check('rejoining the old family brings the book back', (await histLenB()) === 1);

  mockSrv.close();
  console.log('mock firestore closed');

  const realErrors = errors.filter(e => !/manifest|CORS|Failed to load/.test(e));
  check('no page errors', realErrors.length === 0, realErrors.slice(0, 2).join('|'));

  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL HOME/QR TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

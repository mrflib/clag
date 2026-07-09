const puppeteer = require('puppeteer-core');

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  [' + extra + ']' : ''));
  if (!ok) failures++;
}

const mock = require('./mock-firestore');

(async () => {
  const { server: mockSrv } = await mock.start(8791);
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: 'new'
  });

  // server started externally (python3 -m http.server 8642 in the project dir)
  const srv = { kill(){} };
  const APP = 'http://localhost:8646/index.html';

  async function ensureDetail(p) {
    await p.evaluate(() => {
      const d = document.getElementById('setupDetail');
      if (d.classList.contains('hidden')) document.getElementById('adjustBtn').click();
    });
  }
  // ---- PHONE A: create family, play a game
  const ctxA = await browser.createBrowserContext();
  const A = await ctxA.newPage();
  await mock.reroute(A, 8791);
  A.on('dialog', d => d.accept());
  const errsA = [];
  A.on('pageerror', e => errsA.push(e.message));
  await A.setViewport({ width: 390, height: 844 });
  await A.goto(APP, { waitUntil: 'load' });
  await A.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('clagSettings', JSON.stringify({
      players: ['Pete', 'Rachel'], roster: ['Pete', 'Rachel'], scoringMode: 'made',
      maxCards: 3, middle: ['misere'], blindTrumps: true, misereTrumps: false, sound: false, testMode: true
    }));
  });
  await A.reload({ waitUntil: 'load' });
  await ensureDetail(A);
  await A.click('#syncCreate');
  const code = await A.evaluate(() => JSON.parse(localStorage.getItem('clagSettings')).famCode);
  check('A: family code created (24 chars)', code && code.length === 24, code);
  let statusA = '';
  for (let i = 0; i < 20; i++) {
    statusA = await A.$eval('#syncStatus', el => el.innerText).catch(() => '');
    if (/Last synced/.test(statusA)) break;
    await new Promise(r => setTimeout(r, 500));
  }
  check('A: first sync completed', /Last synced/.test(statusA), statusA);

  // play a REAL game on A (test mode off first)
  await A.click('#togTest');
  await A.click('#startBtn');
  await A.click('#autoGameBtn').catch(() => {}); // not present in real game
  // play manually via auto helpers not available; use quick manual loop
  async function clickUntilDone(p, fn) {
    for (let g = 0; g < 40; g++) { const more = await p.evaluate(fn); if (!more) return; await new Promise(r => setTimeout(r, 20)); }
    throw new Error('stuck');
  }
  async function playRound(p) {
    const isBid = await p.evaluate(() => !!document.getElementById('lockBtn'));
    if (isBid) {
      await clickUntilDone(p, () => {
        const row = [...document.querySelectorAll('#entryPanel .p-row')].find(r => !r.querySelector('.chip.sel'));
        if (!row) return false;
        row.querySelectorAll('.chip:not(.hooked):not([disabled])')[0].click();
        return true;
      });
      await p.click('#lockBtn');
    }
    await clickUntilDone(p, () => {
      const row = [...document.querySelectorAll('#entryPanel .p-row')].find(r => !r.querySelector('.mm.sel'));
      if (!row) return false;
      row.querySelector('.mm.yes').click();
      return true;
    });
    await p.click('#scoreBtn');
    await new Promise(r => setTimeout(r, 30));
  }
  const rounds = await A.$$eval('#track .tick', t => t.length);
  for (let i = 0; i < rounds; i++) await playRound(A);
  await A.waitForSelector('#winOverlay:not(.hidden)', { timeout: 3000 });
  await new Promise(r => setTimeout(r, 3000)); // let post-game sync push
  const histA = await A.evaluate(() => JSON.parse(localStorage.getItem('clagHistory') || '[]'));
  check('A: game recorded locally', histA.length === 1);

  // ---- PHONE B: fresh device joins with the code
  const ctxB = await browser.createBrowserContext();
  const B = await ctxB.newPage();
  await mock.reroute(B, 8791);
  B.on('dialog', d => d.accept());
  const errsB = [];
  B.on('pageerror', e => errsB.push(e.message));
  await B.setViewport({ width: 390, height: 844 });
  await B.goto(APP, { waitUntil: 'load' });
  await B.evaluate(() => localStorage.clear());
  await B.reload({ waitUntil: 'load' });
  await ensureDetail(B);
  await B.type('#syncCodeIn', code);
  await B.evaluate(() => document.getElementById('syncJoin').click());
  await new Promise(r => setTimeout(r, 3500));
  const histB = await B.evaluate(() => JSON.parse(localStorage.getItem('clagHistory') || '[]'));
  check('B: pulled the game from the cloud', histB.length === 1 && histB[0].id === histA[0].id);
  const regB = await B.evaluate(() => JSON.parse(localStorage.getItem('clagSettings')).registry.map(r => r.name));
  check('B: registry merged from cloud', regB.includes('Pete') && regB.includes('Rachel'), regB.length + ' names');
  await B.click('#statsBtn');
  const boardB = await B.$eval('#statsBody', el => el.innerText);
  check('B: honours board shows synced game', /Pete/.test(boardB) && /Past games/i.test(boardB));

  // ---- B plays a game; A should receive it on next sync
  await B.click('#statsBack');
  await B.click('#startBtn');
  const roundsB = await B.$$eval('#track .tick', t => t.length);
  for (let i = 0; i < roundsB; i++) await playRound(B);
  await B.waitForSelector('#winOverlay:not(.hidden)', { timeout: 3000 });
  await new Promise(r => setTimeout(r, 3000));
  // A: manual sync
  await A.click('#winNew');
  await ensureDetail(A);
  await A.evaluate(() => document.getElementById('syncNowBtn').click());
  await new Promise(r => setTimeout(r, 3500));
  const histA2 = await A.evaluate(() => JSON.parse(localStorage.getItem('clagHistory') || '[]'));
  check('A: received B\'s game (2 games total)', histA2.length === 2, 'len=' + histA2.length);

  // test-mode games must NOT sync
  const cloudCount = histA2.length;
  await A.click('#togTest'); // test mode on
  await A.click('#startBtn');
  await A.click('#autoGameBtn');
  await A.waitForSelector('#winOverlay:not(.hidden)', { timeout: 5000 });
  await new Promise(r => setTimeout(r, 2500));
  await B.click('#winNew');
  await ensureDetail(B);
  await B.evaluate(() => document.getElementById('syncNowBtn').click());
  await new Promise(r => setTimeout(r, 3000));
  const histB2 = await B.evaluate(() => JSON.parse(localStorage.getItem('clagHistory') || '[]'));
  check('test game did not sync', histB2.length === cloudCount, 'len=' + histB2.length);

  // leave the family: local data stays
  await A.click('#winNew');
  await ensureDetail(A);
  await A.evaluate(() => document.getElementById('syncLeave').click());
  await new Promise(r => setTimeout(r, 300));
  const afterLeave = await A.evaluate(() => ({
    code: JSON.parse(localStorage.getItem('clagSettings')).famCode,
    hist: JSON.parse(localStorage.getItem('clagHistory') || '[]').length
  }));
  check('leave clears code but keeps local history', afterLeave.code === '' && afterLeave.hist === 2, JSON.stringify(afterLeave));

  const realA = errsA.filter(e => !/manifest|CORS|Failed to load/.test(e));
  const realB = errsB.filter(e => !/manifest|CORS|Failed to load/.test(e));
  check('no page errors on either phone', realA.length + realB.length === 0, (realA[0] || '') + (realB[0] || ''));

  mockSrv.close();
  console.log('mock firestore closed');

  srv.kill();
  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL SYNC TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

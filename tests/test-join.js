const puppeteer = require('puppeteer-core');
let failures = 0;
const check = (n, ok, x) => { console.log((ok ? 'PASS' : 'FAIL') + '  ' + n + (x ? '  [' + x + ']' : '')); if (!ok) failures++; };

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new'
  });
  const page = await browser.newPage();
  page.on('dialog', d => d.accept());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 390, height: 844 });
  await page.goto('file://' + require('path').resolve(__dirname, '../index.html'), { waitUntil: 'load' });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('clagSettings', JSON.stringify({
      players: ['Pete', 'Rachel', 'Dan'], roster: ['Pete', 'Rachel', 'Dan', 'Becky'], scoringMode: 'made',
      maxCards: 3, middle: ['misere'], blindTrumps: true, misereTrumps: false, sound: false, testMode: true,
      registry: [{ name: 'Pete', since: '2026-01-01' }, { name: 'Rachel', since: '2026-01-01' },
                 { name: 'Dan', since: '2026-01-01' }, { name: 'Becky', since: '2026-01-01' }]
    }));
    localStorage.removeItem('clagGame'); localStorage.removeItem('clagHistory');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');

  // play 2 rounds with auto-fill (test mode)
  await page.click('#autoRoundBtn');
  await page.click('#autoRoundBtn');

  // --- JOIN: Becky joins at seat 2, mid-table start
  await page.click('#tableBtn');
  check('table overlay opens', await page.$eval('#tableOverlay', el => !el.classList.contains('hidden')));
  await page.evaluate(() => {
    [...document.querySelectorAll('#tableCard [data-tjoin]')]
      .find(b => b.textContent.includes('Becky')).click();
  });
  check('seat picker shows', await page.$eval('#tableCard', el => /sitting\?/.test(el.innerText)));
  const seatCount = await page.$$eval('#tableCard [data-tseat]', b => b.length);
  check('4 seat options for 3 players', seatCount === 4, seatCount);
  await page.evaluate(() => document.querySelectorAll('#tableCard [data-tseat]')[1].click()); // seat 2
  check('start picker shows', await page.$eval('#tableCard', el => /start\?/.test(el.innerText)));
  const expected = await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    // compute mid-table from current totals
    const t = g.players.map((_, i) => g.rounds.reduce((a, r) => a + (r.scores ? r.scores[i] : 0), 0));
    return Math.round(t.reduce((a, b) => a + b, 0) / t.length);
  });
  await page.evaluate(() => {
    [...document.querySelectorAll('#tableCard [data-tstart]')]
      .find(b => /Mid-table/.test(b.textContent)).click();
  });
  const g1 = await page.evaluate(() => JSON.parse(localStorage.getItem('clagGame')));
  check('Becky in players at seat 2', g1.players[1] === 'Becky', g1.players.join(','));
  check('joinedAt = round 3 (idx 2)', g1.joinedAt[1] === 2, g1.joinedAt.join(','));
  check('carry-in points = mid-table', g1.adjust[1] === expected, g1.adjust[1] + '/' + expected);
  check('past round arrays got a slot', g1.rounds[0].scores.length === 4 && g1.rounds[0].bids.length === 4);
  // Becky appears in bid rows this round (round untouched)
  const rows = await page.$$eval('#entryPanel .p-row .p-name', els => els.map(e => e.textContent.trim()));
  check('Becky asked to bid this round', rows.join().includes('Becky'), rows.join(','));
  // leaderboard shows her carry-in in total
  const lbTotal = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#leaderBoard .lead-row')];
    const r = rows.find(x => x.innerText.includes('Becky'));
    return r ? r.querySelector('.l-pts').textContent : null;
  });
  check('leaderboard total includes carry-in', parseInt(lbTotal, 10) === expected, lbTotal);
  // grid dashes her first two rounds
  await page.click('#gridToggle');
  const dashCount = await page.$eval('#gridWrap', el => (el.innerHTML.match(/—/g) || []).length);
  check('grid dashes pre-join rounds', dashCount >= 2, dashCount);
  check('grid shows carry-in row', await page.$eval('#gridWrap', el => /In at/.test(el.innerText)));

  // --- duplicate guard in table overlay
  await page.click('#tableBtn');
  await page.type('#tblNewName', 'becky');
  await page.click('#tblAddName');
  check('duplicate join rejected', await page.$eval('#tblErr', el => /already at the table/.test(el.textContent)));
  await page.click('#tblCancel');

  // --- FLIP then REJOIN: Rachel flips, then returns at a chosen seat with old score
  const rachelBefore = await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    const i = g.players.indexOf('Rachel');
    return g.adjust[i] + g.rounds.reduce((a, r) => a + (r.scores ? r.scores[i] : 0), 0);
  });
  await page.click('#flipBtn');
  await page.evaluate(() => {
    [...document.querySelectorAll('#flipCard [data-fpick]')].find(b => b.textContent === 'Rachel').click();
  });
  await page.click('[data-fgo]');
  await new Promise(r => setTimeout(r, 3000));
  check('Rachel away after flip', await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    const i = g.players.indexOf('Rachel');
    return g.away[i].length === 1 && g.away[i][0].to === null;
  }));
  // play one round without her
  await page.click('#autoRoundBtn');
  // now bring her back at the last seat
  await page.click('#tableBtn');
  check('back from the huff offered', await page.$eval('#tableCard', el => /back from the huff/i.test(el.innerText)));
  await page.evaluate(() => {
    [...document.querySelectorAll('#tableCard [data-treturn]')]
      .find(b => b.textContent.includes('Rachel')).click();
  });
  await page.evaluate(() => {
    const seats = document.querySelectorAll('#tableCard [data-tseat]');
    seats[seats.length - 1].click(); // last seat
  });
  const g2 = await page.evaluate(() => JSON.parse(localStorage.getItem('clagGame')));
  const ri = g2.players.indexOf('Rachel');
  check('Rachel back at last seat', ri === g2.players.length - 1, g2.players.join(','));
  check('away spell closed', g2.away[ri].length === 1 && typeof g2.away[ri][0].to === 'number',
    JSON.stringify(g2.away[ri]));
  const rachelAfter = await page.evaluate(() => {
    const g = JSON.parse(localStorage.getItem('clagGame'));
    const i = g.players.indexOf('Rachel');
    return g.adjust[i] + g.rounds.reduce((a, r) => a + (r.scores ? r.scores[i] : 0), 0);
  });
  check('score preserved through the huff', rachelAfter === rachelBefore, rachelAfter + '/' + rachelBefore);
  const rows2 = await page.$$eval('#entryPanel .p-row .p-name', els => els.map(e => e.textContent.trim()));
  check('Rachel asked for input again', rows2.join().includes('Rachel'), rows2.join(','));
  check('flip tag gone once back', await page.evaluate(() =>
    ![...document.querySelectorAll('#leaderBoard .lead-row')]
      .find(x => x.innerText.includes('Rachel')).innerHTML.includes('fliptag')));

  // finish and check history record shape
  await page.click('#autoGameBtn');
  await page.waitForSelector('#winOverlay:not(.hidden)', { timeout: 5000 });
  // test mode ON so nothing recorded; turn off happened? we started in test mode -> assert no record
  const histLen = await page.evaluate(() => (JSON.parse(localStorage.getItem('clagHistory') || '[]')).length);
  check('test game still skips the book', histLen === 0, histLen);

  // --- history round-trip in REAL mode with join + rejoin, then stats compat
  await page.click('#winNew');
  await page.click('#adjustBtn');
  await page.click('#togTest'); // test mode off
  await page.evaluate(() => {
    // seed one OLD-FORMAT record (quitAt only) to prove compat
    localStorage.setItem('clagHistory', JSON.stringify([{
      id: 'old1', date: '2026-06-01T12:00:00Z', players: ['Pete', 'Rachel'], scoringMode: 'made',
      rounds: [
        { cards: 2, type: 'normal', bids: [1, 1], made: [true, true], scores: [12, 12] },
        { cards: 2, type: 'normal', bids: [1, null], made: [true, null], scores: [12, 0] }
      ],
      quitAt: [null, 1], totals: [24, 12], up: 1
    }]));
  });
  await page.click('#startBtn');
  // flip Dan, bring him back, finish game manually via entry (3 players: Pete, Rachel, Dan)
  await page.click('#flipBtn');
  await page.evaluate(() => {
    [...document.querySelectorAll('#flipCard [data-fpick]')].find(b => b.textContent === 'Dan').click();
  });
  await page.click('[data-fgo]');
  await new Promise(r => setTimeout(r, 3000));
  await page.click('#tableBtn');
  await page.evaluate(() => {
    [...document.querySelectorAll('#tableCard [data-treturn]')][0].click();
  });
  await page.evaluate(() => document.querySelectorAll('#tableCard [data-tseat]')[0].click());
  // play the whole game manually
  async function clickUntilDone(fn) {
    for (let g = 0; g < 40; g++) { const more = await page.evaluate(fn); if (!more) return; await new Promise(r => setTimeout(r, 20)); }
    throw new Error('stuck');
  }
  const total = await page.$$eval('#track .tick', t => t.length);
  for (let i = 0; i < total; i++) {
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
  await page.waitForSelector('#winOverlay:not(.hidden)', { timeout: 3000 });
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('clagHistory')).pop());
  check('record carries away + joinedAt + adjust', !!rec.away && !!rec.joinedAt && !!rec.adjust);
  const danIdx = rec.players.indexOf('Dan');
  check('rejoined spell closed in record', rec.away[danIdx].length === 1 && typeof rec.away[danIdx][0].to === 'number');
  check('legacy quitAt alias null after rejoin', rec.quitAt[danIdx] === null);

  // honours board reads both formats without error
  await page.click('#winStats');
  const board = await page.$eval('#statsBody', el => el.innerText);
  check('board renders with mixed-format history', /The table/i.test(board) && /Rachel/.test(board));
  // old-format flip still tagged in past games
  check('old-format flip tagged in past games', await page.$eval('#statsBody', el =>
    el.innerHTML.includes('fliptag')));

  const realErrors = errors.filter(e => !/manifest|CORS|Failed to load/.test(e));
  check('no page errors', realErrors.length === 0, realErrors.slice(0, 2).join('|'));

  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL JOIN/REJOIN TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

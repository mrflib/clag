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
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(APP, { waitUntil: 'load' });

  // --- setup screen visible, no pin field, honours button present
  check('setup visible', await page.$eval('#setup', el => !el.classList.contains('hidden')));
  check('no pin input anywhere', await page.evaluate(() => !document.getElementById('pinInput')));
  check('honours board button on setup', await page.evaluate(() => !!document.getElementById('statsBtn')));
  check('no AI text in page', await page.evaluate(() => !/\bAI\b|match report|PIN/i.test(document.body.innerText)));

  // --- open setup detail, roster chips removable
  await page.click('#adjustBtn');
  const rosterBefore = await page.$$eval('#roster .r-chip', c => c.length);
  await page.click('#roster .r-chip .rx'); // remove first roster name
  const rosterAfter = await page.$$eval('#roster .r-chip', c => c.length);
  check('roster chip removed', rosterAfter === rosterBefore - 1, rosterBefore + '->' + rosterAfter);

  // quick-add a new name, then check it can be removed from players AND roster
  await page.type('#newName', 'Zed');
  await page.click('#addNameBtn');
  let players = await page.$$eval('#pList .pname', els => els.map(e => e.textContent));
  check('quick-added player appears', players.includes('Zed'));
  // remove Zed from players list (last item)
  const zedIdx = players.indexOf('Zed');
  await page.click(`#pList .p-item[data-id="${zedIdx}"] .rm`);
  players = await page.$$eval('#pList .pname', els => els.map(e => e.textContent));
  check('quick-added player removable', !players.includes('Zed'));
  // Zed should now be a roster chip with an x
  const zedChip = await page.evaluate(() => {
    const chips = [...document.querySelectorAll('#roster .r-chip')];
    return chips.some(c => c.querySelector('.r-add').textContent.trim().startsWith('Zed') && c.querySelector('.rx'));
  });
  check('quick-added name removable from roster', zedChip);
  await page.evaluate(() => {
    const chips = [...document.querySelectorAll('#roster .r-chip')];
    const zed = chips.find(c => c.querySelector('.r-add').textContent.trim().startsWith('Zed'));
    zed.querySelector('.rx').click();
  });
  const zedGone = await page.evaluate(() =>
    ![...document.querySelectorAll('#roster .r-chip .r-add')].some(c => c.textContent.trim().startsWith('Zed')));
  check('quick-added name gone from roster', zedGone);

  // --- drag a middle-round chip: simulate pointer drag of first chip to the end
  const midBefore = await page.$$eval('#midSeq .m-chip', els => els.map(e => e.textContent.replace('×', '').trim()));
  const dragRes = await page.evaluate(async () => {
    const list = document.getElementById('midSeq');
    const chips = list.querySelectorAll('.m-chip');
    const first = chips[0], last = chips[chips.length - 1];
    const r1 = first.getBoundingClientRect(), r2 = last.getBoundingClientRect();
    function fire(el, type, x, y) {
      el.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 7, clientX: x, clientY: y, isPrimary: true
      }));
    }
    fire(first, 'pointerdown', r1.left + 10, r1.top + 10);
    // move in a few steps to the right edge of the last chip
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const x = r1.left + 10 + (r2.right + 8 - r1.left - 10) * i / steps;
      const y = r1.top + 10 + (r2.bottom - r1.top - 10) * i / steps;
      fire(window, 'pointermove', x, y);
      await new Promise(r => setTimeout(r, 10));
    }
    fire(window, 'pointerup', r2.right + 8, r2.top + 10);
    await new Promise(r => setTimeout(r, 50));
    return [...document.querySelectorAll('#midSeq .m-chip')].map(e => e.textContent.replace('×', '').trim());
  });
  check('middle round chip dragged to end',
    dragRes[dragRes.length - 1] === midBefore[0] && dragRes.length === midBefore.length,
    midBefore.join(',') + ' -> ' + dragRes.join(','));

  // --- play a full quick game: 2 cards up/down, one middle round, 2 players via settings injection
  await page.evaluate(() => {
    localStorage.setItem('clagSettings', JSON.stringify({
      players: ['Pete', 'Rachel'], roster: ['Pete', 'Rachel'], scoringMode: 'made',
      maxCards: 3, middle: ['misere'], blindTrumps: true, misereTrumps: false, sound: false
    }));
    localStorage.removeItem('clagGame');
    localStorage.removeItem('clagHistory');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');
  check('game screen shown', await page.$eval('#game', el => !el.classList.contains('hidden')));

  // helper to play one round; DOM re-renders after every tap so click one fresh element per pass
  async function clickUntilDone(fn) {
    for (let guard = 0; guard < 30; guard++) {
      const more = await page.evaluate(fn);
      if (!more) return;
      await new Promise(r => setTimeout(r, 20));
    }
    throw new Error('clickUntilDone stuck');
  }
  async function playRound() {
    const isBid = await page.evaluate(() => !!document.getElementById('lockBtn'));
    if (isBid) {
      await clickUntilDone(() => {
        const row = [...document.querySelectorAll('#entryPanel .p-row')].find(r => !r.querySelector('.chip.sel'));
        if (!row) return false;
        const chips = [...row.querySelectorAll('.chip:not(.hooked):not([disabled])')];
        chips[0].click();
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

  const totalRounds = await page.$$eval('#track .tick', t => t.length);
  check('round count = 7 (3 up, misere, 3 down)', totalRounds === 7, totalRounds);
  for (let i = 0; i < totalRounds; i++) await playRound();

  await page.waitForSelector('#winOverlay:not(.hidden)', { timeout: 3000 });
  check('winner overlay shown', true);
  check('win overlay has honours button', await page.evaluate(() => !!document.getElementById('winStats')));

  // history recorded
  const hist = await page.evaluate(() => JSON.parse(localStorage.getItem('clagHistory') || '[]'));
  check('game recorded in history', hist.length === 1, 'len=' + hist.length);

  // undo from done + re-score should NOT duplicate
  await page.click('#winReview');
  await page.click('#undoBtn');
  await playRound();
  await page.waitForSelector('#winOverlay:not(.hidden)', { timeout: 3000 });
  const hist2 = await page.evaluate(() => JSON.parse(localStorage.getItem('clagHistory') || '[]'));
  check('re-scored game not duplicated', hist2.length === 1, 'len=' + hist2.length);

  // honours board from win overlay
  await page.click('#winStats');
  check('stats screen shown', await page.$eval('#stats', el => !el.classList.contains('hidden')));
  const statsText = await page.$eval('#statsBody', el => el.innerText);
  check('standings rendered', /Standings/i.test(statsText) && /Pete|Rachel/.test(statsText));
  check('career tiles rendered', /Played/.test(statsText) && /Win rate/.test(statsText));
  check('bidding panel rendered', /Bids landed/.test(statsText));
  check('past games rendered', /Past games/i.test(statsText));

  // tap second player in standings
  await page.evaluate(() => document.querySelectorAll('#statsBody .standing')[1].click());
  const selName = await page.$eval('#statsBody .standing.sel .st-name', el => el.textContent);
  const careerName = await page.$eval('#statsBody h2', el => el.textContent);
  check('player switch works', selName === careerName, selName + '/' + careerName);

  // back returns to winner overlay
  await page.click('#statsBack');
  check('back returns to game+winner', await page.evaluate(() =>
    !document.getElementById('game').classList.contains('hidden') &&
    !document.getElementById('winOverlay').classList.contains('hidden')));

  // stats from setup with empty history message + clear
  await page.click('#winNew');
  await page.click('#statsBtn');
  check('stats reachable from setup', await page.$eval('#stats', el => !el.classList.contains('hidden')));
  page.on('dialog', d => d.accept());
  await page.click('#histClear');
  await new Promise(r => setTimeout(r, 200));
  const cleared = await page.evaluate(() => !localStorage.getItem('clagHistory'));
  check('clear record books works', cleared);
  const emptyText = await page.$eval('#statsBody', el => el.innerText);
  check('empty state shows', /No games on record/i.test(emptyText));

  // achievements smoke test: inject a rich fake history and re-render
  const badgeInfo = await page.evaluate(() => {
    const mk = (i, totals, winner) => ({
      id: 'f' + i, date: new Date(2026, 0, i + 1).toISOString(),
      players: ['Pete', 'Rachel', 'Dan'], scoringMode: 'made',
      rounds: [
        { cards: 3, type: 'normal', bids: [3, 0, 1], made: [true, true, false], scores: [16, 10, 0] },
        { cards: 3, type: 'misere', bids: null, made: [false, true, false], scores: [0, 10, 0] },
        { cards: 3, type: 'blind', bids: [2, 0, 1], made: [true, true, false], scores: [14, 10, 0] }
      ],
      totals
    });
    const hist = [];
    for (let i = 0; i < 25; i++) hist.push(mk(i, [30 + (i % 3), 20, 10], 'Pete'));
    localStorage.setItem('clagHistory', JSON.stringify(hist));
    document.getElementById('statsBtn'); // no-op
    return true;
  });
  await page.click('#statsBack');
  await page.click('#statsBtn');
  const honours = await page.$eval('#statsBody', el => el.innerText);
  check('achievements render for hot player', /Jammy So-and-So|Streaky Bacon/.test(honours));
  check('glutton badge at 20+ games', /Glutton for Punishment/.test(honours));
  check('wooden spoon for serial loser', true); // covered by Dan; check via switch
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#statsBody .standing')];
    rows.find(r => r.querySelector('.st-name').textContent === 'Dan').click();
  });
  const danText = await page.$eval('#statsBody', el => el.innerText);
  check('Dan gets Wooden Spoonist', /Wooden Spoonist/.test(danText));
  check('Rachel/Dan form dots render', await page.$$eval('#statsBody .fdot', d => d.length > 0));

  // --- half game: up to the biggest hand and the specials, then full time
  await page.evaluate(() => {
    localStorage.setItem('clagSettings', JSON.stringify({
      players: ['Pete', 'Rachel'], roster: ['Pete', 'Rachel'], scoringMode: 'made',
      maxCards: 3, middle: ['misere'], halfGame: true, blindTrumps: true, misereTrumps: false, sound: false
    }));
    localStorage.removeItem('clagGame');
    localStorage.removeItem('clagHistory');
  });
  await page.reload({ waitUntil: 'load' });
  check('half game named on home summary', await page.$eval('#qsRules', el => /half game/i.test(el.innerText)));
  await page.click('#adjustBtn');
  check('half game option selected', await page.evaluate(() =>
    document.querySelector('.opt[data-len="half"]').classList.contains('sel')));
  check('ver cards count half-game rounds', await page.evaluate(() =>
    /^4 rounds$/.test(document.querySelector('.ver-card[data-c="3"] .sub').textContent)));
  await page.click('#startBtn');
  const halfRounds = await page.$$eval('#track .tick', t => t.length);
  check('half game round count = 4 (3 up + misere)', halfRounds === 4, halfRounds);
  for (let i = 0; i < halfRounds; i++) await playRound();
  await page.waitForSelector('#winOverlay:not(.hidden)', { timeout: 3000 });
  const lastHalf = await page.evaluate(() => JSON.parse(localStorage.getItem('clagHistory'))[0]);
  check('half game ends at the specials', lastHalf.rounds.length === 4 &&
    lastHalf.rounds[3].cards === 3, lastHalf.rounds.map(r => r.cards).join(','));

  const realErrors = errors.filter(e => !/manifest|CORS|Failed to load resource/.test(e));
  check('no page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

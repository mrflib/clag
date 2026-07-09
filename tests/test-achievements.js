const puppeteer = require('puppeteer-core');
let failures = 0;
const check = (n, ok, x) => { console.log((ok ? 'PASS' : 'FAIL') + '  ' + n + (x ? '  [' + x + ']' : '')); if (!ok) failures++; };

// fixture builders -----------------------------------------------------------
// one round, made mode. players fixed [A,B,C].
const R = (type, bids, made, cards = 5) => ({
  cards, type,
  bids: type === 'misere' ? null : bids,
  made, tricks: null,
  scores: made.map((m, i) => m ? (type === 'misere' ? 10 : 10 + 2 * (bids ? bids[i] : 0)) : 0)
});
let gid = 0;
const game = (players, rounds, extra = {}) => {
  const totals = players.map((_, i) =>
    rounds.reduce((a, r) => a + (r.scores ? r.scores[i] : 0), 0) + ((extra.adjust || [])[i] || 0));
  return Object.assign({
    id: 'fx' + (gid++), date: new Date(2026, 0, gid).toISOString(),
    players, scoringMode: 'made', rounds, totals, up: gid
  }, extra);
};
// a "neutral" game where winner wins, others split
const plainGame = (winnerIdx) => {
  const made = [false, false, false].map((_, i) => i === winnerIdx);
  return game(['A', 'B', 'C'], [
    R('normal', [1, 1, 1], made),
    R('normal', [1, 1, 1], [true, true, true]),
    R('normal', [1, 1, 1], made),
    R('normal', [1, 1, 1], made),
    R('normal', [1, 1, 1], made)
  ]);
};

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new'
  });
  const page = await browser.newPage();
  page.on('dialog', d => d.accept());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 390, height: 900 });
  await page.goto('file://' + require('path').resolve(__dirname, '../index.html'), { waitUntil: 'load' });

  // helper: load a history fixture, open player A's profile, return its text
  async function profileText(hist, who = 'A') {
    await page.evaluate((h) => {
      localStorage.clear();
      localStorage.setItem('clagHistory', JSON.stringify(h));
    }, hist);
    await page.reload({ waitUntil: 'load' });
    await page.click('#statsBtn');
    await page.evaluate((w) => {
      const rows = [...document.querySelectorAll('#statsBody .standing')];
      const r = rows.find(x => x.querySelector('.st-name').textContent === w);
      if (r) r.click();
    }, who);
    return page.$eval('#statsBody', el => el.innerText);
  }

  // --- Wilderness Years: A loses 5 straight (B wins all)
  let t = await profileText([1, 2, 3, 4, 5].map(() => plainGame(1)), 'A');
  check('Wilderness Years at 5 straight losses', /The Wilderness Years/.test(t));
  check('Participant not yet at 5 games', !/The Participant/.test(t));

  // --- Beginner's Luck + Jammy (A wins first 4 of 4... win rate 100%)
  t = await profileText([plainGame(0), plainGame(0), plainGame(0), plainGame(0)], 'A');
  check('Beginner\'s Luck on first-game win', /Beginner/.test(t));
  check('Jammy renamed (no So-and-So)', /Jammy(?!.*So-and-So)/.test(t) && !/So-and-So/.test(t));
  check('Streaky Bacon at 4 straight', /Streaky Bacon/.test(t));

  // --- Full Clag + Metronome + Show Pony + Century: A lands everything incl a 5-bid, 10 in a row
  const bigRounds = [];
  for (let k = 0; k < 10; k++) bigRounds.push(R('normal', [5, 0, 0], [true, false, false]));
  t = await profileText([game(['A', 'B', 'C'], bigRounds)], 'A');
  check('The Full Clag for a perfect game', /The Full Clag/.test(t));
  check('Metronome at 10 in a row', /Metronome/.test(t));
  check('Show Pony for landed 5-bid', /Show Pony/.test(t));
  check('Century Maker at 200', /Century Maker/.test(t));

  // --- One Job: A bids 1 and misses, five times (plus filler so not all missed)
  const oneJob = [];
  for (let k = 0; k < 5; k++) oneJob.push(R('normal', [1, 1, 1], [false, true, true]));
  t = await profileText([game(['A', 'B', 'C'], oneJob)], 'A');
  check('One Job at five missed ones', /One Job/.test(t));

  // --- Blind Panic: 5 blind rounds, A never lands
  const blinds = [];
  for (let k = 0; k < 5; k++) blinds.push(R('blind', [1, 1, 1], [false, true, true]));
  t = await profileText([game(['A', 'B', 'C'], blinds)], 'A');
  check('Blind Panic at 0-from-5 blind', /Blind Panic/.test(t));

  // --- Becky's Revenge: 3 landed becky bids
  const beckys = [];
  for (let k = 0; k < 3; k++) beckys.push(R('becky', [1, 1, 1], [true, false, false]));
  t = await profileText([game(['A', 'B', 'C'], beckys)], 'A');
  check('Becky\'s Revenge at 3 landed', /Becky/.test(t) && /Revenge/.test(t));

  // --- Diplomat: two draws (A and B tie for top twice)
  const drawGame = () => game(['A', 'B', 'C'], [
    R('normal', [1, 1, 0], [true, true, false]),
    R('normal', [1, 1, 0], [true, true, false])
  ]);
  t = await profileText([drawGame(), drawGame()], 'A');
  check('The Diplomat at two draws', /The Diplomat/.test(t));

  // --- Conscientious Objector: whole game bidding 0 (5+ bid rounds)
  const zeros = [];
  for (let k = 0; k < 5; k++) zeros.push(R('normal', [0, 1, 1], [true, true, true]));
  t = await profileText([game(['A', 'B', 'C'], zeros)], 'A');
  check('Conscientious Objector on all-nought game', /Conscientious Objector/.test(t));

  // --- Lazarus: A last at half time, wins overall
  const laz = game(['A', 'B', 'C'], [
    R('normal', [0, 2, 2], [false, true, true]),   // half 1: A 0, B 14, C 14
    R('normal', [5, 0, 0], [true, false, false]),  // A 20
    R('normal', [5, 0, 0], [true, false, false])   // A 40 wins
  ]);
  t = await profileText([laz], 'A');
  check('Lazarus: last at half, won anyway', /Lazarus/.test(t));

  // --- Participant + Slow Burner: 9 losses then first win in game 10... Participant needs 10+ games 0 wins; use separate fixtures
  t = await profileText([...Array(10)].map(() => plainGame(1)), 'A');
  check('The Participant at 10 winless', /The Participant/.test(t));
  const slow = [...Array(9)].map(() => plainGame(1)); slow.push(plainGame(0));
  t = await profileText(slow, 'A');
  check('Slow Burner for first win in game 10', /Slow Burner/.test(t));

  // --- Prodigal: away spell with a close (rejoin)
  const prodigal = game(['A', 'B', 'C'], [
    R('normal', [1, 1, 1], [true, true, true]),
    R('normal', [null, 1, 1], [null, true, true]),
    R('normal', [1, 1, 1], [true, true, true])
  ], { away: [[{ from: 1, to: 2 }], [], []], joinedAt: [0, 0, 0], adjust: [0, 0, 0] });
  t = await profileText([prodigal], 'A');
  check('The Prodigal after flip + rejoin', /The Prodigal/.test(t));
  check('Table Flipper also held (spell counts as flip)', /The Table Flipper/.test(t));

  // --- Long Count: 1000 career points
  const grind = [...Array(9)].map(() => {
    const rs = [];
    for (let k = 0; k < 6; k++) rs.push(R('normal', [5, 0, 0], [true, true, true]));
    return game(['A', 'B', 'C'], rs); // A: 6*20=120/game
  });
  t = await profileText(grind, 'A');
  check('The Long Count at 1000+ career points', /The Long Count/.test(t));

  // --- Nemesis line: A beaten by B 5 times
  t = await profileText([...Array(5)].map(() => plainGame(1)), 'A');
  check('Nemesis line shows', /Nemesis/.test(t) && /beaten by them 5 times/.test(t), t.match(/Nemesis[^\n]*/)?.[0]);

  // --- de-smugged copy: banned words nowhere in the cabinet
  await page.click('#segTrophy');
  const cab = await page.$eval('#statsBody', el => el.innerText);
  check('no smug words in catalogue', !/allegedly|apparently|insufferab/i.test(cab));
  check('cabinet has 33 honours', (cab.match(/of 33 honours/i) || []).length === 1);

  // --- announcements: play a real quick game and see "Into the book"
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('clagSettings', JSON.stringify({
      players: ['Pete', 'Rachel'], roster: ['Pete', 'Rachel'], scoringMode: 'made',
      maxCards: 3, middle: ['misere'], blindTrumps: true, misereTrumps: false, sound: false, testMode: false
    }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');
  async function clickUntilDone(fn) {
    for (let g = 0; g < 40; g++) { const more = await page.evaluate(fn); if (!more) return; await new Promise(r => setTimeout(r, 20)); }
    throw new Error('stuck');
  }
  const total = await page.$$eval('#track .tick', t2 => t2.length);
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
  const winText = await page.$eval('#winOverlay', el => el.innerText);
  // everyone landed every bid in a 7-round game -> Full Clag + Beginner's Luck for the winner at minimum
  check('full-time announcements appear', /into the book/i.test(winText) && /earns/i.test(winText),
    (winText.match(/earns[^\n]*/) || [])[0]);

  const realErrors = errors.filter(e => !/manifest|CORS|Failed to load/.test(e));
  check('no page errors', realErrors.length === 0, realErrors.slice(0, 2).join('|'));

  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL ACHIEVEMENT TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

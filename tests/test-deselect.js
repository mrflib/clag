const puppeteer = require('puppeteer-core');
let failures = 0;
const check = (n, ok, x) => { console.log((ok ? 'PASS' : 'FAIL') + '  ' + n + (x ? '  [' + x + ']' : '')); if (!ok) failures++; };

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new'
  });
  const page = await browser.newPage();
  page.on('dialog', d => d.accept());
  await page.setViewport({ width: 390, height: 844 });
  await page.goto('file://' + require('path').resolve(__dirname, '../index.html'), { waitUntil: 'load' });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('clagSettings', JSON.stringify({
      players: ['Pete', 'Rachel', 'Dan'], roster: ['Pete', 'Rachel', 'Dan'], scoringMode: 'made',
      maxCards: 3, middle: ['misere'], blindTrumps: true, misereTrumps: false, sound: false, testMode: false
    }));
    localStorage.removeItem('clagGame');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');

  // bid chip: select then tap again to deselect
  const bidState = await page.evaluate(async () => {
    const chipFor = (row, v) => [...document.querySelectorAll('#entryPanel .p-row')][row]
      .querySelector(`.chip[data-v="${v}"]`);
    chipFor(0, 1).click();
    await new Promise(r => setTimeout(r, 30));
    const afterSelect = !!document.querySelector('#entryPanel .p-row .chip.sel');
    chipFor(0, 1).click(); // same chip again
    await new Promise(r => setTimeout(r, 30));
    const afterDeselect = !!document.querySelector('#entryPanel .p-row .chip.sel');
    return { afterSelect, afterDeselect };
  });
  check('bid chip selects', bidState.afterSelect);
  check('bid chip deselects on second tap', !bidState.afterDeselect);

  // still can pick a different value after deselect, and lock stays disabled until all set
  const lockDisabled = await page.evaluate(() => document.getElementById('lockBtn').disabled);
  check('lock disabled with no bids', lockDisabled);

  // made/missed: select then tap again to deselect
  await page.evaluate(async () => {
    [...document.querySelectorAll('#entryPanel .p-row')].forEach((row, i) => {}); // noop
    const rows = () => [...document.querySelectorAll('#entryPanel .p-row')];
    // set all bids (respect hook by picking first allowed)
    for (let g = 0; g < 10; g++) {
      const row = rows().find(r => !r.querySelector('.chip.sel'));
      if (!row) break;
      row.querySelectorAll('.chip:not(.hooked):not([disabled])')[0].click();
      await new Promise(r => setTimeout(r, 20));
    }
    document.getElementById('lockBtn').click();
  });
  const madeState = await page.evaluate(async () => {
    const yes = () => document.querySelector('#entryPanel .p-row .mm.yes');
    yes().click();
    await new Promise(r => setTimeout(r, 30));
    const afterSelect = !!document.querySelector('#entryPanel .mm.sel');
    yes().click();
    await new Promise(r => setTimeout(r, 30));
    const afterDeselect = !!document.querySelector('#entryPanel .mm.sel');
    return { afterSelect, afterDeselect };
  });
  check('made button selects', madeState.afterSelect);
  check('made button deselects on second tap', !madeState.afterDeselect);

  // tricks mode deselect
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('clagSettings'));
    s.scoringMode = 'tricks'; localStorage.setItem('clagSettings', JSON.stringify(s));
    localStorage.removeItem('clagGame');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('#startBtn');
  await page.evaluate(async () => {
    const rows = () => [...document.querySelectorAll('#entryPanel .p-row')];
    for (let g = 0; g < 10; g++) {
      const row = rows().find(r => !r.querySelector('.chip.sel'));
      if (!row) break;
      row.querySelectorAll('.chip:not(.hooked):not([disabled])')[0].click();
      await new Promise(r => setTimeout(r, 20));
    }
    document.getElementById('lockBtn').click();
  });
  const trickState = await page.evaluate(async () => {
    const chip = () => [...document.querySelectorAll('#entryPanel .p-row')][0].querySelector('.chip[data-v="1"]');
    chip().click();
    await new Promise(r => setTimeout(r, 30));
    const afterSelect = !!document.querySelector('#entryPanel .chip.sel');
    chip().click();
    await new Promise(r => setTimeout(r, 30));
    const afterDeselect = !!document.querySelector('#entryPanel .chip.sel');
    return { afterSelect, afterDeselect };
  });
  check('trick chip selects', trickState.afterSelect);
  check('trick chip deselects on second tap', !trickState.afterDeselect);

  await browser.close();
  console.log(failures ? '\n' + failures + ' FAILURES' : '\nALL DESELECT TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });

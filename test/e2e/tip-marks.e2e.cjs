// Browser test: a collection's reading tip marked in the reader, outside the
// page only. The volume (a demo comic of 20 pages) has a tip in two parts,
// pages 5–8 and 12–14. Opened from the collection, the reader shows, with its
// controls, where it is in the part ("1 of 4 · to p. 8") or where the next part
// starts; a short note says when a part ends (once, and it can be turned off);
// the page strip frames the tip's pages and names each part's first page, and
// its slider shows the parts. A comic without a tip shows none of it. Run after
// `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/tip-marks.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const { png, cbz } = require('./test-files.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + detail : ''}`);

const book = cbz(Array.from({ length: 20 }, (_, index) => [`page${String(index + 1).padStart(3, '0')}.png`, png(300, 450, [[200, 60, 60], [60, 160, 90]][index % 2])]));
const MB = 1024 * 1024;
const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], settings: { language: 'en' },
  comics: [
    { id: 'demo:omni', name: 'X-Men Omnibus Vol 2.cbz', size: 900 * MB, path: 'Marvel/X-Men', source: 'demo', format: 'cbz', metadata: { title: 'X-Men Omnibus Vol 2' }, addedAt: '2026-12-01T10:00:00.000Z' },
    { id: 'demo:next', name: 'Uncanny X-Men 146.cbz', size: 30 * MB, path: 'Marvel/X-Men', source: 'demo', format: 'cbz', metadata: { title: 'Uncanny X-Men 146' }, addedAt: '2026-12-01T10:00:00.000Z' },
  ],
  collections: [{ id: 'collection:dofp', name: 'Days of Future Past', ordered: true, comicIds: ['demo:omni', 'demo:next'], missing: [], tipsAt: '2026-12-20T10:00:00.000Z', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z',
    notes: { 'demo:omni': { text: 'Read pages 5 to 8 (#141) and 12 to 14 (#145).', chapter: 'Uncanny X-Men #141', page: 5, endPage: 8,
      parts: [{ page: 5, endPage: 8, chapter: 'Uncanny X-Men #141' }, { page: 12, endPage: 14, chapter: 'Uncanny X-Men #145' }] } } }] };

(async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    await context.addInitScript(seed => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); sessionStorage.setItem('seeded', '1'); }
      window.__notes = [];
      new MutationObserver(() => { const note = document.querySelector('#reader-tip-note:not([hidden])'); if (note && note.textContent !== window.__notes.at(-1)) window.__notes.push(note.textContent); })
        .observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
    }, library);
    await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(APP); await page.waitForSelector('[data-view="collections"]:visible'); await page.waitForTimeout(600);
    const badge = () => page.evaluate(() => { const node = document.querySelector('#reader-tip-badge'); return node && !node.hidden ? node.textContent : ''; });
    const pageNumber = () => page.locator('#reader-page-input').inputValue().catch(() => '');
    const turn = async (key = 'ArrowRight', times = 1) => { for (let step = 0; step < times; step++) { await page.keyboard.press(key); await page.waitForTimeout(700); } };
    const openFromTip = async () => {
      await page.click('[data-view="collections"]:visible'); await page.waitForTimeout(400);
      await page.click('.collection-card[aria-label="Days of Future Past"]'); await page.waitForSelector('[data-tip-open="5"]');
      await page.click('[data-tip-open="5"]');
      await page.waitForFunction(() => document.querySelector('#reader')?.open && document.querySelector('#reader-image')?.naturalWidth > 0, null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(900); await page.focus('#reader-stage').catch(() => {});
    };
    const close = async () => { await page.evaluate(() => document.querySelector('#reader-close').click()); await page.waitForFunction(() => !document.querySelector('#reader')?.open).catch(() => {}); await page.waitForTimeout(400); };

    // 1. Opened from the collection, at the tip's first page.
    await openFromTip();
    check(await pageNumber() === '5' && await badge() === '✦ 1 of 4 · to p. 8', 'at the first page of the tip: "1 of 4 · to p. 8"', `${await pageNumber()} ${await badge()}`);
    const hiddenWhileReading = await page.evaluate(() => getComputedStyle(document.querySelector('#reader-tip-badge')).display === 'none' && document.querySelector('#reader').classList.contains('reader-immersive'));
    check(hiddenWhileReading, 'nothing over the page while reading: the badge shows only with the controls');
    await page.evaluate(() => document.querySelector('#reader-restore-controls')?.click()); await page.waitForTimeout(500);
    const placed = await page.evaluate(() => {
      const node = document.querySelector('#reader-tip-badge'), bar = document.querySelector('.reader-toolbar'), line = document.querySelector('#reader-status');
      const box = node.getBoundingClientRect(), barBox = bar.getBoundingClientRect(), lineBox = line.getBoundingClientRect();
      const clear = lineBox.height > 0 ? box.bottom <= lineBox.top + 1 || box.top >= lineBox.bottom - 1 : true;
      return { shown: getComputedStyle(node).display !== 'none', above: box.bottom <= barBox.top + 1, clear, line: line.textContent.slice(0, 40), inside: box.left >= 0 && box.right <= document.documentElement.clientWidth };
    });
    check(placed.shown && placed.above && placed.clear && placed.inside, 'with the controls: right above the bottom bar, clear of its line of text, inside the screen', JSON.stringify(placed));
    await page.focus('#reader-stage').catch(() => {});
    await turn('ArrowRight', 3);
    check(await pageNumber() === '8' && await badge() === '✦ 4 of 4 · to p. 8', 'its place in the part, page by page', `${await pageNumber()} ${await badge()}`);
    check(!(await page.evaluate(() => window.__notes.length)), 'no note inside the part');
    await turn();
    const notes = await page.evaluate(() => window.__notes);
    check(await pageNumber() === '9' && notes.at(-1) === '✦ End of this part · next: p. 12', 'past the part\'s last page: a short note with where the next part starts', JSON.stringify(notes));
    check(await badge() === '✦ next: p. 12', 'and the badge says where to go', await badge());
    const noteBox = await page.evaluate(() => { const node = document.querySelector('#reader-tip-note'); const box = node.getBoundingClientRect(); return { inside: box.left >= 0 && box.right <= document.documentElement.clientWidth, top: Math.round(box.top) }; });
    check(noteBox.inside, 'the note fits the small screen', JSON.stringify(noteBox));
    await page.waitForTimeout(3200);
    check(await page.evaluate(() => document.querySelector('#reader-tip-note').hidden), 'and goes away by itself');
    await turn('ArrowRight', 3);
    check(await pageNumber() === '12' && await badge() === '✦ 1 of 3 · to p. 14', 'the second part', `${await pageNumber()} ${await badge()}`);
    await turn('ArrowRight', 3);
    check(await pageNumber() === '15' && (await page.evaluate(() => window.__notes)).at(-1) === '✦ End of the tip · next: Uncanny X-Men 146' && await badge() === '✦ End of the tip',
      'past the last part: the tip is over, and the next comic of the collection is named', JSON.stringify(await page.evaluate(() => window.__notes)));
    const before = await page.evaluate(() => window.__notes.length);
    await turn('ArrowLeft'); await turn('ArrowRight');
    check(await page.evaluate(() => window.__notes.length) === before, 'each part\'s note shows once');

    // 2. The page strip and its slider.
    await page.evaluate(() => document.querySelector('#reader-navigate').click());
    await page.waitForSelector('#reader-thumb-strip', { timeout: 5000 }).catch(() => {});
    const strip = await page.evaluate(() => [...document.querySelectorAll('#reader-thumb-strip .reader-thumb')].map(cell => ({ page: Number(cell.dataset.page) + 1, tip: cell.dataset.tip || '', mark: cell.querySelector('.reader-thumb-tip')?.textContent || '' })));
    const tipPages = strip.filter(cell => cell.tip === 'start' || cell.tip === 'in').map(cell => cell.page);
    check(JSON.stringify(tipPages) === JSON.stringify([5, 6, 7, 8, 12, 13, 14]) && strip.filter(cell => cell.tip === 'out').length === 13, 'the strip frames the tip\'s pages and fades the rest', JSON.stringify(tipPages));
    check(JSON.stringify(strip.filter(cell => cell.mark).map(cell => [cell.page, cell.mark])) === JSON.stringify([[5, '#141'], [12, '#145']]), 'each part\'s first page is named', JSON.stringify(strip.filter(cell => cell.mark)));
    const track = await page.evaluate(() => [...document.querySelectorAll('#reader-tip-track span')].map(span => [span.style.left, span.style.width]));
    check(track.length === 2 && track[0][0] === '20%' && track[0][1] === '20%' && track[1][0] === '55%' && track[1][1] === '15%', 'under the slider, the two parts in green', JSON.stringify(track));
    check(await page.evaluate(() => getComputedStyle(document.querySelector('#reader-tip-badge')).display === 'none'), 'the badge steps aside while a panel is open');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    if (await page.locator('.reader-popup').count()) await page.evaluate(() => [...document.querySelectorAll('.reader-popup button')].find(button => /Cancel/.test(button.textContent))?.click());
    await page.waitForTimeout(300);

    // 3. The notes can be turned off (with the other reading options).
    await page.evaluate(() => document.querySelector('#reader-appearance').click());
    await page.waitForSelector('#reader-tip-notices', { timeout: 5000 }).catch(() => {});
    const label = await page.evaluate(() => document.querySelector('#reader-tip-notices')?.closest('label')?.firstChild?.textContent || '');
    check(label === 'Reading tip notices (end of each part)' && await page.locator('#reader-tip-notices').inputValue() === 'on', 'the switch is with the reading options, on at first', label);
    await page.selectOption('#reader-tip-notices', 'off'); await page.waitForTimeout(600);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    // Even after the app is opened again.
    await close(); await page.reload(); await page.waitForSelector('[data-view="collections"]:visible'); await page.waitForTimeout(800);
    await openFromTip();
    await page.evaluate(() => { window.__notes = []; });
    await turn('ArrowRight', 4);
    check(await pageNumber() === '9' && !(await page.evaluate(() => window.__notes.length)) && await badge() === '✦ next: p. 12', 'turned off, no note, even after the app is opened again (the badge stays)', `${await pageNumber()} ${JSON.stringify(await page.evaluate(() => window.__notes))}`);
    await page.evaluate(() => document.querySelector('#reader-appearance').click()); await page.waitForSelector('#reader-tip-notices', { timeout: 5000 }).catch(() => {});
    check(await page.locator('#reader-tip-notices').inputValue().catch(() => '') === 'off', 'and the switch stays off');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await close();

    // 4. A comic without a tip shows none of it.
    await page.click('.collection-card[aria-label="Days of Future Past"]').catch(() => {});
    await page.click('[data-view="collections"]:visible').catch(() => {}); await page.waitForTimeout(300);
    await page.click('.collection-card[aria-label="Days of Future Past"]'); await page.waitForTimeout(400);
    await page.locator('main button[aria-label$="Uncanny X-Men 146"]').first().click();
    await page.waitForFunction(() => document.querySelector('#reader')?.open && document.querySelector('#reader-title').textContent === 'Uncanny X-Men 146', null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(900);
    check(await badge() === '' && !(await page.evaluate(() => document.querySelector('#reader-tip-note').textContent && !document.querySelector('#reader-tip-note').hidden)), 'a comic without a tip: no marks', await badge());
    await page.evaluate(() => document.querySelector('#reader-navigate').click()); await page.waitForTimeout(500);
    check(await page.evaluate(() => !document.querySelector('[data-tip]') && !document.querySelector('#reader-tip-track')), 'and nothing in its page strip');
    check(!errors.length, 'no page errors', errors.join(' | '));
    await context.close();
  } catch (error) { results.push('SCRIPT ERROR ' + (error.stack || error)); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

// Browser test: Organize MEGA. From Settings, the comics already read that are
// still outside the read folder, folder by folder (whole folders first), with
// their names; a read folder can be chosen; the list is copied or sent as a
// PDF. It is only a list: MEGA is not even connected here. Run after
// `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/organize-mega.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const fs = require('fs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${ok || !detail ? '' : ' — ' + String(detail).slice(0, 400)}`);

const mega = (handle, path) => ({ id: 'mega:' + handle, name: path.split('/').pop(), size: 5000 + handle.length, path, source: 'mega', format: path.split('.').pop(), metadata: { title: path.split('/').pop().replace(/\.\w+$/, '') }, addedAt: '2026-12-01T10:00:00.000Z' });
const comics = [
  mega('x1', 'COMICS/READING/ULTIMATE X-MEN/Ultimate X-Men 001.cbr'), mega('x2', 'COMICS/READING/ULTIMATE X-MEN/Ultimate X-Men 002.cbr'),
  mega('v1', 'COMICS/READING/ULTIMATE VISION/Ultimate Vision 001.cbr'), mega('v2', 'COMICS/READING/ULTIMATE VISION/Ultimate Vision 002.cbr'), mega('v3', 'COMICS/READING/ULTIMATE VISION/Ultimate Vision 003.cbr'),
  mega('w1', 'COMICS/READING/WANTED/Wanted 001.cbz'),
  mega('s1', 'COMICS/READ/SAGA/Saga 001.cbz'), mega('s2', 'COMICS/READ/SAGA/Saga 002.cbz'),
  mega('n1', 'COMICS/Não lidos/Novo 001.cbz'),
];
const done = day => ({ page: 21, panel: 0, pageCount: 22, status: 'finished', updatedAt: `2026-12-${day}T10:00:00.000Z` });
const progress = { 'mega:x1': done(10), 'mega:x2': done(11), 'mega:v1': done(12), 'mega:w1': done(13), 'mega:s1': done(1), 'mega:s2': done(2), 'mega:n1': done(14),
  'mega:v2': { page: 4, panel: 0, pageCount: 22, status: 'reading', updatedAt: '2026-12-15T10:00:00.000Z' } };
const library = { version: 1, progress, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections: [], comics, settings: { language: 'en' } };

(async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true, acceptDownloads: true });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(APP).origin }).catch(() => {});
    await context.addInitScript(seed => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); sessionStorage.setItem('seeded', '1'); } }, library);
    // Nothing may reach MEGA from this screen.
    let megaCalls = 0;
    await context.route(/https:\/\/[^/]*mega\.(co\.)?nz\//, route => { megaCalls++; return route.abort(); });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(APP); await page.waitForSelector('[data-view="settings"]:visible'); await page.waitForTimeout(600);
    await page.click('[data-view="settings"]:visible'); await page.waitForTimeout(400);
    check(await page.locator('[data-open-tidy]').count() === 1, 'Settings has the Organize MEGA row');
    const callsBefore = megaCalls;
    await page.click('[data-open-tidy]'); await page.waitForSelector('[data-tidy-summary]');
    await page.waitForTimeout(300);
    const summary = await page.locator('[data-tidy-summary]').textContent();
    check(summary === '5 read comics in 4 folders · 3 folders read whole', 'the summary counts what is out of place', summary);
    const paths = await page.locator('.tidy-folder').evaluateAll(nodes => nodes.map(node => node.dataset.tidyPath + ' | ' + node.querySelector('.tidy-count').textContent + (node.classList.contains('is-whole') ? ' | whole' : '')));
    check(JSON.stringify(paths) === JSON.stringify(['COMICS / READING / ULTIMATE X-MEN | 2 of 2 read | whole', 'COMICS / Não lidos | 1 of 1 read | whole', 'COMICS / READING / WANTED | 1 of 1 read | whole', 'COMICS / READING / ULTIMATE VISION | 1 of 3 read']),
      'folders read whole first, then by how many are read; the READ folder is left out', JSON.stringify(paths));
    check(/all read — you can move the whole folder/.test(await page.locator('.tidy-folder.is-whole').first().innerText()), 'a whole folder says it can be moved whole');
    await page.locator('.tidy-folder summary').first().click(); await page.waitForTimeout(200);
    const names = await page.locator('.tidy-folder').first().locator('li').allTextContents();
    check(JSON.stringify(names) === JSON.stringify(['Ultimate X-Men 001.cbr', 'Ultimate X-Men 002.cbr']), 'opening a folder shows the names of the read comics', JSON.stringify(names));
    const options = await page.locator('[data-tidy-folder] option').allTextContents();
    check(options.length === 2 && /Automatic/.test(options[0]) && options[1] === 'COMICS / READ', 'the read folder is found by its name, and can be chosen', JSON.stringify(options));
    // Copy.
    await page.click('[data-tidy-copy]'); await page.waitForTimeout(400);
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    check(/COMICS \/ READING \/ ULTIMATE X-MEN — 2 of 2 read \(all read\)/.test(copied) && /Ultimate Vision 001\.cbr/.test(copied) && !/Saga/.test(copied), 'the list is copied as plain text', copied);
    // Sent as a PDF (here: saved as a download, where no share sheet exists).
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }).catch(() => null), page.click('[data-tidy-send]')]);
    let pdf = '';
    if (download) { const file = await download.path(); pdf = fs.readFileSync(file).toString('latin1'); }
    check(download && /^CloudPanels-organize-MEGA-\d{4}-\d\d-\d\d-\d{4}\.pdf$/.test(download.suggestedFilename()), 'the PDF has a clear name', download?.suggestedFilename());
    check(pdf.startsWith('%PDF-') && /ULTIMATE X-MEN/.test(pdf) && /Wanted 001\.cbz/.test(pdf) && /2 of 2 read/.test(pdf), 'the PDF holds the folders and the comics', pdf.slice(0, 80));
    // Another read folder chosen: what is in it is left out, the rest is listed.
    await page.selectOption('[data-tidy-folder]', 'COMICS / READ'); await page.waitForTimeout(300);
    const chosen = await page.locator('[data-tidy-summary]').textContent();
    check(chosen === '5 read comics in 4 folders · 3 folders read whole', 'choosing the same READ folder keeps the same list', chosen);
    await page.click('#modal-content .icon-button'); await page.waitForTimeout(200);
    await page.click('[data-open-tidy]'); await page.waitForSelector('[data-tidy-summary]');
    const stored = await page.locator('[data-tidy-folder]').inputValue();
    check(stored === 'COMICS / READ', 'the chosen read folder is kept', stored);
    check(megaCalls === callsBefore, 'nothing was sent to MEGA', megaCalls - callsBefore);
    // Small phone: the dialog fits, its list scrolls inside it.
    const box = await page.evaluate(() => { const r = document.querySelector('#modal').getBoundingClientRect(); return { left: r.left, right: r.right, width: innerWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
    check(box.left >= 0 && box.right <= box.width + 1 && box.overflow <= 1, 'the dialog fits a small phone', JSON.stringify(box));
    check(!errors.length, 'no page errors', errors.join(' | '));
    await context.close();
    // Everything read already in place (another device, the comics moved in MEGA).
    const moved = { ...library, comics: comics.map(comic => progress[comic.id]?.status === 'finished' ? { ...comic, path: 'COMICS/READ/' + comic.path.split('/').pop() } : comic) };
    const other = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    await other.addInitScript(seed => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); sessionStorage.setItem('seeded', '1'); } }, moved);
    await other.route(/https:\/\/[^/]*mega\.(co\.)?nz\//, route => route.abort());
    const second = await other.newPage();
    await second.goto(APP); await second.waitForSelector('[data-view="settings"]:visible'); await second.waitForTimeout(500);
    await second.click('[data-view="settings"]:visible'); await second.waitForTimeout(300);
    await second.click('[data-open-tidy]'); await second.waitForSelector('[data-tidy-summary]');
    const tidy = await second.locator('[data-tidy-summary]').textContent();
    check(/^All tidy/.test(tidy) && await second.locator('[data-tidy-send]').isHidden(), 'when everything read is in place it says so', tidy);
    await other.close();
  } catch (error) { results.push('SCRIPT ERROR ' + (error.stack || error)); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

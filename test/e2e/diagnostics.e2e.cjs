// Browser test: the diagnostics' black box and Settings → Diagnostics → Email
// report. The black box keeps a note of what the app is doing (no comic names);
// an earlier session that ended without going to the background, and a freeze
// the app comes out of, are recorded; leaving the app or reloading it is not
// taken for a crash, nor is the iPad app going to the app switcher. Email report makes a PDF: given to the iPad app's
// "shareFile" handler (a stand-in here), or else saved as a file. Run after
// `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/diagnostics.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 200) : ''}`);
const comic = (id, folder, n) => ({ id, name: `${folder} 0${n}.cbz`, size: 42330, path: `Marvel/${folder}`, source: 'demo', format: 'cbz', metadata: { title: `${folder} 0${n}` }, addedAt: '2026-11-01T10:00:00.000Z' });
const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], settings: { language: 'en' },
  comics: [comic('demo:a1', 'Alpha', 1), comic('demo:a2', 'Alpha', 2)], collections: [] };
const entries = page => page.evaluate(() => JSON.parse(localStorage.getItem('cloudpanels-diagnostics-v1') || '[]'));
const note = page => page.evaluate(() => JSON.parse(localStorage.getItem('cloudpanels-black-box-v1') || 'null'));
const pdfLooksRight = bytes => bytes.subarray(0, 8).toString('latin1') === '%PDF-1.7' && bytes.subarray(-6).toString('latin1') === '%%EOF\n'
  && /\/EmbeddedFiles << \/Names \[\(report\.json\)/.test(bytes.toString('latin1')) && /\(CloudPanels - diagnostic report\) Tj/.test(bytes.toString('latin1'));

(async () => {
  const browser = await chromium.launch();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cloudpanels-diagnostics-'));
  try {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, acceptDownloads: true });
    await context.addInitScript(seed => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed));
        // The last note of a session that ended without going to the background.
        localStorage.setItem('cloudpanels-black-box-v1', JSON.stringify({ alive: true, at: '2026-12-07T23:05:31.000Z', uptime: 900000, version: 'IPAD · 0.9.56', visible: 'visible', labels: 'reader', reader: { open: true, page: 12, pages: 40, loading: true } }));
        sessionStorage.setItem('seeded', '1');
      }
      if (sessionStorage.getItem('native') === '1') window.webkit = { messageHandlers: { shareFile: { postMessage: message => { window.__posted = message; } } } };
    }, library);
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(APP); await page.waitForSelector('[data-view="settings"]:visible'); await page.waitForTimeout(4600);
    let list = await entries(page);
    const ended = list.find(entry => entry.where === 'ended-unexpectedly');
    check(Boolean(ended), 'an earlier unexpected end is recorded at start');
    check(/"page":12/.test(ended?.extra || '') && /"loading":true/.test(ended?.extra || ''), 'with the last note of that session', ended?.extra);
    let kept = await note(page);
    check(kept?.alive === true && kept.reader?.open === false && /0\.9\.\d+/.test(kept.version), 'the black box keeps a note while the app is in view', JSON.stringify(kept)?.slice(0, 160));
    // Reading: the note says where, without the comic's name.
    await page.locator('main button.folder-open', { hasText: 'Marvel' }).first().click(); await page.waitForTimeout(400);
    await page.locator('main button[aria-label$="Alpha 01"]').first().click();
    await page.waitForFunction(() => document.querySelector('#reader')?.open && document.querySelector('#reader-title').textContent === 'Alpha 01', null, { timeout: 15000 });
    await page.waitForTimeout(900); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(4800);
    kept = await note(page);
    check(kept?.reader?.open === true && kept.reader.page === 1 && kept.reader.pages === 3, 'while reading, the note says the page', JSON.stringify(kept?.reader));
    check(!JSON.stringify(kept).includes('Alpha'), 'no comic names in it');
    // A freeze the app comes out of.
    await page.evaluate(() => { const end = performance.now() + 8000; while (performance.now() < end) { /* busy */ } });
    await page.waitForTimeout(5000);
    const frozen = (await entries(page)).find(entry => entry.where === 'frozen');
    check(/at least \d+ seconds/.test(frozen?.message || '') && /"open":true/.test(frozen?.extra || ''), 'a freeze is recorded, with what the reader was doing', frozen?.message);
    // Leaving the app and coming back.
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    check((await note(page))?.alive === false, 'leaving the app marks a clean pause');
    await page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
    check((await note(page))?.alive === true, 'coming back marks it alive again');
    // The iPad app out of the front (the app switcher) while the page is still in view: a clean pause too, kept.
    await page.evaluate(() => window.dispatchEvent(new Event('cloudpanels-inactive'))); await page.waitForTimeout(4600);
    check((await note(page))?.alive === false, 'out of the front on the iPad: a clean pause, kept while there');
    await page.evaluate(() => window.dispatchEvent(new Event('cloudpanels-active')));
    check((await note(page))?.alive === true, 'back in front: alive again');
    await page.evaluate(() => document.querySelector('#reader-close').click()); await page.waitForTimeout(500);
    // Email report, with no iPad handler: saved as a PDF.
    await page.click('[data-view="settings"]:visible'); await page.waitForTimeout(500);
    const send = page.locator('main button', { hasText: 'Email report' });
    check(await send.count() === 1 && await page.locator('main button', { hasText: 'Copy report' }).count() === 1, 'Settings → Diagnostics has Email report next to Copy report');
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), send.click()]);
    const saved = path.join(folder, 'saved.pdf'); await download.saveAs(saved);
    check(/^CloudPanels-diagnostics-\w+-\d{4}-\d\d-\d\d-\d{4}\.pdf$/.test(download.suggestedFilename()) && pdfLooksRight(fs.readFileSync(saved)), 'without a share sheet it is saved as a PDF', download.suggestedFilename());
    // With the iPad handler: Mail gets the PDF, a subject and a short text. Reloading is not a crash.
    await page.evaluate(() => sessionStorage.setItem('native', '1')); await page.reload(); await page.waitForSelector('[data-view="settings"]:visible'); await page.waitForTimeout(800);
    await page.click('[data-view="settings"]:visible'); await page.waitForTimeout(500);
    await page.locator('main button', { hasText: 'Email report' }).click(); await page.waitForTimeout(500);
    const posted = await page.evaluate(() => window.__posted || null);
    check(posted?.mime === 'application/pdf' && posted?.mail === true && Array.isArray(posted?.to) && /\.pdf$/.test(posted?.name || ''), 'in the iPad app, the file goes to Mail', posted?.name);
    check(/^CloudPanels — Diagnostics — /.test(posted?.subject || '') && /The PDF is attached/.test(posted?.text || ''), 'with a subject and a short text', posted?.subject);
    check(Boolean(posted?.data) && pdfLooksRight(Buffer.from(posted.data, 'base64')), 'the PDF it gets is whole');
    list = await entries(page);
    check(list.filter(entry => entry.where === 'ended-unexpectedly').length === 1, 'reloading the app is not taken for an unexpected end', list.map(entry => entry.where).join(', '));
    check(errors.length === 0, 'no page errors', errors.join(' | '));
    await context.close();
  } catch (error) { results.push('SCRIPT ERROR ' + String(error.stack || error).split('\n').slice(0, 3).join(' ')); }
  finally { fs.rmSync(folder, { recursive: true, force: true }); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

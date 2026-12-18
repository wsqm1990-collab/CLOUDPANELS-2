// Browser test: automatic offline. The real app (dist/) reads comics from a
// fake MEGA server that uses MEGA's real encryption (and serves the files,
// encrypted, by byte range). With automatic offline on, the comic being read
// and the next two are kept on the device (the open one from the reader's
// memory, not downloaded twice); a finished one is let go; a copy he keeps
// becomes his; turning it off deletes only its own copies. Run after
// `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/auto-offline.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const { randomBytes, createCipheriv } = require('crypto');
const path = require('path');
const { comicFile } = require('./test-files.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const e64 = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${ok || detail === '' ? '' : ' — ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400)}`);

async function fakeMega() {
  const SDK = await import(path.join(__dirname, '../../src/megajs-browser.js'));
  const masterKey = randomBytes(16);
  const helper = SDK.Storage.fromJSON({ key: e64(masterKey), sid: 'x', options: { keepalive: false } });
  const AES = helper.aes.constructor, master = helper.aes, nodes = new Map(), files = new Map();
  const attrs = (key, name) => { const p = Buffer.from('MEGA' + JSON.stringify({ n: name })), a = Buffer.alloc(Math.ceil(p.length / 16) * 16); p.copy(a); new AES(Buffer.from(key)).encryptCBC(a); return e64(a); };
  const folder = (h, p, name) => { const k = randomBytes(16), s = Buffer.from(k); master.encryptECB(s); nodes.set(h, { h, p, t: 1, u: 'user0001', ts: 1, k: `user0001:${e64(s)}`, a: attrs(k, name) }); };
  // A file with real content, encrypted the way MEGA encrypts files (AES-CTR with the file key).
  const file = (h, p, name, content) => {
    const k = randomBytes(32), s = Buffer.from(k); master.encryptECB(s);
    const key = Buffer.alloc(16); for (let i = 0; i < 16; i++) key[i] = k[i] ^ k[16 + i];
    nodes.set(h, { h, p, t: 0, s: content.length, u: 'user0001', ts: 1, k: `user0001:${e64(s)}`, a: attrs(key, name) });
    files.set(h, { content, key, nonce: k.subarray(16, 24), name, ranges: [] });
  };
  nodes.set('root0001', { h: 'root0001', p: '', t: 2, u: 'user0001', ts: 1 });
  nodes.set('bin00001', { h: 'bin00001', p: '', t: 4, u: 'user0001', ts: 1 });
  folder('comics01', 'root0001', 'COMICS'); folder('series01', 'comics01', 'SERIES');
  const colours = [[160, 80, 80], [80, 160, 80], [80, 80, 160], [160, 160, 80]];
  for (let n = 1; n <= 4; n++) file(`ser0000${n}`, 'series01', `Series 00${n}.cbz`, comicFile({ pages: 3, colour: colours[n - 1] }));
  const session = { version: 1, connection: { version: 1, mode: 'account', key: e64(masterKey), sid: Buffer.alloc(43, 9).toString('base64url'), user: 'user0001', name: 'Reader' }, folder: null, browsePath: [] };
  return {
    session, files,
    answer(body) {
      return body.map(item => {
        if (item.a === 'f') return { f: [...nodes.values()].map(n => ({ ...n })), ok: [], s: [], u: [], sn: 'sn0000000001' };
        if (item.a === 'g' && nodes.has(item.n)) { const node = nodes.get(item.n); return { s: node.s, at: node.a, g: `https://gfs270n001.userstorage.mega.co.nz/dl/${node.h}`, msd: 1 }; }
        return -9;
      });
    },
    // A byte range of a file, encrypted: the counter starts at the range's first 16-byte block.
    range(handle, from, to) {
      const entry = files.get(handle); if (!entry || from % 16 || to < from || to >= entry.content.length) return null;
      entry.ranges.push([from, to]);
      const iv = Buffer.alloc(16); entry.nonce.copy(iv, 0); iv.writeBigUInt64BE(BigInt(from / 16), 8);
      const cipher = createCipheriv('aes-128-ctr', entry.key, iv);
      return Buffer.concat([cipher.update(entry.content.subarray(from, to + 1)), cipher.final()]);
    },
  };
}

async function openApp(browser, mega) {
  const context = await browser.newContext({ viewport: { width: 412, height: 900 }, isMobile: true, hasTouch: true });
  await context.addInitScript(value => { if (!localStorage.getItem('cloudpanels-mega-session-v1')) localStorage.setItem('cloudpanels-mega-session-v1', value); }, JSON.stringify(mega.session));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' };
  await context.route(/https:\/\/[^/]*mega\.(co\.)?nz\//, async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const target = new URL(request.url());
    const download = target.pathname.match(/^\/dl\/([^/]+)\/(\d+)-(\d+)$/);
    if (download) {
      const bytes = mega.range(download[1], Number(download[2]), Number(download[3]));
      return bytes ? route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/octet-stream' }, body: bytes }) : route.fulfill({ status: 416, headers: cors, body: '' });
    }
    if (target.pathname.endsWith('/sc')) return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ w: 'https://g.api.mega.co.nz/wait/test' }) });
    let body = []; try { body = JSON.parse(request.postData() || '[]'); } catch {}
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(mega.answer(body)) });
  });
  const page = await context.newPage();
  page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  await page.goto(APP);
  await page.waitForSelector('text=Manage MEGA', { timeout: 20000 });
  return { context, page };
}
async function indexFolder(page, ...names) {
  await page.locator('button', { hasText: 'Manage MEGA' }).first().click();
  await page.locator('.folder-row', { hasText: 'Cloud Drive' }).click();
  for (const name of names) await page.locator('.folder-row').filter({ has: page.locator('.folder-name', { hasText: new RegExp(`^${name}$`) }) }).click();
  await page.locator('button', { hasText: 'Add this folder' }).click();
  await page.waitForSelector('.folder-card, .comic-card', { timeout: 15000 });
  await page.waitForTimeout(600);
}
const nav = async (page, view) => { await page.click(`[data-view="${view}"]:visible`); await page.waitForTimeout(500); };
// (The folder's own cards: the "Up next" rail above them hides their buttons.)
// The top of the library (it may still show the folder opened before).
const goHome = async page => { await nav(page, 'library'); const root = page.locator('.library-breadcrumbs button', { hasText: /^Library$/ }).first(); if (await root.count()) await root.click().catch(() => {}); await page.waitForTimeout(300); };
const openFolder = async (page, name) => { await page.locator(`.folder-open[aria-label="${name}"]`).first().click({ timeout: 5000 }); await page.waitForTimeout(400); };
// What is kept on the device: the saved files' names.
const onDevice = page => page.evaluate(() => new Promise(resolve => {
  const open = indexedDB.open('cloudpanels-offline');
  open.onerror = () => resolve([]);
  open.onsuccess = () => { try { const request = open.result.transaction('files', 'readonly').objectStore('files').getAll(); request.onsuccess = () => { resolve(request.result.map(row => row.name).sort()); open.result.close(); }; request.onerror = () => resolve([]); } catch { resolve([]); } };
}));
async function waitForDevice(page, wanted, ms = 45000) {
  const until = Date.now() + ms; let now = [];
  while (Date.now() < until) { now = await onDevice(page); if (JSON.stringify(now) === JSON.stringify(wanted)) return now; await page.waitForTimeout(1000); }
  return now;
}

(async () => {
  const browser = await chromium.launch();
  try {
    const mega = await fakeMega(); const { context, page } = await openApp(browser, mega);
    await indexFolder(page, 'COMICS');
    // On, with room for 500 MB.
    await nav(page, 'settings');
    await page.selectOption('select[aria-label="Automatic offline"]', '500'); await page.waitForTimeout(600);
    check(/Now on this device: 0 comics/.test(await page.locator('[data-auto-offline-status]').textContent().catch(() => '')), 'turned on, it says what it keeps');
    // Reading the first comic of the series.
    await goHome(page); await openFolder(page, 'COMICS'); await openFolder(page, 'SERIES');
    await page.locator('main button[aria-label$="Series 001"]').first().click();
    await page.waitForFunction(() => document.querySelector('#reader')?.open && document.querySelector('#reader-image')?.naturalWidth > 0, null, { timeout: 20000 });
    // (The reader brings the whole comic into memory by itself, at once.)
    await page.waitForTimeout(4000);
    const first = mega.files.get('ser00001'), wholeReads = () => first.ranges.filter(([from, to]) => from === 0 && to === first.content.length - 1).length, before = wholeReads();
    let kept = await waitForDevice(page, ['Series 001.cbz', 'Series 002.cbz', 'Series 003.cbz'], 90000);
    check(JSON.stringify(kept) === JSON.stringify(['Series 001.cbz', 'Series 002.cbz', 'Series 003.cbz']), 'while reading: the open comic and the next two are kept on the device, not the fourth', kept);
    check(wholeReads() === before, 'the open comic was kept from the reader\'s memory, not downloaded again', { before, after: wholeReads(), ranges: first.ranges });
    // Finished: it is let go; the next two stay; nothing more comes.
    await page.evaluate(() => document.querySelector('#reader-close').click()); await page.waitForFunction(() => !document.querySelector('#reader')?.open); await page.waitForTimeout(500);
    await page.locator('.library-grid .comic-card', { hasText: 'Series 001' }).first().locator('[data-read-action]').click(); await page.waitForTimeout(400);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    kept = await waitForDevice(page, ['Series 002.cbz', 'Series 003.cbz'], 75000);
    check(JSON.stringify(kept) === JSON.stringify(['Series 002.cbz', 'Series 003.cbz']), 'a finished comic it saved is deleted; the next two stay', kept);
    const fourth = mega.files.get('ser00004');
    check(!fourth.ranges.some(([from, to]) => from === 0 && to === fourth.content.length - 1), 'the fourth comic was never downloaded', fourth.ranges);
    await page.waitForTimeout(400);
    const label = await page.locator('.library-grid .comic-card', { hasText: 'Series 002' }).first().locator('[data-offline-status]').textContent();
    check(/On device \(automatic\)/.test(label), 'the library marks its copies as automatic', label);
    // He keeps one: it becomes his.
    await page.locator('.library-grid .comic-card', { hasText: 'Series 002' }).first().locator('button', { hasText: 'Details' }).click();
    await page.waitForSelector('[data-offline-toggle]');
    check(/Keep on this device/.test(await page.locator('[data-offline-toggle]').textContent()), 'an automatic copy offers to be kept');
    await page.click('[data-offline-toggle]'); await page.waitForTimeout(400);
    check(/Remove from this device/.test(await page.locator('[data-offline-toggle]').textContent()), 'kept: now it is like one he saved');
    await page.click('#modal-content .icon-button').catch(() => {}); await page.waitForTimeout(300);
    // Off: only its own copies are deleted.
    await nav(page, 'settings');
    await page.selectOption('select[aria-label="Automatic offline"]', ''); await page.waitForTimeout(400);
    kept = await waitForDevice(page, ['Series 002.cbz'], 10000);
    check(JSON.stringify(kept) === JSON.stringify(['Series 002.cbz']), 'turned off: its copies are deleted, the one he kept stays', kept);
    check(!page.errors.length, 'no page errors', page.errors);
    await context.close();
  } catch (error) {
    results.push('SCRIPT ERROR ' + String(error.message || error).split('\n')[0]);
    try { const page = browser.contexts()[0]?.pages()[0]; if (page) results.push('SCREEN ' + (await page.locator('#main').innerText()).replace(/\s+/g, ' ').slice(0, 600)); } catch {}
  }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

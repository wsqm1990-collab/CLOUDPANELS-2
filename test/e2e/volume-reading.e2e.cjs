// Browser test: a big volume read page by page for exact reading tips. The
// assistant (its AI answered from here, with a fake key) asks to read an
// omnibus whose file marks nothing; the app draws numbered sheets of all its
// pages and sends them, then bigger copies of the opening and of each issue's
// first page; the AI's map goes back to the assistant, which proposes the
// collection with the first and last page to read; the card, the collection
// screen and its button show them; a second question uses the kept map. Run
// after `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/volume-reading.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const { png, cbz } = require('./test-files.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);

// 46 pages named only by number: nothing in the file says where issues start.
const colours = [[200, 60, 60], [60, 160, 90], [70, 90, 200], [220, 180, 40]];
const book = cbz(Array.from({ length: 46 }, (_, i) => [`page${String(i + 1).padStart(3, '0')}.png`, png(300, 450, colours[i % 4])]));
const omnibus = { id: 'demo:omni', name: 'X-Men Omnibus Vol 2.cbz', size: book.length, path: 'Marvel/X-Men', source: 'demo', format: 'cbz', metadata: { title: 'X-Men Omnibus Vol 2' }, addedAt: '2026-12-01T10:00:00.000Z' };
const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections: [], comics: [omnibus], settings: { language: 'en' } };

const sse = events => events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const toolTurn = (id, name, input) => sse([{ type: 'message_start', message: {} },
  { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } },
  { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' }]);
const textTurn = text => sse([{ type: 'message_start', message: {} },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }]);
const plain = text => JSON.stringify({ content: [{ type: 'text', text }], stop_reason: 'end_turn' });
// A JPEG's width and height (from its frame header).
function jpegSize(bytes) {
  for (let at = 2; at < bytes.length - 9;) {
    if (bytes[at] !== 0xff) { at++; continue; }
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

(async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    await context.addInitScript(seed => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); localStorage.setItem('cloudpanels-ai-key', 'sk-ant-test-not-a-real-key'); sessionStorage.setItem('seeded', '1'); }
      // Every progress line shown while the volume is read.
      window.__progress = [];
      new MutationObserver(() => { const line = document.querySelector('[data-volume-progress]:not([hidden])'); if (line && line.textContent !== window.__progress.at(-1)) window.__progress.push(line.textContent); })
        .observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
    }, library);
    await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    const main = [], mapper = [];
    const mainAnswers = [
      () => toolTurn('toolu_1', 'read_volume', { ref: 'c1' }),
      () => toolTurn('toolu_2', 'propose_collection', { name: 'Days of Future Past', order: [{ ref: 'c1', note: 'Read pages 5 to 43: Uncanny X-Men #141 and #142.', chapter: 'Uncanny X-Men #141', page: 5, endPage: 43 }] }),
      () => textTurn('Ready: Uncanny X-Men #141 starts on page 5 of your omnibus.'),
      () => toolTurn('toolu_3', 'read_volume', { ref: 'c1' }),
      () => textTurn('Same map as before.'),
    ];
    const mapperAnswers = [
      () => plain('{"starts":[{"page":1,"kind":"front","label":"X-Men Omnibus"},{"page":5,"kind":"issue","label":null},{"page":26,"kind":"issue","label":"Uncanny X-Men #142"},{"page":44,"kind":"extra","label":"Cover gallery"}]}'),
      () => plain('{"pages":[{"page":5,"kind":"issue","label":"Uncanny X-Men #141"},{"page":26,"kind":"issue","label":"Uncanny X-Men #142"}]}'),
    ];
    await context.route('https://api.anthropic.com/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const body = JSON.parse(route.request().postData() || '{}');
      if (body.stream) { main.push(body); const next = mainAnswers.shift(); return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: next ? next() : textTurn('Done.') }); }
      mapper.push(body); const next = mapperAnswers.shift();
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: next ? next() : plain('{}') });
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(APP); await page.waitForSelector('[data-view="assistant"]:visible'); await page.waitForTimeout(600);
    await page.click('[data-view="assistant"]:visible'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', 'Make the Days of Future Past collection with my omnibus');
    await page.click('main button[type="submit"]');
    await page.waitForSelector('[data-collection-proposal]', { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(800);

    // What the AI was given.
    const tool = (main[0]?.tools || []).find(entry => entry.name === 'read_volume');
    check(Boolean(tool) && tool.input_schema.required[0] === 'ref', 'the assistant can read a volume', JSON.stringify((main[0]?.tools || []).map(entry => entry.name)));
    const first = mapper[0] || {}, firstContent = first.messages?.[0]?.content || [];
    const sheets = firstContent.filter(block => block.type === 'image');
    check(mapper.length === 2, 'two questions with pictures: the sheets, then a closer look', mapper.length);
    check(sheets.length === 3 && sheets.every(block => block.source?.media_type === 'image/jpeg'), 'all 46 pages on three numbered sheets (twenty to a sheet)', sheets.length);
    const size = sheets[0] ? jpegSize(Buffer.from(sheets[0].source.data, 'base64')) : null;
    check(size && size.width === 1100 && size.height === 1100, 'each sheet is 1100 × 1100', JSON.stringify(size));
    const question = firstContent.at(-1)?.text || '';
    check(/miniaturas das páginas 1 a 46/.test(question) && /"issue"/.test(question) && /número na faixa escura/.test(question) && first.system && !first.tools, 'the question asks where each part begins, by the numbers under the pictures', question.slice(0, 200));
    const closer = mapper[1]?.messages?.[0]?.content || [];
    const labels = closer.filter(block => block.type === 'text').map(block => block.text);
    check(closer.filter(block => block.type === 'image').length === 6 && JSON.stringify(labels.slice(0, 6)) === JSON.stringify(['Página 1', 'Página 2', 'Página 3', 'Página 4', 'Página 5', 'Página 26']),
      'a closer look at the opening and each issue\'s first page, each labelled', JSON.stringify(labels.slice(0, 6)));
    const bigger = closer.find(block => block.type === 'image');
    const closeSize = bigger ? jpegSize(Buffer.from(bigger.source.data, 'base64')) : null;
    check(closeSize && closeSize.width === 300 && closeSize.height === 450, 'the page as it is (never enlarged)', JSON.stringify(closeSize));
    const mapResult = (main[1]?.messages || []).at(-1)?.content?.[0]?.content || '';
    check(/págs\. 1–4: X-Men Omnibus \(abertura do volume\)/.test(mapResult) && /págs\. 5–25: Uncanny X-Men #141 \(edição\)/.test(mapResult) && /págs\. 26–43: Uncanny X-Men #142 \(edição\)/.test(mapResult) && /págs\. 44–46: Cover gallery \(material extra\)/.test(mapResult),
      'the assistant gets the volume\'s map: where each issue starts and ends', mapResult);
    const progress = await page.evaluate(() => window.__progress);
    check(progress.some(line => /^Reading X-Men Omnibus Vol 2: page \d+ of 46…$/.test(line)) && progress.some(line => /^Looking at the pages of X-Men Omnibus Vol 2…$/.test(line)), 'its progress shows under the answer', JSON.stringify(progress.slice(0, 4)));
    check(await page.locator('[data-volume-progress]:not([hidden])').count() === 0, 'and goes away when done');

    // The card and the collection.
    const card = page.locator('[data-collection-proposal]').first();
    const tip = await card.locator('[data-reading-tip]').innerText().catch(() => '');
    check(/Read pages 5 to 43: Uncanny X-Men #141 and #142\. \(Uncanny X-Men #141 · p\. 5–43\)/.test(tip), 'the card shows the issue and its first and last page', tip);
    await card.locator('[data-collection-confirm]').click(); await page.waitForTimeout(400);
    await card.locator('text=Open collection').click().catch(() => {});
    await page.waitForSelector('.order-grid', { timeout: 8000 }).catch(() => {});
    const button = page.locator('[data-tip-open="5"]');
    check(await button.count() === 1 && (await button.innerText()).includes('Open at Uncanny X-Men #141 · p. 5') && await button.getAttribute('data-tip-end') === '43', 'the collection\'s button opens at that issue', await button.innerText().catch(() => ''));
    await button.click();
    await page.waitForFunction(() => document.querySelector('#reader')?.open && document.querySelector('#reader-image')?.naturalWidth > 0, null, { timeout: 15000 }).catch(() => {});
    check(await page.locator('#reader-page-input').inputValue().catch(() => '') === '5', 'right at page 5');
    await page.evaluate(() => document.querySelector('#reader-close')?.click()); await page.waitForTimeout(500);
    // The page pictures made on the way also serve the reader's page navigator.
    const kept = await page.evaluate(() => new Promise(resolve => { const open = indexedDB.open('cloudpanels-page-thumbnails-v1'); open.onsuccess = () => { const count = open.result.transaction('thumbs').objectStore('thumbs').count(); count.onsuccess = () => resolve(count.result); count.onerror = () => resolve(-1); }; open.onerror = () => resolve(-1); }));
    check(kept >= 46, 'the page pictures are kept for the page navigator', kept);

    // Asked again: the kept map, nothing read or paid again.
    await page.click('[data-view="assistant"]:visible'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', 'Where does #142 start in my omnibus?');
    await page.click('main button[type="submit"]');
    await page.waitForFunction(() => /Same map as before/.test(document.querySelector('#main')?.innerText || ''), null, { timeout: 20000 }).catch(() => {});
    const again = (main[4]?.messages || []).at(-1)?.content?.[0]?.content || '';
    check(mapper.length === 2 && /págs\. 26–43: Uncanny X-Men #142/.test(again), 'a second time the map comes back at once, without reading or asking again', `${mapper.length} · ${again.slice(0, 120)}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 1, 'nothing spills sideways on a small phone', overflow);
    check(!errors.length, 'no page errors', errors.join(' | '));
    await context.close();
  } catch (error) { results.push('SCRIPT ERROR ' + (error.stack || error)); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

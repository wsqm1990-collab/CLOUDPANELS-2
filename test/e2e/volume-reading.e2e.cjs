// Browser test: a big volume read page by page for exact reading tips, only
// when he asks. In the assistant, a question about where an issue starts reads
// the omnibus (whose file marks nothing): the app draws numbered sheets of all
// its pages and sends them, then bigger copies of the opening and of each
// issue's first page, and the AI's map goes back to the assistant. Making a
// collection reads nothing; the collection's "Update reading tips" reads
// nothing either, but the map already kept gives the exact pages for free; and
// the volume's own "Detailed tips" reads only that volume, with its progress on
// the button and a way to stop. Run after `npm run build`, with dist/ served
// locally:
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
const systemOf = body => typeof body?.system === 'string' ? body.system : (body?.system || []).map(block => block.text || '').join('');
const askedOf = body => { const content = body?.messages?.[0]?.content; return typeof content === 'string' ? content : (content || []).map(block => block.text || '').join(''); };
const toolNames = body => (body?.tools || []).map(tool => tool.name);
// The AI's answers about the pictures: where each part starts, then what each issue's first page says.
const STARTS = () => plain('{"starts":[{"page":1,"kind":"front","label":"X-Men Omnibus"},{"page":5,"kind":"issue","label":null},{"page":26,"kind":"issue","label":"Uncanny X-Men #142"},{"page":44,"kind":"extra","label":"Cover gallery"}]}');
const CLOSE = () => plain('{"pages":[{"page":5,"kind":"issue","label":"Uncanny X-Men #141"},{"page":26,"kind":"issue","label":"Uncanny X-Men #142"}]}');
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
      // The iPad app's switch that keeps the screen on (what the app asks of it is noted).
      window.__awake = []; window.webkit = { messageHandlers: { keepAwake: { postMessage: value => window.__awake.push(value) } } };
      // What shows while a volume is read: under the answer, and on the volume's own button.
      window.__progress = []; window.__detail = []; window.__toasts = []; window.__busyTips = []; window.__spill = 0;
      new MutationObserver(() => {
        const line = document.querySelector('[data-volume-progress]:not([hidden])'); if (line && line.textContent !== window.__progress.at(-1)) window.__progress.push(line.textContent);
        const button = document.querySelector('[data-tip-detail]'), stop = document.querySelector('[data-tip-detail-stop]');
        if (button) {
          const shown = button.textContent + (stop ? ' [Stop]' : '');
          if (shown !== window.__detail.at(-1)) window.__detail.push(shown);
          window.__spill = Math.max(window.__spill, document.documentElement.scrollWidth - document.documentElement.clientWidth, button.getBoundingClientRect().right - document.documentElement.clientWidth);
          const tips = document.querySelector('[data-tips-one]'); if (stop && tips) window.__busyTips.push(tips.disabled);
        }
        const toast = document.querySelector('#toast:not([hidden])'); if (toast && toast.textContent !== window.__toasts.at(-1)) window.__toasts.push(toast.textContent);
      }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'disabled'] });
    }, library);
    await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    const main = [], mapper = [];
    const mainAnswers = [
      // 1. "Where does #141 start in my omnibus?": the volume is read.
      () => toolTurn('toolu_1', 'read_volume', { ref: 'c1' }),
      () => textTurn('Uncanny X-Men #141 starts on page 5 of your omnibus, and #142 on page 26.'),
      // 2. "Make the collection": nothing is read; the tip says what to read.
      () => toolTurn('toolu_2', 'propose_collection', { name: 'Days of Future Past', order: [{ ref: 'c1', note: 'Read only Uncanny X-Men #141 and #142.' }] }),
      () => textTurn('Ready: check the card.'),
      // 3. "Update reading tips": nothing is read; the map already kept comes along.
      () => toolTurn('toolu_3', 'set_reading_tips', { tips: [{ ref: 'c1', note: 'Read pages 5 to 43: Uncanny X-Men #141 and #142.', chapter: 'Uncanny X-Men #141', page: 5, endPage: 43 }] }),
      () => textTurn('Pronto.'),
      // 4. "Detailed tips" on the volume: only it is read, then its tip is written again.
      () => toolTurn('toolu_4', 'set_reading_tips', { tips: [{ ref: 'c1', note: 'Read pages 26 to 43: Uncanny X-Men #142.', chapter: 'Uncanny X-Men #142', page: 26, endPage: 43 }] }),
      () => textTurn('Pronto.'),
    ];
    const mapperAnswers = [STARTS, CLOSE, STARTS, CLOSE];
    let hold = null; // while set, the questions with pictures wait (to stop one midway)
    await context.route('https://api.anthropic.com/**', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const body = JSON.parse(route.request().postData() || '{}');
      if (body.stream) { main.push(body); const next = mainAnswers.shift(); return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: next ? next() : textTurn('Done.') }); }
      mapper.push(body);
      if (hold) await hold;
      const next = mapperAnswers.shift();
      try { await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: next ? next() : plain('{}') }); } catch { /* stopped meanwhile */ }
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(APP); await page.waitForSelector('[data-view="assistant"]:visible'); await page.waitForTimeout(600);

    // 1. Asked where an issue starts: the volume is read page by page.
    await page.click('[data-view="assistant"]:visible'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', 'Where does Uncanny X-Men #141 start in my omnibus?');
    await page.click('main button[type="submit"]');
    await page.waitForFunction(() => /starts on page 5 of your omnibus/.test(document.querySelector('#main')?.innerText || ''), null, { timeout: 60000 }).catch(() => {});
    const tool = (main[0]?.tools || []).find(entry => entry.name === 'read_volume');
    check(Boolean(tool) && tool.input_schema.required[0] === 'ref' && /Use só quando ele pedir as páginas exatas de um volume dele/.test(tool.description), 'the assistant can read a volume, when he asks for its exact pages', JSON.stringify(toolNames(main[0])));
    check(/Fora isso, não use read_volume/.test(systemOf(main[0])) && /Não leia os volumes para montar a coleção/.test(systemOf(main[0])), 'and is told not to read volumes otherwise (it takes minutes)');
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

    // 2. Making the collection reads nothing: its tip says what to read.
    await page.fill('main textarea', 'Make the Days of Future Past collection with my omnibus');
    await page.click('main button[type="submit"]');
    await page.waitForSelector('[data-collection-proposal]', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(600);
    check(mapper.length === 2, 'making the collection reads no volume', mapper.length);
    const card = page.locator('[data-collection-proposal]').first();
    const proposed = await card.locator('[data-reading-tip]').innerText().catch(() => '');
    check(/Read only Uncanny X-Men #141 and #142\./.test(proposed) && !/p\. \d/.test(proposed), 'its tip says what to read', proposed);
    await card.locator('[data-collection-confirm]').click(); await page.waitForTimeout(400);
    await card.locator('text=Open collection').click().catch(() => {});
    await page.waitForSelector('.order-grid', { timeout: 8000 }).catch(() => {});
    check(await page.locator('.order-grid [data-tip-open]').count() === 0 && await page.locator('.order-grid [data-tip-detail]').count() === 1 && await page.locator('[data-tip-detail]').innerText().catch(() => '') === '✦ Detailed tips',
      'in the collection, the volume offers its detailed tips', await page.locator('.order-grid .comic-info').first().innerText().catch(() => ''));

    // 3. The collection's tips read nothing either; the map already kept gives the pages for free.
    await page.click('[data-tips-one]');
    await page.waitForFunction(() => document.querySelector('[data-tip-open="5"]') && !document.querySelector('[data-tips-one]')?.disabled, null, { timeout: 30000 }).catch(() => {});
    const tipsAsk = main.find(body => /dicas de leitura para uma coleção de quadrinhos que já está pronta/.test(systemOf(body)));
    check(Boolean(tipsAsk) && !toolNames(tipsAsk).includes('read_volume') && toolNames(tipsAsk).includes('set_reading_tips') && !/read_volume/.test(systemOf(tipsAsk)), 'the collection\'s tips read no volume', JSON.stringify(toolNames(tipsAsk)));
    check(/Mapa do volume \(já lido do arquivo\): 46 páginas, lido página por página\./.test(askedOf(tipsAsk)) && /págs\. 26–43: Uncanny X-Men #142/.test(askedOf(tipsAsk)), 'but a volume already read gives its exact pages', askedOf(tipsAsk).slice(0, 300));
    check(mapper.length === 2, 'nothing read or paid for them', mapper.length);
    const button = page.locator('[data-tip-open="5"]');
    check(await button.count() === 1 && (await button.innerText()).includes('Open at Uncanny X-Men #141 · p. 5') && await button.getAttribute('data-tip-end') === '43', 'the volume\'s button opens at that issue', await button.innerText().catch(() => ''));
    await button.click();
    await page.waitForFunction(() => document.querySelector('#reader')?.open && document.querySelector('#reader-image')?.naturalWidth > 0, null, { timeout: 15000 }).catch(() => {});
    check(await page.locator('#reader-page-input').inputValue().catch(() => '') === '5', 'right at page 5');
    await page.evaluate(() => document.querySelector('#reader-close')?.click()); await page.waitForTimeout(500);
    // The page pictures made on the way also serve the reader's page navigator.
    const kept = await page.evaluate(() => new Promise(resolve => { const open = indexedDB.open('cloudpanels-page-thumbnails-v1'); open.onsuccess = () => { const count = open.result.transaction('thumbs').objectStore('thumbs').count(); count.onsuccess = () => resolve(count.result); count.onerror = () => resolve(-1); }; open.onerror = () => resolve(-1); }));
    check(kept >= 46, 'the page pictures are kept for the page navigator', kept);

    // 4. "Detailed tips" on the volume: only it is read (again, its map was cleared), with its progress on the button.
    await page.evaluate(() => { localStorage.removeItem('cloudpanels.volume-maps.v1'); window.__awake.length = 0; });
    await page.click('[data-tip-detail]');
    await page.waitForFunction(() => document.querySelector('[data-tip-open="26"]') && !document.querySelector('[data-tip-detail-stop]'), null, { timeout: 30000 }).catch(() => {});
    const awake = await page.evaluate(() => window.__awake);
    check(awake[0] === true && awake.at(-1) === false && awake.filter(value => value === false).length === 1, 'the iPad keeps its screen on while it works, and lets go once when done', JSON.stringify(awake));
    const seen = await page.evaluate(() => window.__detail);
    check(seen.some(text => /^✦ Reading page \d+ of 46… \[Stop\]$/.test(text)) && seen.includes('✦ Looking at the pages… [Stop]') && seen.includes('✦ Writing the tip… [Stop]'), 'the volume\'s button shows its reading, page by page, with Stop', JSON.stringify(seen.slice(0, 8)));
    check(seen.at(-1) === '✦ Detailed tips', 'and is back when done', seen.at(-1));
    check(mapper.length === 4, 'only that volume was read', mapper.length);
    const detailAsk = main.find(body => /dica de leitura detalhada de UM volume/.test(systemOf(body)));
    check(Boolean(detailAsk) && /► 1\. \[\[c1\]\] X-Men Omnibus Vol 2/.test(askedOf(detailAsk)) && /Mapa do volume: X-Men Omnibus Vol 2 — 46 páginas, lido página por página/.test(askedOf(detailAsk)) && /págs\. 26–43: Uncanny X-Men #142/.test(askedOf(detailAsk))
      && toolNames(detailAsk).includes('set_reading_tips') && !toolNames(detailAsk).includes('read_volume') && /inglês \(English\)/.test(systemOf(detailAsk)), 'the AI gets that volume\'s map and its place in the order', askedOf(detailAsk).slice(0, 300));
    check((await page.locator('[data-tip-open="26"]').innerText().catch(() => '')).includes('Open at Uncanny X-Men #142 · p. 26') && (await page.locator('.order-grid [data-reading-tip]').innerText().catch(() => '')).includes('Read pages 26 to 43: Uncanny X-Men #142.'), 'its tip now has the exact pages', await page.locator('.order-grid [data-reading-tip]').innerText().catch(() => ''));
    check((await page.evaluate(() => window.__toasts)).includes('Detailed tip ready.'), 'it says so', JSON.stringify(await page.evaluate(() => window.__toasts)));
    const busy = await page.evaluate(() => window.__busyTips);
    check(busy.length > 0 && busy.every(Boolean), 'the collection\'s tips wait meanwhile', JSON.stringify(busy.slice(0, 5)));
    check(await page.evaluate(() => window.__spill <= 0), 'the progress fits the small screen while it changes', await page.evaluate(() => window.__spill));

    // 5. Stop, midway: nothing else is asked or changed.
    await page.evaluate(() => localStorage.removeItem('cloudpanels.volume-maps.v1'));
    let release = () => {}; hold = new Promise(resolve => { release = resolve; });
    const asked = main.length;
    await page.click('[data-tip-detail]');
    await page.waitForFunction(() => /Looking at the pages/.test(document.querySelector('[data-tip-detail]')?.textContent || ''), null, { timeout: 20000 }).catch(() => {});
    await page.click('[data-tip-detail-stop]').catch(() => {});
    await page.waitForFunction(() => !document.querySelector('[data-tip-detail-stop]'), null, { timeout: 10000 }).catch(() => {});
    release(); hold = null; await page.waitForTimeout(400);
    check((await page.evaluate(() => window.__toasts)).includes('Stopped. The pages already read are kept.') && await page.locator('[data-tip-detail]').innerText().catch(() => '') === '✦ Detailed tips', 'Stop stops it at once', JSON.stringify(await page.evaluate(() => window.__toasts)));
    check(main.length === asked && await page.locator('[data-tip-open="26"]').count() === 1, 'nothing else was asked or changed', main.length - asked);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 1, 'nothing spills sideways on a small phone', overflow);
    check(!errors.length, 'no page errors', errors.join(' | '));
    await context.close();
  } catch (error) { results.push('SCRIPT ERROR ' + (error.stack || error)); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

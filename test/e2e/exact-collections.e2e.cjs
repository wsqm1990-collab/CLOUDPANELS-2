// Browser test: exact reading orders. The assistant (its AI answered from
// here, with a fake key) reads the details file inside a comic, may read whole
// pages only from comic reference sites, proposes a reading order with its
// sources and the items it could not confirm; the card, the collection screen
// and a reload show them; the person marks an item as checked. Run after
// `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/exact-collections.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const { comicFile } = require('./test-files.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);

// Demo comics (they all open the demo CBZ, which carries a ComicInfo.xml here).
const comic = (id, n) => ({ id, name: `Secret Wars 00${n}.cbz`, size: 0, path: 'Marvel/Secret Wars', source: 'demo', format: 'cbz', metadata: { title: `Secret Wars 00${n}` }, addedAt: '2026-12-01T10:00:00.000Z' });
const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections: [],
  comics: [comic('demo:sw1', 1), comic('demo:sw2', 2), comic('demo:sw3', 3)], settings: { language: 'en' } };

// The AI's answers, streamed as the service streams them.
const sse = events => events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const toolTurn = (id, name, input) => sse([{ type: 'message_start', message: {} },
  { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } },
  { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' }]);
const textTurn = text => sse([{ type: 'message_start', message: {} },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }]);

(async () => {
  const book = comicFile({ pages: 3, info: { Series: 'Secret Wars', Volume: '2015', Number: '1', Year: '2015', Publisher: 'Marvel' } });
  library.comics.forEach(c => { c.size = book.length; });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await context.addInitScript(seed => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); localStorage.setItem('cloudpanels-ai-key', 'sk-ant-test-not-a-real-key'); sessionStorage.setItem('seeded', '1'); }
    }, library);
    await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    const requests = [], cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    const answers = [
      () => toolTurn('toolu_1', 'read_comic_details', { refs: ['c1'] }),
      () => toolTurn('toolu_2', 'propose_collection', { name: 'Secret Wars (2015)',
        sources: [{ title: 'Comic Book Herald', url: 'https://www.comicbookherald.com/secret-wars-reading-order/' }, { title: 'Metron', url: 'https://metron.cloud/series/secret-wars-2015/' }],
        order: [{ ref: 'c1' }, { missing: 'Secret Wars #0 (FCBD)', sure: false }, { ref: 'c2', sure: false }, { ref: 'c3' }] }),
      () => textTurn('I checked it in Comic Book Herald and Metron. Two items are marked to check: the FCBD prologue and #2.'),
    ];
    await context.route('https://api.anthropic.com/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      requests.push(JSON.parse(route.request().postData() || '{}'));
      const next = answers.shift();
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: next ? next() : textTurn('Done.') });
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(APP); await page.waitForSelector('[data-view="assistant"]:visible'); await page.waitForTimeout(600);
    await page.click('[data-view="assistant"]:visible'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', 'Make the Secret Wars (2015) reading order with my comics');
    await page.click('main button[type="submit"]');
    await page.waitForSelector('[data-collection-proposal]', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(800);

    // What went to the AI.
    const first = requests[0] || {};
    const pages = (first.tools || []).find(tool => tool.name === 'web_fetch');
    check(Boolean(pages) && pages.type === 'web_fetch_20250910', 'the AI may read whole pages', JSON.stringify((first.tools || []).map(t => t.name)));
    check(pages && ['cmro.travis-starnes.com', 'comicbookherald.com', 'metron.cloud', 'comics.org'].every(site => pages.allowed_domains.includes(site)), 'only from comic reference sites (reading orders, issue databases)', JSON.stringify(pages?.allowed_domains));
    check(Array.isArray(first.system) && first.system[0]?.cache_control?.type === 'ephemeral', 'the instructions are kept by the service between rounds (cheaper research)');
    check(/Nunca monte a ordem só de memória/.test(first.system?.[0]?.text || '') && /sure: false/.test(first.system?.[0]?.text || ''), 'the instructions ask for research in two sources and marks for doubts');
    const detailsResult = (requests[1]?.messages || []).at(-1)?.content?.[0];
    check(detailsResult?.type === 'tool_result' && /Série: Secret Wars; Volume: 2015; Número: 1; Ano: 2015; Editora: Marvel/.test(detailsResult.content || ''), 'the details file inside the comic was read for the AI', detailsResult?.content);
    const proposed = (requests[2]?.messages || []).at(-1)?.content?.[0]?.content || '';
    check(/conferida em 2 fontes; 2 itens marcados "a conferir"/.test(proposed), 'the AI is told the sources and doubts went into the proposal', proposed);

    // The card.
    const card = page.locator('[data-collection-proposal]').first();
    const cardText = await card.innerText().catch(() => '');
    check(/2 to check/.test(cardText), 'the card counts the items to check', cardText);
    check(await card.locator('.order-sources a').count() === 2 && /Comic Book Herald/.test(cardText) && /Metron/.test(cardText), 'the card shows where it was checked', cardText);
    check(await card.locator('a[href="https://metron.cloud/series/secret-wars-2015/"][target="_blank"]').count() === 1, 'each source opens in the browser');
    await card.locator('text=See the whole order').click().catch(() => {});
    check(await card.locator('li[data-doubtful] .doubt-pill').count() === 2, 'the two doubtful items carry the mark', await card.innerText().catch(() => ''));

    // Created: the collection screen.
    await card.locator('[data-collection-confirm]').click();
    await page.waitForTimeout(500);
    await card.locator('text=Open collection').click().catch(() => {});
    await page.waitForSelector('.order-grid', { timeout: 8000 }).catch(() => {});
    const screen = await page.locator('#main').innerText();
    check(/Checked in:/.test(screen) && /Comic Book Herald/.test(screen) && /Metron/.test(screen), 'the collection says where it was checked', screen.slice(0, 300));
    check(/2 to check/.test(screen), 'the heading counts the items to check');
    check(await page.locator('.order-grid [data-to-check]').count() === 2, 'the doubtful comic and the doubtful missing issue are marked');
    // He checks #2 himself.
    await page.locator('.order-grid .comic-card', { hasText: 'Secret Wars 002' }).locator('[data-to-check]').click();
    await page.waitForSelector('[data-confirm-checked]');
    const why = await page.locator('#modal-content').innerText();
    check(/did not confirm this item/.test(why), 'tapping the mark says why it is there', why);
    await page.click('[data-confirm-checked]'); await page.waitForTimeout(600);
    check(await page.locator('.order-grid [data-to-check]').count() === 1, 'marked as checked: its mark goes, the other stays');
    check(/1 to check/.test(await page.locator('#main').innerText()), 'the count follows');
    // Kept after a reload.
    await page.reload(); await page.waitForSelector('[data-view="collections"]:visible'); await page.waitForTimeout(600);
    await page.click('[data-view="collections"]:visible'); await page.waitForTimeout(400);
    await page.click('.collection-card[aria-label="Secret Wars (2015)"]'); await page.waitForTimeout(600);
    check(await page.locator('.order-grid [data-to-check]').count() === 1 && /Checked in:/.test(await page.locator('#main').innerText()), 'the sources and the checks are kept');
    // Small screen: nothing wider than the phone.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 1, 'nothing spills sideways on a small phone', overflow);
    check(!errors.length, 'no page errors', errors.join(' | '));
    await context.close();
  } catch (error) { results.push('SCRIPT ERROR ' + (error.stack || error)); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

// Browser test: reading tips for collections made before tips existed. In
// Collections, one tap asks the AI (answered from here, with a fake key) to
// write the tips of each reading order; a collection with nothing big in it
// is marked without asking the AI; the order never changes; "Not now" hides
// the offer, and a collection's own button still adds its tips. Run after
// `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/reading-tips.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const { comicFile } = require('./test-files.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${ok || detail === '' ? '' : ' — ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400)}`);
const MB = 1024 * 1024;

const comic = (id, name, size) => ({ id, name, size, path: 'Marvel/X-Men/' + name, source: 'demo', format: 'cbz', metadata: { title: name.replace(/\.cbz$/, '') }, addedAt: '2026-12-01T10:00:00.000Z' });
const comics = [comic('demo:omni', 'X-Men Omnibus Vol 2.cbz', 900 * MB), comic('demo:146', 'Uncanny X-Men 146.cbz', 40 * MB), comic('demo:147', 'Uncanny X-Men 147.cbz', 40 * MB)];
const at = '2026-12-10T10:00:00.000Z';
const collections = [
  { id: 'col-dofp', name: 'Days of Future Past', ordered: true, comicIds: ['demo:omni', 'demo:146'], missing: [], createdAt: at, updatedAt: at },
  { id: 'col-small', name: 'Small saga', ordered: true, comicIds: ['demo:146', 'demo:147'], missing: [], createdAt: at, updatedAt: at },
  { id: 'col-hand', name: 'Favourite covers', comicIds: ['demo:omni'], createdAt: at, updatedAt: at },
];
const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections, comics, settings: { language: 'en' } };

const sse = events => events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const toolTurn = (id, name, input) => sse([{ type: 'message_start', message: {} },
  { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } },
  { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' }]);
const textTurn = text => sse([{ type: 'message_start', message: {} }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }]);

async function openApp(browser, book) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await context.addInitScript(seed => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); localStorage.setItem('cloudpanels-ai-key', 'sk-ant-test-not-a-real-key'); sessionStorage.setItem('seeded', '1'); } }, library);
  await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
  const requests = [], cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
  await context.route('https://api.anthropic.com/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(route.request().postData() || '{}'); requests.push(body);
    const last = body.messages.at(-1), answered = Array.isArray(last.content) && last.content.some(block => block.type === 'tool_result');
    const reply = answered ? textTurn('Pronto.') : toolTurn('toolu_tips', 'set_reading_tips', { tips: [{ ref: 'c1', note: 'Only chapters 2 and 3 (Uncanny X-Men #141 and #142).', chapter: '2', page: 5 }] });
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: reply });
  });
  const page = await context.newPage();
  page.errors = []; page.on('pageerror', error => page.errors.push(error.message));
  await page.goto(APP); await page.waitForSelector('[data-view="collections"]:visible'); await page.waitForTimeout(500);
  await page.click('[data-view="collections"]:visible'); await page.waitForTimeout(400);
  return { context, page, requests };
}

(async () => {
  const book = comicFile({ chapters: [['Uncanny X-Men 141', 4], ['Uncanny X-Men 142', 4], ['Uncanny X-Men 143', 4]] });
  const browser = await chromium.launch();
  try {
    // One tap for all.
    const { context, page, requests } = await openApp(browser, book);
    const offer = await page.locator('[data-tips-offer]').innerText().catch(() => '');
    check(/Reading tips for big volumes/.test(offer) && /your 2 reading-order collections/.test(offer) && /few cents per collection/.test(offer), 'Collections offers tips for the reading orders made before them, with the cost', offer);
    await page.click('[data-tips-add]');
    await page.waitForFunction(() => !document.querySelector('[data-tips-offer]'), null, { timeout: 20000 }).catch(() => {});
    const toast = await page.locator('#toast').innerText().catch(() => '');
    check(/Reading tips added: 1 in 1 collections/.test(toast), 'it says what was added', toast);
    check(requests.length === 2, 'the AI was asked about the collection with a big volume only (the small one cost nothing)', requests.length);
    const system = requests[0]?.system?.[0]?.text || '', asked = requests[0]?.messages?.[0]?.content?.[0]?.text || '';
    check(/A ordem e os itens da coleção não mudam/.test(system) && /inglês \(English\)/.test(system), 'the AI is told the order stays and the app\'s language');
    check(/Coleção: Days of Future Past/.test(asked) && /\[\[c1\]\] X-Men Omnibus Vol 2 \(arquivo: X-Men Omnibus Vol 2\.cbz\) — pasta: Marvel \/ X-Men — 900 MB/.test(asked), 'the AI sees the collection\'s items, with what shows a big volume', asked);
    check(requests[0]?.tools?.some(tool => tool.name === 'set_reading_tips') && requests[0]?.tools?.some(tool => tool.name === 'read_comic_details') && requests[0]?.tools?.some(tool => tool.name === 'web_fetch'), 'it can read the files\' details and research the volumes');
    check(!requests[0]?.tools?.some(tool => tool.name === 'read_volume'), 'and reads no volume page by page (that is each volume\'s Detailed tips)', JSON.stringify((requests[0]?.tools || []).map(tool => tool.name)));
    await page.click('.collection-card[aria-label="Days of Future Past"]'); await page.waitForTimeout(600);
    const tip = await page.locator('.order-grid [data-reading-tip]').allInnerTexts();
    check(tip.length === 1 && /Only chapters 2 and 3/.test(tip[0]) && /Open at chapter 2 · p\. 5/.test(tip[0]), 'the tip is under the omnibus, with its button', JSON.stringify(tip));
    check(await page.locator('.order-grid [data-tip-detail]').count() === 1, 'only the big volume offers its detailed tips', await page.locator('.order-grid [data-tip-detail]').count());
    const order = await page.locator('.order-grid .comic-card .comic-title').allTextContents();
    check(JSON.stringify(order) === JSON.stringify(['X-Men Omnibus Vol 2', 'Uncanny X-Men 146']), 'the order did not change', JSON.stringify(order));
    check(/Update reading tips/.test(await page.locator('[data-tips-one]').innerText()), 'the collection offers to update its tips');
    // After a reload: nothing is offered again; the tip stays.
    await page.reload(); await page.waitForSelector('[data-view="collections"]:visible'); await page.waitForTimeout(500);
    await page.click('[data-view="collections"]:visible'); await page.waitForTimeout(400);
    check(await page.locator('[data-tips-offer]').count() === 0, 'once done, the offer does not come back');
    await page.click('.collection-card[aria-label="Small saga"]'); await page.waitForTimeout(400);
    check(await page.locator('.order-grid [data-reading-tip]').count() === 0 && /Add reading tips/.test(await page.locator('[data-tips-one]').innerText()), 'the small collection has no tips, and can still ask for them');
    check(!page.errors.length, 'no page errors', page.errors);
    await context.close();

    // "Not now", then one collection by its own button.
    const second = await openApp(browser, book);
    await second.page.click('[data-tips-later]'); await second.page.waitForTimeout(300);
    check(await second.page.locator('[data-tips-offer]').count() === 0, '"Not now" hides the offer');
    await second.page.reload(); await second.page.waitForSelector('[data-view="collections"]:visible'); await second.page.waitForTimeout(400);
    await second.page.click('[data-view="collections"]:visible'); await second.page.waitForTimeout(300);
    check(await second.page.locator('[data-tips-offer]').count() === 0, '…and it stays hidden');
    await second.page.click('.collection-card[aria-label="Days of Future Past"]'); await second.page.waitForTimeout(400);
    await second.page.click('[data-tips-one]');
    await second.page.waitForSelector('.order-grid [data-reading-tip]', { timeout: 20000 }).catch(() => {});
    check(await second.page.locator('.order-grid [data-reading-tip]').count() === 1, 'a collection\'s own button adds its tips');
    check(second.requests.length === 2, 'one collection, one question to the AI', second.requests.length);
    check(!second.page.errors.length, 'no page errors', second.page.errors);
    await second.context.close();
  } catch (error) { results.push('SCRIPT ERROR ' + String(error.message || error).split('\n')[0]); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

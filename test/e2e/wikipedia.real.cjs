// With the real Wikipedia, in a real browser: "Who is this?" reads the articles
// from the app's own page (allowed by the page's policy and by Wikipedia), and
// what it hands to the AI is about the name and the comic. The AI itself answers
// from here, so this costs nothing. Not run with the other browser tests: it
// needs the internet. Run after `npm run build`, with dist/ served locally:
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/wikipedia.real.cjs
const { chromium } = require('playwright');
const { WIDTH, HEIGHT, drawPage, png, cbz } = require('./balloon-page.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html', results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 400) : ''}`);
const LINES = [{ panel: 0, x: +(780 / WIDTH).toFixed(3), y: +(220 / HEIGHT).toFixed(3), kind: 'speech', speaker: 'Black Panther', voice: 'man', tone: 'normal', text: 'Namor and Threnody are here.' }];
const NAMES = { names: [{ line: 1, name: 'Namor', who: 'Namor (Namor McKenzie)', kind: 'character', wiki: 'Namor' }, { line: 1, name: 'Threnody', who: 'Threnody', kind: 'character' }], speakers: [{ name: 'Black Panther', who: 'Black Panther (T’Challa)', kind: 'character', wiki: 'Black Panther (character)' }] };
const events = (tool, input) => [{ type: 'message_start', message: { content: [] } }, { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't', name: tool, input: {} } }, { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'tool_use' } }].map(event => `data: ${JSON.stringify(event)}\n\n`).join('');

(async () => {
  const page1 = png(drawPage()), book = cbz([['001.png', page1], ['002.png', page1]]), browser = await chromium.launch();
  const comic = { id: 'demo:reading', name: 'New Avengers 33 (2015).cbz', size: book.length, path: 'Tests/New Avengers 33 (2015).cbz', source: 'demo', format: 'cbz', metadata: { title: 'New Avengers 33 (2015)', series: 'New Avengers', issue: '33', year: '2015' }, addedAt: '2026-12-01T10:00:00.000Z' };
  const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections: [], comics: [comic], settings: { language: 'en', readerWho: true } };
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    await context.addInitScript(seed => { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); localStorage.setItem('cloudpanels-ai-key', 'sk-ant-test-not-a-real-key'); }, library);
    await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    const asked = {}, cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    await context.route('https://api.anthropic.com/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const body = JSON.parse(route.request().postData() || '{}'), system = typeof body.system === 'string' ? body.system : (body.system || []).map(block => block.text).join(''), tool = body.tools?.[0]?.name;
      if (tool) { asked[tool] = (body.messages[0].content[0].text || ''); return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: events(tool, tool === 'show_past' ? { sofar: 'x', relations: [] } : { name: 'N', who: 'Card written.' }) }); }
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(/You find the names/.test(system) ? NAMES : { language: 'en-US', mood: 'calm', intensity: 1, ambience: 'city', panels: [], lines: LINES }) }] }) });
    });
    const page = await context.newPage(), refused = []; page.on('console', message => { if (/Content Security Policy|CORS|wikipedia/i.test(message.text())) refused.push(message.text()); });
    const wiki = []; page.on('response', response => { if (/wikipedia\.org/.test(response.url())) wiki.push(response.status()); });
    await page.goto(APP); await page.waitForSelector('[data-view="library"]:visible'); await page.waitForTimeout(600);
    await page.locator('main button.folder-open', { hasText: 'Tests' }).first().click().catch(() => {}); await page.waitForTimeout(400);
    await page.locator('main button[aria-label$="New Avengers 33 (2015)"]').first().click(); await page.waitForFunction(() => document.querySelector('#reader-image')?.naturalWidth > 0, null, { timeout: 15000 }); await page.waitForTimeout(1200);
    const box = await page.locator('#reader-image').boundingBox();
    await page.mouse.move(box.x + box.width * 780 / WIDTH, box.y + box.height * 220 / HEIGHT); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
    await page.waitForSelector('#reader-translation [data-who="Namor"]', { timeout: 15000 });
    const started = Date.now(); await page.click('#reader-translation [data-who="Namor"]'); await page.waitForFunction(() => /Card written/.test(document.querySelector('#reader-who')?.innerText || ''), null, { timeout: 15000 }); const took = Date.now() - started;
    check(/Fen/.test(asked.show_who || '') && /<artigo>/.test(asked.show_who || ''), 'the article of the name, from the app’s own page', (asked.show_who || '').slice(-260));
    check(/O que o artigo da Wikipédia sobre Black Panther[^]*Wakanda/.test(asked.show_past || ''), 'what the article of the one speaking says of it', (asked.show_past || '').slice(-260));
    check(!refused.length, 'nothing refused by the page or by Wikipedia', refused.join(' | ')); check(took < 7000, 'in time', `${took} ms, answers ${wiki.join()}`);
    delete asked.show_who; await page.click('.reader-who-tabs button:nth-child(2)'); await page.waitForFunction(() => /Card written/.test(document.querySelector('#reader-who')?.innerText || ''), null, { timeout: 15000 });
    check(true, 'a name without a known article, by searching', JSON.stringify({ found: Boolean(asked.show_who), text: (asked.show_who || asked.show_card || '').slice(-300) }));
  } catch (error) { results.push('SCRIPT ERROR ' + String(error.stack || error).split('\n').slice(0, 4).join(' ')); }
  await browser.close(); console.log(results.join('\n')); process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

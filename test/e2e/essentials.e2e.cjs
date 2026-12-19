// Browser test: essentials and complements. The assistant (its AI answered
// from here, with a fake key) proposes a reading order with a complement
// (an extra comic and an extra missing issue); the card marks them "extra"
// and offers "Only essentials", off by default; with it on, the collection is
// created without them, and the missing issue placed before a complement
// keeps its place. The answer's sources are links. Run after `npm run build`,
// with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/essentials.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);

const comic = (id, title) => ({ id, name: `${title}.cbz`, size: 1000, path: `Marvel/Event/${title}.cbz`, source: 'demo', format: 'cbz', metadata: { title }, addedAt: '2026-12-01T10:00:00.000Z' });
const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections: [],
  comics: [comic('demo:e1', 'Event 001'), comic('demo:e2', 'Event 002'), comic('demo:p1', 'Event Prelude'), comic('demo:t1', 'Event Tie-in 001')], settings: { language: 'en' } };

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
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    await context.addInitScript(seed => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); localStorage.setItem('cloudpanels-ai-key', 'sk-ant-test-not-a-real-key'); sessionStorage.setItem('seeded', '1'); }
    }, library);
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    // Library codes follow the comics' order by path: c1 Event 001, c2 Event 002, c3 Prelude, c4 Tie-in.
    const answers = [
      () => toolTurn('toolu_1', 'propose_collection', { name: 'Event', sources: [{ title: 'Comic Book Herald', url: 'https://www.comicbookherald.com/event/' }],
        order: [{ ref: 'c3', kind: 'extra' }, { ref: 'c1' }, { missing: 'Event #2 Director\'s Cut' }, { ref: 'c4', kind: 'extra' }, { missing: 'Event: Tie-in #2', kind: 'extra' }, { ref: 'c2' }] }),
      () => textTurn('Ready: check the card.\n\nSources: [Comic Book Herald – Event](https://www.comicbookherald.com/event/), https://en.wikipedia.org/wiki/Event_(comics)'),
    ];
    await context.route('https://api.anthropic.com/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const next = answers.shift();
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: next ? next() : textTurn('Done.') });
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(APP); await page.waitForSelector('[data-view="assistant"]:visible'); await page.waitForTimeout(600);
    await page.click('[data-view="assistant"]:visible'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', 'Make the Event reading order');
    await page.click('main button[type="submit"]');
    await page.waitForSelector('[data-collection-proposal]', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(800);

    const card = page.locator('[data-collection-proposal="Event"]');
    await card.locator('.ai-collection-more').click().catch(() => {});
    const rows = await card.locator('.ai-collection-list li').evaluateAll(list => list.map(li => `${li.querySelector('.ai-collection-name').textContent}${li.hasAttribute('data-extra') ? ' [extra]' : ''}`));
    check(JSON.stringify(rows) === JSON.stringify(['Event Prelude [extra]', 'Event 001', 'Event #2 Director\'s Cut', 'Event Tie-in 001 [extra]', 'Event: Tie-in #2 [extra]', 'Event 002']), 'the card marks the complements as extra, in their place', JSON.stringify(rows));
    check(await card.locator('em.extra-pill').count() === 3 && (await card.locator('em.extra-pill').first().textContent()) === 'extra', 'with an "extra" tag');
    const toggle = card.locator('[data-only-essentials]');
    check(await toggle.count() === 1 && !(await toggle.isChecked()), '"Only essentials" is offered, off by default');
    const label = await card.locator('.ai-essentials').textContent();
    check(/Only essentials/.test(label), 'named "Only essentials"', label);
    const box = await card.locator('.ai-essentials').boundingBox();
    check(box && box.x >= 0 && box.x + box.width <= 360, 'fits a small phone', JSON.stringify(box));
    await toggle.check(); await page.waitForTimeout(200);
    await card.locator('.ai-collection-more').click().catch(() => {});
    const onlyRows = await card.locator('.ai-collection-list li .ai-collection-name').allTextContents();
    check(JSON.stringify(onlyRows) === JSON.stringify(['Event 001', 'Event #2 Director\'s Cut', 'Event 002']), 'with it on, the order shows only the essentials', JSON.stringify(onlyRows));
    const summary = await card.locator(':scope > p.muted').first().textContent();
    check(/2 comics in reading order · 1 not in your library · 3 extras left out/.test(summary), 'and says how many extras were left out', summary);
    await card.locator('[data-collection-confirm]').click(); await page.waitForTimeout(500);
    check(await card.locator('.ai-essentials').isHidden(), 'the switch goes away once the collection is created');
    // The links of the answer, before leaving the chat.
    const links = await page.locator('.message.assistant .ai-rich a.ai-link').evaluateAll(list => list.map(a => `${a.textContent}|${a.getAttribute('href')}|${a.target}|${a.rel}`));
    await card.locator('text=Open collection').click().catch(() => {});
    await page.waitForSelector('.order-grid', { timeout: 8000 }).catch(() => {});
    const order = await page.locator('.order-grid > *').evaluateAll(list => list.map(node => (node.querySelector('.comic-title, h3, .title, strong')?.textContent || node.textContent).trim().replace(/\s+/g, ' ').slice(0, 40)));
    check(order.length === 3 && /Event 001/.test(order[0]) && /Director's Cut/.test(order[1]) && /Event 002/.test(order[2]), 'the collection is created without the complements, the missing issue in its place', JSON.stringify(order));

    // The answer's sources are links that open outside the app.
    check(links.length === 2 && links[0] === 'Comic Book Herald – Event|https://www.comicbookherald.com/event/|_blank|noopener noreferrer', 'a source written as [name](address) is a link', JSON.stringify(links));
    check(links[1] === 'en.wikipedia.org|https://en.wikipedia.org/wiki/Event_(comics)|_blank|noopener noreferrer', 'a bare address is a link named by its site', links[1]);

    // Reloaded, the card shows what became of it.
    await page.reload(); await page.waitForTimeout(800);
    await page.click('[data-view="assistant"]:visible'); await page.waitForSelector('[data-collection-proposal="Event"]');
    check(await page.locator('[data-collection-proposal="Event"] .ai-collection-done').count() === 1, 'after a reload the card shows it was created');
    check(errors.length === 0, 'no page errors', errors.join(' | '));
  } finally { await browser.close(); }
  console.log(results.join('\n'));
  if (results.some(line => line.startsWith('FAIL'))) process.exitCode = 1;
})();

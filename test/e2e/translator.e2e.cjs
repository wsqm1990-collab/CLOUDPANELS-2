// Browser test: the balloon translator. A comic whose pages have balloons
// (drawn here) and an AI that answers with lines placed a little off, as real
// answers sometimes are: holding a finger on a balloon must give that balloon,
// not the one next to it; an AI that is busy is asked once more; a failure is
// said and kept in Settings → Diagnostics. Nothing goes to the real AI: its
// address answers from here. Run after `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/translator.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const { WIDTH, HEIGHT, drawPage, png, cbz } = require('./balloon-page.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 200) : ''}`);

// ---- What the AI answers: the upper balloon's line placed too low (at the top of the balloon under it).
const at = (x, y) => ({ x: +(x / WIDTH).toFixed(3), y: +(y / HEIGHT).toFixed(3) });
const SCRIPT = { language: 'en-US', mood: 'tense', intensity: 2, ambience: 'city', panels: [], lines: [
  { panel: 0, ...at(780, 330), kind: 'speech', speaker: 'Spider-Man', voice: 'man', tone: 'normal', text: 'Where are they going?', translation: 'Para onde eles vão?' },
  { panel: 0, ...at(780, 392), kind: 'speech', speaker: 'Spider-Man', voice: 'man', tone: 'normal', text: 'Something is wrong', translation: 'Tem algo errado' },
  { panel: 0, ...at(300, 900), kind: 'speech', speaker: 'Doctor Strange', voice: 'man', tone: 'normal', text: 'It is magic', translation: 'É magia' },
] };
const comic = { id: 'demo:balloons-test', name: 'Balloons 01.cbz', size: 0, path: 'Tests', source: 'demo', format: 'cbz', metadata: { title: 'Balloons 01' }, addedAt: '2026-12-01T10:00:00.000Z' };
const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections: [], comics: [comic],
  settings: { language: 'en', readerTranslate: true, readerTranslateTo: 'pt-BR' } };

(async () => {
  const page1 = png(drawPage()), book = cbz([['001.png', page1], ['002.png', page1], ['003.png', page1]]);
  library.comics[0].size = book.length;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true });
    await context.addInitScript(seed => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); localStorage.setItem('cloudpanels-ai-key', 'sk-ant-test-not-a-real-key'); sessionStorage.setItem('seeded', '1'); }
    }, library);
    await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    // The AI's address answers from here: as said, busy for a while, or with the script.
    const answers = []; let asked = 0;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    await context.route('https://api.anthropic.com/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      asked++;
      const next = answers.shift() || 'script';
      if (next === 'busy') return route.fulfill({ status: 529, headers: cors, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }) });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(SCRIPT) }] }) });
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(APP); await page.waitForSelector('[data-view="library"]:visible'); await page.waitForTimeout(600);
    await page.locator('main button.folder-open', { hasText: 'Tests' }).first().click().catch(() => {}); await page.waitForTimeout(400);
    await page.locator('main button[aria-label$="Balloons 01"]').first().click();
    await page.waitForFunction(() => document.querySelector('#reader')?.open && document.querySelector('#reader-image')?.complete && document.querySelector('#reader-image').naturalWidth > 0, null, { timeout: 15000 });
    await page.waitForTimeout(1200);
    // A finger held on the page at a point of the picture (in its pixels).
    const hold = async (x, y) => {
      const box = await page.locator('#reader-image').boundingBox();
      const point = { x: box.x + box.width * x / WIDTH, y: box.y + box.height * y / HEIGHT };
      await page.mouse.move(point.x, point.y); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
    };
    const card = async (wait = 12000) => {
      await page.waitForFunction(() => { const node = document.querySelector('#reader-translation'); return node && !node.hidden && !/Translating/.test(node.textContent); }, null, { timeout: wait }).catch(() => {});
      return page.evaluate(() => { const node = document.querySelector('#reader-translation'); return node && !node.hidden ? [...node.querySelectorAll('p')].map(p => p.textContent).join(' | ') : ''; });
    };
    const closeCard = () => page.evaluate(() => document.querySelector('#reader-translation')?.click());
    // The top of the lower balloon: its own line (the AI's line for the balloon above is nearer the finger).
    await hold(780, 340);
    let shown = await card();
    check(shown.startsWith('Tem algo errado') && shown.includes('Something is wrong'), 'the balloon under the finger, not the one above', shown);
    await closeCard();
    await hold(780, 200); shown = await card();
    check(shown.startsWith('Para onde eles vão?'), 'the balloon above, held on it', shown);
    await closeCard();
    await hold(300, 905); shown = await card();
    check(shown.startsWith('É magia'), 'a balloon elsewhere on the page', shown);
    await closeCard();
    await hold(150, 1450); shown = await card();
    check(/No balloon here/.test(shown), 'away from the balloons: none', shown);
    await closeCard();
    check(asked === 1, 'the AI read the page once for all of it', `asked ${asked}`);
    // Next page: the AI busy once, then answering: asked once more by itself.
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(1500);
    answers.push('busy');
    await hold(780, 340); shown = await card(20000);
    check(shown.startsWith('Tem algo errado'), 'busy once: asked again a moment later, and translated', shown);
    check(asked === 3, 'two requests for that page', `asked ${asked}`);
    await closeCard();
    // Last page: busy both times: said, and kept in the diagnostics.
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(1500);
    answers.push('busy', 'busy');
    await hold(780, 340); shown = await card(20000);
    check(/Could not translate right now/.test(shown), 'busy twice: it says it could not translate', shown);
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('cloudpanels-diagnostics-v1') || '[]').find(entry => entry.where === 'translate'));
    check(Boolean(kept) && /"status":529/.test(kept.extra || '') && /"attempts":2/.test(kept.extra || ''), 'the failure is kept in Settings → Diagnostics', kept && `${kept.message} ${kept.extra}`);
    check(errors.length === 0, 'no page errors', errors.join(' | '));
    await context.close();
  } catch (error) { results.push('SCRIPT ERROR ' + String(error.stack || error).split('\n').slice(0, 3).join(' ')); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

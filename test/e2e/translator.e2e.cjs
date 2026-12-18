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
const zlib = require('zlib');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 200) : ''}`);

// ---- A page with balloons: 1040 x 1600, hatched like a drawing, three white balloons with lettering.
const WIDTH = 1040, HEIGHT = 1600;
const GLYPHS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], G: ['01111', '10000', '10000', '10011', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'], I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'], N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'], Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
};
// Balloons: centre and radii in pixels, and their lettering.
const BALLOONS = [
  { cx: 780, cy: 220, rx: 200, ry: 70, words: ['WHERE ARE', 'THEY GOING?'] },
  { cx: 780, cy: 390, rx: 200, ry: 70, words: ['SOMETHING', 'IS WRONG'] },
  { cx: 300, cy: 900, rx: 220, ry: 80, words: ['IT IS MAGIC'] },
];
function drawPage() {
  const data = Buffer.alloc(WIDTH * HEIGHT * 4);
  const set = (x, y, [r, g, b]) => { if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return; const o = (y * WIDTH + x) * 4; data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255; };
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) set(x, y, (x + y) % 9 < 2 || (x * 7 + y * 13) % 97 === 0 ? [25, 25, 25] : [128, 128, 128]);
  for (const { cx, cy, rx, ry, words } of BALLOONS) {
    for (let y = Math.floor(cy - ry - 3); y <= cy + ry + 3; y++) for (let x = Math.floor(cx - rx - 3); x <= cx + rx + 3; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d <= 1) set(x, y, [255, 255, 255]); else if (d <= 1.12) set(x, y, [0, 0, 0]);
    }
    words.forEach((line, row) => {
      let x = Math.round(cx - line.length * 7); const y = cy - (words.length * 22) / 2 + row * 22;
      for (const char of line) {
        const glyph = GLYPHS[char];
        if (glyph) glyph.forEach((bits, gy) => [...bits].forEach((bit, gx) => { if (bit === '1') for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) set(x + gx * 2 + dx, y + gy * 2 + dy, [10, 10, 10]); }));
        x += 14;
      }
    });
  }
  return data;
}
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = bytes => { let c = 0xffffffff; for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(rgba) {
  const raw = Buffer.alloc((WIDTH * 4 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) rgba.copy(raw, y * (WIDTH * 4 + 1) + 1, y * WIDTH * 4, (y + 1) * WIDTH * 4);
  const chunk = (type, body) => { const length = Buffer.alloc(4), crc = Buffer.alloc(4), typed = Buffer.concat([Buffer.from(type, 'latin1'), body]); length.writeUInt32BE(body.length); crc.writeUInt32BE(crc32(typed)); return Buffer.concat([length, typed, crc]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// A CBZ (a zip with its pages stored as they are).
function cbz(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const [name, body] of files) {
    const crc = crc32(body), named = Buffer.from(name, 'latin1');
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(body.length, 22); local.writeUInt16LE(named.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(body.length, 24); central.writeUInt16LE(named.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, named, body); centrals.push(central, named); offset += 30 + named.length + body.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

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

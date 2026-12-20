// A real check of reading a big volume, with the real AI (only on GitHub, in
// the benchmark workflow, with the ANTHROPIC_API_KEY secret; never printed).
// A 100-page "omnibus" is drawn here, so its answer is known: the volume's
// cover, credits and contents (pages 1–3); four issues of 23 pages, each a
// cover, a title page and 21 story pages (they start on pages 4, 27, 50, 73);
// and a cover gallery (96–100), whose small covers must not be taken for
// issues. The assistant is asked where each issue starts; the map the app
// keeps is compared with the known pages. Not part of `npm test`.
//   ANTHROPIC_API_KEY=… CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/volume-reading.real.cjs
const { chromium } = require('playwright');
const { writeFileSync, mkdirSync } = require('fs');
const { cbz } = require('./test-files.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const KEY = process.env.ANTHROPIC_API_KEY || '';
const ISSUES = [{ start: 4, number: 141, month: 'JAN', title: 'DAYS OF FUTURE PAST', colour: '#7a1f1f' }, { start: 27, number: 142, month: 'FEB', title: 'MIND OUT OF TIME!', colour: '#1f4d7a' },
  { start: 50, number: 143, month: 'MAR', title: 'DEMON', colour: '#2f6b2a' }, { start: 73, number: 144, month: 'APR', title: 'EVEN IN DEATH', colour: '#5c2a6b' }];
const ISSUE_PAGES = 23, GALLERY = 96, PAGES = 100;
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 400) : ''}`);

// Draws every page in the browser and returns them as JPEG bytes.
async function drawVolume(page) {
  const pictures = await page.evaluate(({ ISSUES, ISSUE_PAGES, GALLERY, PAGES }) => {
    const W = 1000, H = 1500, out = [];
    let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const c = canvas.getContext('2d');
    const text = (value, x, y, size, colour = '#000', align = 'center', weight = 'bold') => { c.fillStyle = colour; c.font = `${weight} ${size}px Arial, Helvetica, sans-serif`; c.textAlign = align; c.fillText(value, x, y); };
    const figure = (x, y, scale, colour) => {
      c.fillStyle = colour; c.beginPath(); c.arc(x, y - 160 * scale, 70 * scale, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(x - 120 * scale, y + 220 * scale); c.lineTo(x, y - 90 * scale); c.lineTo(x + 120 * scale, y + 220 * scale); c.closePath(); c.fill();
      c.fillRect(x - 200 * scale, y - 40 * scale, 400 * scale, 50 * scale);
    };
    const cover = (issue, x = 0, y = 0, s = 1) => {
      c.save(); c.translate(x, y); c.scale(s, s);
      c.fillStyle = issue.colour; c.fillRect(0, 0, W, H);
      text('UNCANNY', W / 2 + 60, 170, 120, '#ffde00'); text('X-MEN', W / 2 + 60, 360, 210, '#ffde00');
      c.fillStyle = '#fff'; c.fillRect(30, 30, 190, 230); text('MARVEL', 125, 80, 40, '#d00000'); text(String(issue.number), 125, 170, 80); text(issue.month, 125, 230, 40);
      figure(W / 2, 900, 1.4, '#f0f0f0'); figure(W / 2 - 280, 1000, .8, '#111'); figure(W / 2 + 280, 1000, .8, '#111');
      c.fillStyle = '#fff'; c.fillRect(70, H - 250, W - 140, 150); text(issue.title, W / 2, H - 150, 62);
      c.restore();
    };
    const story = (number, { splash = null } = {}) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
      const top = splash ? 640 : 60;
      if (splash) {
        figure(W / 2, 330, .9, '#b33');
        text(splash.title, W / 2, 470, 72, '#111');
        c.fillStyle = '#ffe9a8'; c.fillRect(120, 510, W - 240, 90); c.strokeRect(120, 510, W - 240, 90);
        text(`CHRIS CLAREMONT & JOHN BYRNE  •  UNCANNY X-MEN #${splash.number}`, W / 2, 568, 30, '#222', 'center', 'normal');
      }
      const rows = splash ? 2 : 3, rowH = (H - top - 120) / rows;
      for (let r = 0; r < rows; r++) for (let k = 0; k < 2; k++) {
        const x = 50 + k * 460, y = top + r * rowH, w = 440, h = rowH - 30;
        c.fillStyle = `hsl(${Math.floor(random() * 360)}, 45%, 82%)`; c.fillRect(x, y, w, h); c.lineWidth = 6; c.strokeStyle = '#000'; c.strokeRect(x, y, w, h);
        figure(x + w * (.3 + random() * .4), y + h * .62, .45, `hsl(${Math.floor(random() * 360)}, 50%, 40%)`);
        c.fillStyle = '#fff'; c.beginPath(); c.ellipse(x + w * .5, y + 70, 160, 48, 0, 0, Math.PI * 2); c.fill(); c.lineWidth = 3; c.stroke();
        c.fillStyle = '#222'; for (let l = 0; l < 3; l++) c.fillRect(x + w * .5 - 110, y + 48 + l * 18, 220 - l * 40, 7);
      }
      text(String(number), W / 2, H - 40, 26, '#333', 'center', 'normal');
    };
    const page = draw => { draw(); out.push(canvas.toDataURL('image/jpeg', .82).split(',')[1]); };
    // The volume's opening.
    page(() => { c.fillStyle = '#0d1b2a'; c.fillRect(0, 0, W, H); text('X-MEN', W / 2, 330, 220, '#ffde00'); text('OMNIBUS', W / 2, 470, 120, '#fff'); text('VOLUME 2', W / 2, 580, 70, '#9cc'); figure(W / 2, 1050, 1.5, '#e8e8e8'); });
    page(() => { c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); text('X-MEN OMNIBUS VOL. 2', W / 2, 300, 60); ['Collecting UNCANNY X-MEN #141–144', 'Writer: Chris Claremont', 'Penciler: John Byrne', 'Inker: Terry Austin', 'Marvel Comics'].forEach((line, i) => text(line, W / 2, 480 + i * 70, 36, '#222', 'center', 'normal')); });
    page(() => { c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); text('CONTENTS', W / 2, 220, 80); [...ISSUES.map(issue => [`UNCANNY X-MEN #${issue.number}`, issue.start]), ['COVER GALLERY', GALLERY]].forEach(([label, at], i) => { text(label, 140, 400 + i * 90, 42, '#111', 'left', 'normal'); text(String(at), W - 140, 400 + i * 90, 42, '#111', 'right', 'normal'); }); });
    // The four issues.
    for (const issue of ISSUES) {
      page(() => cover(issue));
      page(() => story(issue.start + 1, { splash: { title: issue.title, number: issue.number } }));
      for (let n = issue.start + 2; n < issue.start + ISSUE_PAGES; n++) page(() => story(n));
    }
    // The cover gallery: small covers, two to four a page.
    page(() => { c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); text('COVER GALLERY', W / 2, 300, 90); cover(ISSUES[0], 250, 450, .5); text('UNCANNY X-MEN #141 COVER', W / 2, 1250, 34, '#333', 'center', 'normal'); });
    for (let p = GALLERY + 1; p <= PAGES; p++) page(() => { c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); [0, 1].forEach(i => { const issue = ISSUES[(p + i) % 4]; cover(issue, 60 + i * 470, 250, .41); text(`#${issue.number} VARIANT`, 270 + i * 470, 950, 28, '#333', 'center', 'normal'); }); text(String(p), W / 2, H - 40, 26, '#333', 'center', 'normal'); });
    return out;
  }, { ISSUES, ISSUE_PAGES, GALLERY, PAGES });
  return pictures.map(data => Buffer.from(data, 'base64'));
}

(async () => {
  // VOLUME_PREVIEW=folder: only draw the volume and save its pages there, to look at them.
  if (process.env.VOLUME_PREVIEW) {
    const browser = await chromium.launch(), page = await browser.newPage(), pages = await drawVolume(page);
    mkdirSync(process.env.VOLUME_PREVIEW, { recursive: true });
    pages.forEach((bytes, i) => writeFileSync(`${process.env.VOLUME_PREVIEW}/${String(i + 1).padStart(3, '0')}.jpg`, bytes));
    await browser.close(); console.log(`${pages.length} pages drawn`); return;
  }
  if (!/^sk-ant-/.test(KEY)) { console.log('FAIL no ANTHROPIC_API_KEY'); process.exit(2); }
  const started = Date.now(), usage = [];
  const browser = await chromium.launch();
  const out = { pages: PAGES, expected: { issues: ISSUES.map(issue => issue.start), gallery: GALLERY } };
  try {
    const drawing = await browser.newPage();
    const pages = await drawVolume(drawing);
    await drawing.close();
    check(pages.length === PAGES, 'the volume was drawn', pages.length);
    const book = cbz(pages.map((bytes, i) => [`${String(i + 1).padStart(3, '0')}.jpg`, bytes]));
    const omnibus = { id: 'demo:omni', name: 'X-Men Omnibus Vol 2.cbz', size: book.length, path: 'Marvel/X-Men', source: 'demo', format: 'cbz', metadata: { title: 'X-Men Omnibus Vol 2' }, addedAt: '2026-12-01T10:00:00.000Z' };
    const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections: [], comics: [omnibus], settings: { language: 'pt-BR' } };
    const context = await browser.newContext({ viewport: { width: 820, height: 1180 } });
    await context.addInitScript(({ seed, key }) => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); localStorage.setItem('cloudpanels-ai-key', key); sessionStorage.setItem('seeded', '1'); }
    }, { seed: library, key: KEY });
    await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    // The usage of every AI answer (to know what reading a volume costs).
    page.on('response', async response => {
      if (!response.url().startsWith('https://api.anthropic.com/v1/messages') || response.request().method() !== 'POST') return;
      const stream = /"stream":true/.test(response.request().postData() || '');
      const body = await response.text().catch(() => '');
      if (!stream) { try { usage.push({ kind: 'volume', ...JSON.parse(body).usage }); } catch {} return; }
      const total = { kind: 'assistant' };
      for (const line of body.split('\n')) if (line.startsWith('data:')) { try { const event = JSON.parse(line.slice(5)); Object.assign(total, event.message?.usage || {}, event.usage || {}); } catch {} }
      usage.push(total);
    });
    await page.goto(APP); await page.waitForSelector('[data-view="assistant"]:visible'); await page.waitForTimeout(800);
    await page.click('[data-view="assistant"]:visible'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', 'Em que página começa e termina cada edição dentro do meu X-Men Omnibus Vol 2?');
    await page.click('main button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('.ai-pending') && document.querySelector('main button[type="submit"]')?.textContent !== 'Parar', null, { timeout: 15 * 60 * 1000, polling: 2000 }).catch(() => {});
    out.answer = (await page.locator('.message.assistant').last().innerText().catch(() => '')).slice(0, 4000);
    out.map = await page.evaluate(() => { try { return Object.values(JSON.parse(localStorage.getItem('cloudpanels.volume-maps.v1') || '{}'))[0] || null; } catch { return null; } });
    out.seconds = Math.round((Date.now() - started) / 1000);
    out.usage = usage;
    const price = u => (u.input_tokens || 0) * 2e-6 + (u.output_tokens || 0) * 10e-6 + (u.cache_read_input_tokens || 0) * .1e-6 + (u.cache_creation_input_tokens || 0) * 2.5e-6 + (u.server_tool_use?.web_search_requests || 0) * .01;
    out.cost = { volume: usage.filter(u => u.kind === 'volume').reduce((sum, u) => sum + price(u), 0), assistant: usage.filter(u => u.kind === 'assistant').reduce((sum, u) => sum + price(u), 0) };
    const parts = out.map?.parts || [];
    const issueStarts = parts.filter(part => part.kind === 'issue').map(part => part.start);
    check(out.map?.method === 'pages', 'the volume was read page by page', out.map?.method);
    check(JSON.stringify(issueStarts) === JSON.stringify(ISSUES.map(issue => issue.start)), 'each issue starts exactly where it does (4, 27, 50, 73)', JSON.stringify(parts.map(part => [part.start, part.end, part.kind, part.label || ''])));
    check(ISSUES.every((issue, i) => new RegExp(`\\b${issue.number}\\b`).test(parts.filter(part => part.kind === 'issue')[i]?.label || '')), 'and which issue each one is (#141–#144)', JSON.stringify(parts.filter(part => part.kind === 'issue').map(part => part.label)));
    const last = parts.filter(part => part.kind === 'issue').at(-1);
    check(last?.end === GALLERY - 1 && parts.some(part => part.start === GALLERY && part.kind !== 'issue'), 'the last issue ends before the cover gallery, which is not taken for issues', JSON.stringify(parts.slice(-3)));
    check(/\b27\b/.test(out.answer) && /\b50\b/.test(out.answer), 'the answer gives the pages', out.answer.slice(0, 300));
    check(!errors.length, 'no page errors', errors.join(' | '));
    await context.close();
  } catch (error) { results.push('SCRIPT ERROR ' + (error.stack || error)); }
  await browser.close();
  out.results = results;
  mkdirSync('bench/results', { recursive: true });
  writeFileSync('bench/results/volume-real.json', JSON.stringify(out, null, 1));
  console.log(results.join('\n'));
  console.log(`Time ${out.seconds}s · cost of reading the volume US$ ${out.cost?.volume?.toFixed(4)} · assistant US$ ${out.cost?.assistant?.toFixed(4)}`);
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

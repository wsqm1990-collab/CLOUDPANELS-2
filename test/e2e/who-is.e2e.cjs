// Browser test: "Who is this?". On a small phone, holding a finger on a balloon
// shows its translation as always and, under it, the names in the balloon; a tap
// on one opens its card (who, origin, the story so far, relations), written from
// Wikipedia in two parts at the same time; "More" adds the other stories, with
// the ones in the library ready to open, and "Ask more" goes on in the assistant.
// Each name is asked once and kept on the device. With the translator off the
// hold shows only the names; with both off, nothing. Nothing goes to the real AI
// nor to Wikipedia: their addresses answer from here. Run after
// `npm run build`, with dist/ served locally:
//   (cd dist && python3 -m http.server 8099) &
//   CLOUDPANELS_URL=http://127.0.0.1:8099/index.html node test/e2e/who-is.e2e.cjs
// Needs Playwright with Chromium. Not part of `npm test`.
const { chromium } = require('playwright');
const { WIDTH, HEIGHT, drawPage, png, cbz } = require('./balloon-page.cjs');

const APP = process.env.CLOUDPANELS_URL || 'http://127.0.0.1:8099/index.html';
const results = [];
const check = (ok, what, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${what}${detail ? ' — ' + String(detail).slice(0, 260) : ''}`);

// ---- What the AI answers: the page's lines, the names in them, a card, the other stories.
const at = (x, y) => ({ x: +(x / WIDTH).toFixed(3), y: +(y / HEIGHT).toFixed(3) });
const LINES = [
  { panel: 0, ...at(780, 220), kind: 'speech', speaker: 'Dr. Watson', voice: 'man', tone: 'normal', text: 'If Moriarty is alive, Mycroft already knows.', translation: 'Se Moriarty está vivo, Mycroft já sabe.' },
  { panel: 0, ...at(780, 390), kind: 'speech', speaker: 'old man', voice: 'old man', tone: 'normal', text: 'Something is wrong', translation: 'Tem algo errado' },
  { panel: 0, ...at(300, 900), kind: 'speech', speaker: 'Sherlock Holmes', voice: 'man', tone: 'normal', text: 'It is Moran.', translation: 'É o Moran.' },
];
const scriptFor = translated => ({ language: 'en-US', mood: 'tense', intensity: 2, ambience: 'city', panels: [], lines: LINES.map(({ translation, ...line }) => (translated ? { ...line, translation } : line)) });
const NAMES = { names: [{ line: 1, name: 'Moriarty', who: 'Professor James Moriarty', kind: 'character', wiki: 'Professor Moriarty' }, { line: 1, name: 'Mycroft', who: 'Mycroft Holmes', kind: 'character', wiki: 'Mycroft Holmes' }, { line: 3, name: 'Moran', who: 'Colonel Sebastian Moran', kind: 'character' }],
  speakers: [{ name: 'Dr. Watson', who: 'Dr. John Watson', kind: 'character', wiki: 'Dr. Watson' }, { name: 'Sherlock Holmes', who: 'Sherlock Holmes', kind: 'character', wiki: 'Sherlock Holmes' }] };
// What Wikipedia has (nothing on Moran: his card is looked up on the web in one go).
const ARTICLES = { 'Professor Moriarty': 'Moriarty is a criminal mastermind.\n== Fictional character biography ==\nHe was a professor of mathematics.\n== In other media ==\nHe is in many films.', 'Mycroft Holmes': 'Mycroft is the elder brother.', 'Dr. Watson': 'Watson is a doctor.\n== Life ==\nIn Switzerland, a false letter from Professor Moriarty sent him away.\nHe married.', 'Sherlock Holmes': 'A detective.' };
const CARDS = {
  Moriarty: { name: 'Professor Moriarty', role: 'Vilão de Sherlock Holmes', who: 'Professor de matemática que comanda em segredo o crime de Londres.', origin: 'Era um gênio da universidade e largou a carreira por causa de boatos.', sofar: 'Em The Final Problem (1893), ele e Sherlock lutaram à beira das cataratas de Reichenbach.', relations: [{ with: 'Sherlock Holmes', text: 'Seu maior inimigo.' }, { with: 'Dr. Watson', text: 'Tentou separá-lo de Sherlock na Suíça.' }] },
  Mycroft: { name: 'Mycroft Holmes', role: 'Irmão de Sherlock Holmes', who: 'Irmão mais velho de Sherlock, ainda mais inteligente do que ele.', origin: '', sofar: '', relations: [] },
  'Dr. Watson': { name: 'Dr. John Watson', role: 'Amigo de Sherlock Holmes', who: 'Médico e melhor amigo de Sherlock.', relations: [] },
  Moran: { name: 'Sebastian Moran', role: 'Capanga de Moriarty', who: 'Coronel e o melhor atirador de Londres.', relations: [] },
};
const MORE = { before: { title: 'The Final Problem', series: 'The Final Problem', year: '1893', note: 'Luta com Sherlock nas cataratas.' },
  stories: [{ title: 'The Greek Interpreter', series: 'The Greek Interpreter', year: '1893', when: 'before', note: 'Só é citado.' }, { title: 'The Valley of Fear', series: 'The Valley of Fear', year: '1915', when: 'after', note: 'NÃO PODE APARECER' }],
  first: { title: 'The Final Problem', series: 'The Final Problem', year: '1893', date: 'dezembro de 1893' }, sources: [{ title: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Professor_Moriarty' }] };
const events = (...blocks) => {
  const out = [{ type: 'message_start', message: { content: [] } }];
  blocks.forEach((block, index) => out.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: `toolu_${index}`, name: block.tool, input: {} } }, ...JSON.stringify(block.input).match(/.{1,16}/gs).map(partial_json => ({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json } })), { type: 'content_block_stop', index }));
  out.push({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' });
  return out.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
};

const comicOf = (id, title) => ({ id: `demo:${id}`, name: `${title}.cbz`, size: 0, path: `Tests/${title}.cbz`, source: 'demo', format: 'cbz', metadata: { title }, addedAt: '2026-12-01T10:00:00.000Z' });
const library = { version: 1, progress: {}, retired: {}, favorites: [], readLater: [], bookmarks: [], panels: {}, deletedCollections: [], collections: [], comics: [comicOf('reading', 'The Return 01'), comicOf('before', 'The Final Problem')],
  settings: { language: 'en', readerTranslate: true, readerTranslateTo: 'pt-BR', readerWho: true } };

(async () => {
  const page1 = png(drawPage()), book = cbz([['001.png', page1], ['002.png', page1], ['003.png', page1]]);
  for (const comic of library.comics) comic.size = book.length;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    await context.addInitScript(seed => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); localStorage.setItem('cloudpanels-ai-key', 'sk-ant-test-not-a-real-key'); sessionStorage.setItem('seeded', '1'); }
      // With window.live set, the AI's words come little by little, as they really do.
      const real = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const response = await real(input, init);
        if (!window.live || !String(input?.url || input).includes('api.anthropic.com') || !/event-stream/.test(response.headers.get('content-type') || '')) return response;
        const pieces = (await response.text()).split('\n\n').filter(Boolean);
        return new Response(new ReadableStream({ async start(out) { for (const piece of pieces) { out.enqueue(new TextEncoder().encode(piece + '\n\n')); await new Promise(resolve => setTimeout(resolve, window.live)); } out.close(); } }), { status: response.status, headers: response.headers });
      };
    }, library);
    await context.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    const asked = { page: [], names: [], card: [], past: [], more: [], wiki: [] }; let busy = 0, holdCards = null, holdPast = null;
    await context.route('https://en.wikipedia.org/**', route => {
      const query = new URL(route.request().url()).searchParams, title = query.get('titles') || '', extract = ARTICLES[title];
      asked.wiki.push(title || `search: ${query.get('srsearch')}`);
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ query: query.get('list') ? { search: [] } : { pages: [extract ? { title, extract } : { title, missing: true }] } }) });
    });
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    await context.route('https://api.anthropic.com/**', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const body = JSON.parse(route.request().postData() || '{}'), system = typeof body.system === 'string' ? body.system : (body.system || []).map(block => block.text).join('');
      const json = value => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(value) }] }) });
      const flow = text => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: text });
      const tools = (body.tools || []).map(tool => tool.name), told = JSON.stringify(body.messages);
      const card = CARDS[/Nome que ele quer conhecer: \\"([^"\\]+)\\"/.exec(told)?.[1]] || { name: '?', who: '?' };
      if (tools.includes('show_card') || tools.includes('show_who')) {
        asked.card.push({ system, told, tools });
        if (holdCards) await holdCards;
        if (busy > 0) { busy--; return route.fulfill({ status: 529, headers: cors, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }) }); }
        const { name, role, who, origin } = card;
        return flow(events({ tool: tools[0], input: tools[0] === 'show_card' ? card : { name, role, who, origin } }));
      }
      if (tools.includes('show_past')) { asked.past.push({ system, told, tools }); if (holdCards) await holdCards; if (holdPast) await holdPast; return flow(events({ tool: 'show_past', input: { sofar: card.sofar || '', relations: card.relations || [] } })); }
      if (tools.includes('show_more')) {
        asked.more.push({ system, told, tools });
        return flow(events({ tool: 'show_more', input: MORE }));
      }
      if (/You find the names/.test(system)) { asked.names.push(told); return json(NAMES); }
      asked.page.push(system); return json(scriptFor(/- translation/.test(system)));
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const openComic = async title => {
      await page.locator('main button.folder-open', { hasText: 'Tests' }).first().click().catch(() => {}); await page.waitForTimeout(400);
      await page.locator(`main button[aria-label$="${title}"]`).first().click();
      await page.waitForFunction(name => document.querySelector('#reader')?.open && document.querySelector('#reader-title').textContent === name && document.querySelector('#reader-image')?.naturalWidth > 0, title, { timeout: 15000 });
      await page.waitForTimeout(1000);
    };
    const start = async () => { await page.goto(APP); await page.waitForSelector('[data-view="library"]:visible'); await page.waitForTimeout(600); };
    const hold = async (x, y) => {
      const box = await page.locator('#reader-image').boundingBox();
      await page.mouse.move(box.x + box.width * x / WIDTH, box.y + box.height * y / HEIGHT); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
    };
    const small = () => page.evaluate(() => { const node = document.querySelector('#reader-translation'); return node.hidden ? '' : [...node.querySelectorAll('p,button')].map(item => item.textContent).join(' | '); });
    const waitNames = () => page.waitForSelector('#reader-translation [data-who]', { timeout: 15000 }).catch(() => {});
    const cardText = () => page.evaluate(() => { const node = document.querySelector('#reader-who'); return node.hidden ? '' : node.innerText.replace(/\s*\n+\s*/g, ' | '); });
    const waitCard = text => page.waitForFunction(value => { const node = document.querySelector('#reader-who'); return node && !node.hidden && node.innerText.includes(value); }, text, { timeout: 15000 }).catch(() => {});
    const pageNumber = () => page.locator('#reader-page-input').inputValue().catch(() => '');
    await start(); await openComic('The Return 01');

    // 1. The hold: the translation as always, and under it the balloon's names.
    await hold(780, 220); await waitNames();
    let shown = await small();
    check(shown === 'Se Moriarty está vivo, Mycroft já sabe. | If Moriarty is alive, Mycroft already knows. | Who is this? | Moriarty | Mycroft | Dr. Watson · speaking', 'the translation as always, and under it the names: those in the balloon, then who speaks', shown);
    check(asked.page.length === 1 && asked.names.length === 1 && asked.card.length === 0, 'the page and its names asked once; no card until a name is tapped', JSON.stringify([asked.page.length, asked.names.length, asked.card.length]));
    const fits = selector => page.evaluate(query => { const box = document.querySelector(query).getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth; }, selector);
    const tall = () => page.evaluate(() => [...document.querySelectorAll('.reader-who-chip, #reader-who button')].filter(node => node.offsetParent).every(node => node.getBoundingClientRect().height >= 40));
    check(await fits('#reader-translation') && await tall(), 'it fits a small phone, with names easy to tap');

    // 2. A tap on a name: its card.
    let release; holdCards = new Promise(resolve => { release = resolve; });
    await page.click('#reader-translation [data-who="Moriarty"]'); await page.waitForTimeout(300);
    check(/Looking up Moriarty…/.test(await cardText()) && await small() === '', 'while it looks: "Looking up Moriarty…"', await cardText());
    let releasePast; holdPast = new Promise(resolve => { releasePast = resolve; });
    release(); holdCards = null; await waitCard('Era um gênio');
    shown = await cardText();
    check(/Professor de matemática[^|]* \| Origin \| Era um gênio[^|]* \| The story so far \| Looking at the earlier stories…$/.test(shown), 'who it is comes first, while the earlier stories are still being looked at', shown);
    const top = () => page.evaluate(() => Math.round(document.querySelector('#reader-who .reader-who-text').getBoundingClientRect().top)), readAt = await top();
    releasePast(); holdPast = null; await waitCard('cataratas');
    check(Math.abs(await top() - readAt) < 2, 'what is being read stays in its place while the rest arrives', `${readAt} → ${await top()}`);
    shown = await cardText();
    check(shown === 'Moriarty | Mycroft | Dr. Watson · speaking | Professor Moriarty | × | Vilão de Sherlock Holmes | Professor de matemática que comanda em segredo o crime de Londres. | Origin | Era um gênio da universidade e largou a carreira por causa de boatos. | The story so far | Em The Final Problem (1893), ele e Sherlock lutaram à beira das cataratas de Reichenbach. | Relation | Dr. Watson: Tentou separá-lo de Sherlock na Suíça. | Sherlock Holmes: Seu maior inimigo. | Source: Wikipedia | More | Ask more',
      'the card: who, origin, the story so far, and the relation with who speaks first', shown);
    check(!/In this story/.test(shown), 'nothing about the role in the story being read');
    const told = asked.card[0]?.told || '';
    check(/Revista que ele está lendo: The Return 01/.test(told) && /Página 1 de 3/.test(told) && /► Dr\. Watson: \\"If Moriarty is alive/.test(told) && /Não conte o papel dele na história que o leitor está lendo/.test(asked.card[0]?.system || '') && /Todos os campos em inglês \(English\)/.test(asked.card[0]?.system || '') && /Escreva o começo da ficha dele, em inglês \(English\)\./.test(told), 'the AI knows the comic, the page and the balloon, and must not tell the story being read', told.slice(0, 200));
    check(asked.wiki.join() === 'Professor Moriarty,Dr. Watson,Mycroft Holmes' && /He was a professor of mathematics/.test(told) && !/many films/.test(told) && /O que o artigo da Wikipédia sobre Dr\. John Watson diz dele:[^]*a false letter from Professor Moriarty/.test(asked.past[0]?.told || '') && !/He married/.test(asked.past[0]?.told || ''), 'written from Wikipedia: its article, and what the one speaking’s says of it', JSON.stringify(asked.wiki));
    check(await fits('#reader-who') && await tall(), 'the card fits a small phone');

    // 3. More: the other stories, with the ones in the library to open.
    await page.click('#reader-who-more'); await waitCard('Sources:');
    shown = await cardText();
    check(/Before this one \| The Final Problem \(1893\) \| Luta com Sherlock nas cataratas\. \| Open/.test(shown), 'the story before this one, in the library: Open', shown.slice(-420));
    check(/The Greek Interpreter \(1893\) \| Só é citado\. \| Not found in your library/.test(shown) && /Show later stories \(may spoil\) \| Sources: Wikipedia$/.test(shown.replace(/ \| Ask more$/, '')) && !/Valley of Fear|After this one|NÃO PODE APARECER/.test(shown), 'others before it; that there are later ones is all it says of them', shown.slice(-420));
    check(/First appearance \| The Final Problem \(1893\) \| dezembro de 1893 \| Open/.test(shown) && /Sources: Wikipedia/.test(shown), 'the first appearance and the sources');
    check(asked.more.length === 1 && asked.more[0].tools.join() === 'show_more,web_search' && !/\[\[c2\]\]/.test(asked.more[0].told), 'the library is looked in here, not by the AI', asked.more[0]?.tools);
    await page.click('.reader-who-later'); await page.waitForTimeout(200); shown = await cardText();
    check(/After this one \| The Valley of Fear \(1915\) \| Not found in your library \| Sources: Wikipedia/.test(shown) && /The Greek Interpreter/.test(shown) && !/NÃO PODE APARECER|Show later stories/.test(shown), 'the later ones only when asked for, by their titles alone', shown.slice(-300));
    const scrolls = await page.evaluate(() => { const node = document.querySelector('#reader-who'); node.scrollTop = 9999; const head = document.querySelector('.reader-who-head').getBoundingClientRect(), box = node.getBoundingClientRect(); return node.scrollTop > 0 && Math.abs(head.top - box.top) < 3; });
    check(scrolls && await fits('#reader-who'), 'a long card scrolls, its name and × always in sight');

    // Moved with a finger: only the card scrolls, up to its end and beyond; the page behind stays.
    await page.evaluate(() => { document.querySelector('#reader-who').scrollTop = 0; });
    const touch = await context.newCDPSession(page), card = await page.locator('#reader-who').boundingBox(), x = card.x + card.width / 2;
    const finger = async (from, to) => {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] });
      for (let step = 1; step <= 12; step++) { await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from + (to - from) * step / 12 }] }); await page.waitForTimeout(16); }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(500); return page.evaluate(() => Math.round(document.querySelector('#reader-who').scrollTop));
    };
    const low = card.y + card.height - 60, high = card.y + 90, once = await finger(low, high); let end = once; for (let again = 0; again < 5; again++) end = await finger(low, high);
    let back = end; for (let again = 0; again < 6; again++) back = await finger(high, low);
    check(once > 150 && end >= once && back < 5 && await cardText() !== '' && await pageNumber() === '1', 'a finger scrolls the card, never the page behind it', JSON.stringify([once, end, back, await pageNumber()]));

    // 4. Another name of the balloon; then a touch on the page puts it away without turning it.
    await page.evaluate(() => { window.live = 60; });
    await page.click('.reader-who-tabs button:nth-child(2)'); await waitCard('Irmão mais');
    const writing = await page.evaluate(() => ({ text: document.querySelector('#reader-who .reader-who-text')?.textContent || '', dot: Boolean(document.querySelector('#reader-who .reader-who-writing, #reader-who .reader-who-wait')), more: Boolean(document.querySelector('#reader-who-more, #reader-who-ask')) }));
    check(writing.text.length < CARDS.Mycroft.who.length && writing.dot && !writing.more, 'the card shows while it is being written, its buttons only at the end', JSON.stringify(writing));
    await waitCard('More'); await page.evaluate(() => { window.live = 0; });
    shown = await cardText();
    check(/Mycroft Holmes/.test(shown) && !/Origin|The story so far|Relation/.test(shown) && asked.card.length === 2, 'another name from the same card (parts it has nothing for are left out)', shown);
    const stage = await page.locator('#reader-stage').boundingBox();
    await page.touchscreen.tap(stage.x + stage.width - 12, stage.y + 60); await page.waitForTimeout(700);
    check(await cardText() === '' && await pageNumber() === '1', 'a touch on the page puts the card away and does not turn it', await pageNumber());

    // 5. Kept on the device: again at once, also after the app opens again.
    await hold(780, 220); await waitNames(); await page.click('#reader-translation [data-who="Moriarty"]'); await waitCard('cataratas'); await page.click('#reader-who-more'); await waitCard('Sources:');
    check(asked.card.length === 2 && asked.more.length === 1 && asked.names.length === 1 && asked.page.length === 1, 'the same name again: nothing asked', JSON.stringify([asked.page.length, asked.names.length, asked.card.length, asked.more.length]));
    await page.click('.reader-who-later'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    check(await cardText() === '' && await page.evaluate(() => document.querySelector('#reader').open), 'Escape closes only the card');
    // Dismissed by the browser itself, without asking the page first (as Back may do): still only the card.
    const bare = () => page.evaluate(() => document.querySelector('#reader').classList.contains('reader-immersive')), wasBare = await bare();
    await hold(780, 220); await waitNames(); await page.click('#reader-translation [data-who="Moriarty"]'); await waitCard('cataratas'); await page.evaluate(() => document.querySelector('#reader').close()); await page.waitForTimeout(400);
    check(await cardText() === '' && await page.evaluate(() => document.querySelector('#reader').open) && await pageNumber() === '1' && await bare() === wasBare, 'closed by the browser itself: only the card goes, the page stays as it was', JSON.stringify([wasBare, await bare()]));
    await start(); await openComic('The Return 01');
    await hold(780, 220); await waitNames(); await page.click('#reader-translation [data-who="Moriarty"]'); await waitCard('cataratas'); await page.click('#reader-who-more'); await waitCard('Sources:');
    check(asked.card.length === 2 && asked.more.length === 1 && asked.names.length === 1 && asked.page.length === 1, 'nor after the app opens again', JSON.stringify([asked.page.length, asked.names.length, asked.card.length, asked.more.length]));

    // 6. Open: that comic, right there.
    await page.click('#reader-who [data-who-open="demo:before"]');
    await page.waitForFunction(() => document.querySelector('#reader')?.open && document.querySelector('#reader-title').textContent === 'The Final Problem' && document.querySelector('#reader-image')?.naturalWidth > 0, null, { timeout: 15000 }).catch(() => {});
    check(await page.evaluate(() => document.querySelector('#reader-title').textContent) === 'The Final Problem' && await cardText() === '', 'Open opens that comic');
    await page.waitForTimeout(900);

    // 7. A balloon without names: the translation alone. The AI busy: said, and tried again.
    await hold(780, 390); await page.waitForFunction(() => /Tem algo errado/.test(document.querySelector('#reader-translation')?.textContent || ''), null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(900);
    check(await small() === 'Tem algo errado | Something is wrong', 'a balloon without names: only its translation, as always', await small());
    await hold(300, 905); await waitNames(); busy = 2;
    await page.click('#reader-translation [data-who="Moran"]'); await waitCard('Try again');
    check(/Could not find this out right now\. The AI service is busy right now/.test(await cardText()), 'the AI busy twice: it says so', await cardText());
    await page.click('#reader-who .reader-who-failed button'); await waitCard('melhor atirador');
    check(/Coronel e o melhor atirador/.test(await cardText()) && !/Source: Wikipedia/.test(await cardText()) && asked.card.at(-1).tools.join() === 'show_card,web_search' && asked.wiki.some(item => /^search: Colonel Sebastian Moran/.test(item)), 'Try again brings the card (nothing on Wikipedia: looked up on the web)', JSON.stringify(asked.card.at(-1)?.tools));
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('cloudpanels-diagnostics-v1') || '[]').find(entry => entry.where === 'who'));
    check(Boolean(kept) && /"status":529/.test(kept.extra || '') && !/Moran/.test(JSON.stringify(kept)), 'the failure is kept in Diagnostics, without the name', kept && kept.extra);

    // 8. Ask more: the assistant, already talking about it.
    await page.click('#reader-who-ask'); await page.waitForSelector('main .ai-messages', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400);
    const chat = await page.evaluate(() => ({ open: document.querySelector('#reader').open, said: [...document.querySelectorAll('main .ai-messages .message')].slice(-2).map(node => node.innerText.replace(/\s*\n+\s*/g, ' | ')), typing: document.activeElement?.tagName }));
    check(!chat.open && /Who is Sebastian Moran\? I am reading The Final Problem \(page 1\)\./.test(chat.said[0]) && /Sebastian Moran — Capanga de Moriarty \| Coronel e o melhor atirador/.test(chat.said[1]), 'Ask more: the assistant opens with its card in the conversation', JSON.stringify(chat));
    check(chat.typing === 'TEXTAREA', 'ready to type the question', chat.typing);

    // 9. The switches, in Panel options: the translator off, the hold shows only the names; both off, nothing.
    await page.click('[data-view="library"]:visible'); await page.waitForTimeout(400); await openComic('The Return 01');
    const options = async () => { await page.evaluate(() => document.querySelector('#reader-edit-panels').click()); await page.waitForSelector('#reader-who-toggle', { timeout: 5000 }); };
    const leave = async () => { await page.evaluate(() => { const popup = document.querySelector('.reader-popup'); [...popup.querySelectorAll('button')].find(button => /^(Done|Cancel|Close)$/.test(button.textContent))?.click(); }); await page.waitForTimeout(400); };
    await options();
    check(await page.locator('#reader-who-toggle').innerText() === 'Who is this? On' && await page.locator('#reader-translate-toggle').innerText() === 'Translate balloons: On', 'each has its own switch in Panel options');
    const languages = await page.evaluate(() => { const select = document.querySelector('#reader-who-language'); return { card: select?.value, title: select?.closest('label')?.firstChild?.textContent, choices: [...select?.options || []].map(item => item.textContent).join(), balloons: document.querySelector('#reader-translate-to')?.value }; });
    check(languages.card === 'en' && languages.title === 'Card language' && languages.choices === 'Português (Brasil),Español,English' && languages.balloons === 'pt-BR', 'the card has a language of its own: the app’s, whatever the balloons are translated into', JSON.stringify(languages));
    const asksSoFar = asked.card.length, again = async () => { await leave(); await hold(780, 220); await waitNames(); const said = await small(); await page.click('#reader-translation [data-who="Moriarty"]'); await waitCard('cataratas'); await page.keyboard.press('Escape'); await page.waitForTimeout(200); return said; };
    await page.selectOption('#reader-who-language', 'pt-BR'); const translated = await again();
    check(asked.card.length === asksSoFar + 1 && /Todos os campos em português do Brasil/.test(asked.card.at(-1).system) && /^Se Moriarty está vivo, Mycroft já sabe\. \| If Moriarty is alive/.test(translated), 'another language for the card: written again in it, and the translation stays as it was', JSON.stringify([asksSoFar, asked.card.length, translated]));
    await options(); await page.selectOption('#reader-who-language', 'en'); await again();
    check(asked.card.length === asksSoFar + 1, 'back to the first language: kept, nothing asked', asked.card.length);
    await options(); await page.click('#reader-translate-toggle'); await page.waitForTimeout(300); await leave();
    await page.evaluate(() => new Promise(resolve => { const request = indexedDB.deleteDatabase('cloudpanels-read-aloud-v1'); request.onsuccess = request.onerror = request.onblocked = () => resolve(); }));
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(1500);
    await hold(780, 220); await waitNames(); shown = await small();
    check(shown === 'Who is this? | Moriarty | Mycroft | Dr. Watson · speaking', 'the translator off: only the names', shown);
    check(asked.page.length >= 2 && !/- translation/.test(asked.page.at(-1)), 'and the page is read without translating it', asked.page.length);
    await hold(780, 390); await page.waitForFunction(() => /No names/.test(document.querySelector('#reader-translation')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
    check(await small() === 'No names in this balloon.', 'a balloon without names says so', await small());
    const before = asked.page.length + asked.names.length;
    await options(); await page.click('#reader-who-toggle'); await page.waitForTimeout(300); await leave();
    await hold(780, 220); await page.waitForTimeout(900);
    check(await small() === '' && asked.page.length + asked.names.length === before, 'both off: holding a finger does nothing, as before', await small());
    check(errors.length === 0, 'no page errors', errors.join(' | '));
    await context.close();

    // 10. Off at first.
    const fresh = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true });
    await fresh.addInitScript(seed => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('cloudpanels.library.v1', JSON.stringify(seed)); sessionStorage.setItem('seeded', '1'); } }, { ...library, settings: { language: 'en' } });
    await fresh.route('**/samples/reader-demo.cbz', route => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: book }));
    const tablet = await fresh.newPage(); await tablet.goto(APP); await tablet.waitForSelector('[data-view="library"]:visible'); await tablet.waitForTimeout(500);
    await tablet.locator('main button.folder-open', { hasText: 'Tests' }).first().click().catch(() => {}); await tablet.waitForTimeout(400);
    await tablet.locator('main button[aria-label$="The Return 01"]').first().click(); await tablet.waitForFunction(() => document.querySelector('#reader-image')?.naturalWidth > 0, null, { timeout: 15000 }); await tablet.waitForTimeout(800);
    await tablet.evaluate(() => document.querySelector('#reader-edit-panels').click()); await tablet.waitForSelector('#reader-who-toggle');
    check(await tablet.locator('#reader-who-toggle').innerText() === 'Who is this? Off' && await tablet.locator('#reader-who-language').count() === 0, 'off at first, with no language to choose');
    await fresh.close();
  } catch (error) { results.push('SCRIPT ERROR ' + String(error.stack || error).split('\n').slice(0, 4).join(' ')); }
  await browser.close();
  console.log(results.join('\n'));
  process.exit(results.some(line => !line.startsWith('PASS')) ? 1 : 0);
})();

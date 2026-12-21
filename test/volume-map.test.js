import test from 'node:test';
import assert from 'node:assert/strict';
import { jsonIn, parseStarts, parseCloseUps, partsFromStarts, volumeMapText, sheetPages, mapVolume, VolumeMaps, VOLUME_MAP_VERSION, SHEETS_PER_REQUEST } from '../src/volume-map.js';
import { volumeTools, askWithImages, blobToBase64, systemPrompt, tipsPrompt, tipsTools, buildLibraryIndex, collectionTools } from '../src/assistant.js';
import { cleanNote, proposeCollection } from '../src/collection-order.js';

test('the AI\'s answers are read leniently, only pages of the sheets it saw', () => {
  assert.deepEqual(jsonIn('Aqui está: {"starts":[{"page":3}]} pronto.'), { starts: [{ page: 3 }] });
  assert.equal(jsonIn('nada'), null);
  const starts = parseStarts('```json\n{"starts":[{"page":45,"kind":"issue","label":"Uncanny X-Men #141"},{"page":21,"kind":"front","label":null},{"page":45,"kind":"extra"},{"page":99},{"page":"x"},{"page":30,"kind":"weird","label":"?"}]}\n```', { from: 21, to: 60 });
  assert.deepEqual(starts, [{ page: 21, kind: 'front' }, { page: 30, kind: 'issue' }, { page: 45, kind: 'issue', label: 'Uncanny X-Men #141' }]);
  const seen = parseCloseUps('{"pages":[{"page":30,"kind":"issue","label":"Uncanny X-Men #140"},{"page":45,"kind":"none"},{"page":0}]}');
  assert.deepEqual([...seen], [[30, { kind: 'issue', label: 'Uncanny X-Men #140' }], [45, { kind: 'none' }]]);
});

test('parts run from each start to the page before the next; the volume\'s opening is the first part', () => {
  assert.deepEqual(partsFromStarts([{ page: 30, kind: 'issue', label: 'B #2' }, { page: 5, kind: 'issue', label: 'A #1' }, { page: 55, kind: 'extra', label: 'Galeria de capas' }, { page: 5, kind: 'extra' }, { page: 99 }], 60), [
    { start: 1, end: 4, kind: 'front' }, { start: 5, end: 29, kind: 'issue', label: 'A #1' }, { start: 30, end: 54, kind: 'issue', label: 'B #2' }, { start: 55, end: 60, kind: 'extra', label: 'Galeria de capas' }]);
  assert.deepEqual(sheetPages(45).map(pages => [pages[0], pages.at(-1), pages.length]), [[1, 20, 20], [21, 40, 20], [41, 45, 5]]);
  const text = volumeMapText({ pages: 60, method: 'pages', parts: partsFromStarts([{ page: 5, kind: 'issue', label: 'A #1' }, { page: 55, kind: 'extra' }], 60) }, 'Omnibus');
  assert.equal(text, 'Omnibus — 60 páginas, lido página por página. Partes, na ordem:\n- págs. 1–4: abertura do volume\n- págs. 5–54: A #1 (edição)\n- págs. 55–60: material extra');
});

test('a volume that marks its chapters is mapped from the file alone: nothing is looked at, nothing is paid', async () => {
  const names = [...Array.from({ length: 4 }, (_, i) => `Omnibus/Front/${i}.jpg`), ...Array.from({ length: 20 }, (_, i) => `Omnibus/Uncanny X-Men 141/${i}.jpg`), ...Array.from({ length: 22 }, (_, i) => `Omnibus/Uncanny X-Men 142/${i}.jpg`)];
  const calls = [];
  const map = await mapVolume({ title: 'Omnibus', pageCount: names.length, pageNames: names, sheet: async () => calls.push('sheet'), closeUp: async () => calls.push('close'), ask: async () => calls.push('ask') });
  assert.deepEqual(calls, []);
  assert.equal(map.method, 'file'); assert.equal(map.version, VOLUME_MAP_VERSION); assert.equal(map.pages, 46);
  assert.deepEqual(map.parts.map(p => [p.start, p.end, p.label]), [[1, 4, 'Front'], [5, 24, 'Uncanny X-Men 141'], [25, 46, 'Uncanny X-Men 142']]);
});

test('otherwise its pages go to the AI on numbered sheets, then a closer look reads each issue', async () => {
  const sheets = [], asks = [], closeUps = [], progress = [];
  const map = await mapVolume({ title: 'X-Men Omnibus', pageCount: 45, pageNames: Array.from({ length: 45 }, (_, i) => `p${String(i + 1).padStart(3, '0')}.jpg`), details: 'série X-Men',
    sheet: async pages => { sheets.push(pages); return new Blob([`sheet ${pages[0]}`], { type: 'image/jpeg' }); },
    closeUp: async page => { closeUps.push(page); return new Blob([`page ${page}`], { type: 'image/jpeg' }); },
    ask: async ({ text, images }) => {
      asks.push({ text, images });
      if (asks.length === 1) return '{"starts":[{"page":1,"kind":"front","label":"X-Men Omnibus"},{"page":4,"kind":"issue","label":null},{"page":19,"kind":"issue","label":"Uncanny X-Men #142"},{"page":33,"kind":"issue"},{"page":41,"kind":"extra","label":"Galeria de capas"}]}';
      return '{"pages":[{"page":4,"kind":"issue","label":"Uncanny X-Men #141"},{"page":19,"kind":"issue","label":"Uncanny X-Men #142"},{"page":33,"kind":"none"}]}';
    },
    progress: step => progress.push(step) });
  assert.deepEqual(sheets.map(pages => [pages[0], pages.at(-1)]), [[1, 20], [21, 40], [41, 45]], 'every page, twenty to a sheet');
  assert.equal(asks.length, 2);
  assert.equal(asks[0].images.length, 3); assert.match(asks[0].text, /miniaturas das páginas 1 a 45/); assert.match(asks[0].text, /Ficha do arquivo: série X-Men/);
  assert.match(asks[0].text, /"issue"/); assert.match(asks[0].text, /"extra"/); assert.match(asks[0].text, /"front"/);
  assert.deepEqual(closeUps, [1, 2, 3, 4, 19, 33], 'the opening (for a table of contents) and each issue\'s first page');
  assert.deepEqual(asks[1].images.filter(item => !(item instanceof Blob)).map(item => item.text), ['Página 1', 'Página 2', 'Página 3', 'Página 4', 'Página 19', 'Página 33']);
  assert.match(asks[1].text, /As páginas 4, 19, 33 foram apontadas/); assert.match(asks[1].text, /As páginas 1, 2, 3 são a abertura/);
  assert.equal(map.method, 'pages');
  assert.deepEqual(map.parts.map(p => [p.start, p.end, p.kind, p.label || '']), [[1, 3, 'front', 'X-Men Omnibus'], [4, 18, 'issue', 'Uncanny X-Men #141'], [19, 40, 'issue', 'Uncanny X-Men #142'], [41, 45, 'extra', 'Galeria de capas']],
    'page 33 was not a start after all');
  assert.deepEqual(progress.filter(p => p.step === 'pages').map(p => p.done), [20, 40, 45]);
  assert.equal(progress.at(-1).step, 'looking');
});

test('a big volume goes to the AI a few sheets at a time; limits and stopping', async () => {
  const asked = [];
  await mapVolume({ title: 'Big', pageCount: 650, sheet: async () => new Blob(['x'], { type: 'image/jpeg' }), closeUp: async () => new Blob(['y'], { type: 'image/jpeg' }),
    ask: async ({ text, images }) => { asked.push([text.match(/páginas (\d+) a (\d+)/)?.slice(1).map(Number), images.length]); return '{"starts":[]}'; } });
  assert.deepEqual(asked, [[[1, 300], SHEETS_PER_REQUEST], [[301, 600], SHEETS_PER_REQUEST], [[601, 650], 3]]);
  await assert.rejects(mapVolume({ pageCount: 1 }), /uma página só/);
  await assert.rejects(mapVolume({ pageCount: 2500 }), /limite de 2000/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(mapVolume({ pageCount: 40, signal: controller.signal, sheet: async () => null }), { name: 'AbortError' });
});

test('maps are kept on the device by file, the newest ones', () => {
  const data = new Map(), storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const maps = new VolumeMaps({ storage, max: 2 });
  const map = at => ({ version: VOLUME_MAP_VERSION, pages: 10, method: 'pages', parts: [{ start: 1, end: 10, kind: 'issue' }], at });
  maps.set('a', map('2026-12-01T00:00:00.000Z')); maps.set('b', map('2026-12-02T00:00:00.000Z')); maps.set('c', map('2026-12-03T00:00:00.000Z'));
  assert.equal(maps.get('a'), null, 'the oldest goes'); assert.equal(maps.get('c').pages, 10);
  maps.set('d', { parts: [] }); assert.equal(maps.get('d'), null, 'an empty map is not kept');
  data.set('cloudpanels.volume-maps.v1', JSON.stringify({ old: { ...map('x'), version: 0 } })); assert.equal(new VolumeMaps({ storage }).get('old'), null, 'an older kind of map is read again');
});

test('read_volume gives the AI the map; what went wrong is said plainly', async () => {
  const state = { comics: [{ id: 'mega:omni', name: 'X-Men Omnibus Vol 2.cbr', size: 900 * 1024 * 1024, path: 'Marvel/X-Men', source: 'mega', format: 'cbr', metadata: { title: 'X-Men Omnibus Vol 2' } }], progress: {} };
  const index = buildLibraryIndex(state, { folderOf: c => c.path });
  const calls = [];
  const tools = volumeTools(index, { readVolume: async id => { calls.push(id); return { pages: 60, method: 'pages', parts: partsFromStarts([{ page: 5, kind: 'issue', label: 'Uncanny X-Men #141' }, { page: 30, kind: 'issue', label: 'Uncanny X-Men #142' }], 60) }; } });
  const answer = await tools.read_volume.run({ ref: '[[c1]]' });
  assert.deepEqual(calls, ['mega:omni']);
  assert.match(answer, /^\[\[c1\]\] X-Men Omnibus Vol 2 — 60 páginas, lido página por página/);
  assert.match(answer, /- págs\. 5–29: Uncanny X-Men #141 \(edição\)\n- págs\. 30–60: Uncanny X-Men #142 \(edição\)$/);
  assert.match(await tools.read_volume.run({ ref: 'c9' }), /não é um código/);
  const failing = volumeTools(index, { readVolume: async () => { throw new Error('Reconecte o MEGA.'); } });
  assert.match(await failing.read_volume.run({ ref: 'c1' }), /não deu para ler o volume agora \(Reconecte o MEGA\.\)\. Sem mapa, não informe page\./);
  const stopped = volumeTools(index, { readVolume: async () => { throw new DOMException('Stopped.', 'AbortError'); } });
  await assert.rejects(stopped.read_volume.run({ ref: 'c1' }), { name: 'AbortError' });
  assert.equal(tools.read_volume.definition.input_schema.required[0], 'ref');
});

test('pictures go to the AI as JPEG, each after its label, the question last; a busy service is tried again', async () => {
  assert.equal(await blobToBase64(new Blob([new Uint8Array([255, 216, 255])])), '/9j/');
  const requests = [];
  let first = true;
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    if (first) { first = false; return new Response('{"type":"error","error":{"type":"overloaded_error","message":"busy"}}', { status: 529, headers: { 'retry-after': '0' } }); }
    return new Response(JSON.stringify({ content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: '{"starts":[]}' }] }), { status: 200 });
  };
  const answer = await askWithImages({ key: 'sk-ant-test', system: 'S', text: 'Pergunta', images: [{ text: 'Página 4' }, new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })], fetchImpl });
  assert.equal(answer, '{"starts":[]}'); assert.equal(requests.length, 2);
  const body = JSON.parse(requests[1].options.body);
  assert.equal(requests[1].url, 'https://api.anthropic.com/v1/messages'); assert.equal(requests[1].options.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(body.system, 'S'); assert.equal(body.model, 'claude-sonnet-5-5'); assert.equal(body.stream, undefined);
  assert.deepEqual(body.messages[0].content, [{ type: 'text', text: 'Página 4' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AQID' } }, { type: 'text', text: 'Pergunta' }]);
  const refused = async () => new Response('{"type":"error","error":{"type":"invalid_request_error","message":"bad image"}}', { status: 400 });
  await assert.rejects(askWithImages({ key: 'k', text: 'x', fetchImpl: refused }), error => error.status === 400 && error.type === 'invalid_request_error' && /bad image/.test(error.message));
});

test('a tip keeps its last page; the AI is told to read the volume for exact pages', () => {
  assert.deepEqual(cleanNote({ text: 'Leia as págs. 186 a 233.', chapter: 'Uncanny X-Men #141', page: 186, endPage: 233 }), { text: 'Leia as págs. 186 a 233.', chapter: 'Uncanny X-Men #141', page: 186, endPage: 233 });
  assert.equal(cleanNote({ text: 'x', page: 186, endPage: 100 }).endPage, undefined, 'never before its first page');
  assert.equal(cleanNote({ text: 'x', endPage: 100 }).endPage, undefined, 'only with its first page');
  assert.equal(cleanNote({ text: 'x', page: 5, endPage: 7.5 }).endPage, undefined);
  const comics = new Map([['a', { id: 'a', name: 'a.cbr', metadata: { title: 'a' } }]]);
  const { proposal } = proposeCollection({ name: 'DoFP', order: [{ ref: 'c1', note: 'Leia as págs. 186 a 233.', chapter: 'Uncanny X-Men #141', page: 186, endPage: 233 }] }, { byRef: new Map([['c1', 'a']]), comicsById: comics });
  assert.deepEqual(proposal.notes.a, { text: 'Leia as págs. 186 a 233.', chapter: 'Uncanny X-Men #141', page: 186, endPage: 233 });
  const index = buildLibraryIndex({ comics: [...comics.values()].map(c => ({ ...c, path: 'X' })), progress: {} }, { folderOf: () => 'X' });
  let saved = null;
  tipsTools(index, { comicIds: ['a'] }, { onTips: notes => { saved = notes; } }).set_reading_tips.run({ tips: [{ ref: 'c1', note: 'Leia.', chapter: 'Uncanny X-Men #141', page: 186, endPage: 233 }] });
  assert.deepEqual(saved.a, { text: 'Leia.', chapter: 'Uncanny X-Men #141', page: 186, endPage: 233 });
  // Collections and their tips: no volume is read for them (it takes minutes); pages come only from a map already there.
  const chat = systemPrompt('(resumo)', 'en'), tips = tipsPrompt('en');
  assert.match(chat, /Não leia os volumes para montar a coleção/); assert.match(chat, /botão de dicas detalhadas de cada revista da coleção/);
  assert.match(chat, /em que página de um volume grande dele começa uma edição ou história, use read_volume nesse volume/); assert.match(chat, /Fora isso, não use read_volume/);
  assert.match(tips, /quando o pedido trouxer o mapa do volume/); assert.match(tips, /nunca estime páginas/); assert.doesNotMatch(tips, /read_volume/);
  for (const prompt of [chat, tips]) assert.match(prompt, /em endPage a última página da parte/);
  assert.match(volumeTools(index, {}).read_volume.definition.description, /Use só quando ele pedir as páginas exatas de um volume dele \(nunca para montar coleções\)/);
  const schema = collectionTools(index).propose_collection.definition.input_schema.properties.order.items.properties;
  assert.equal(schema.endPage.type, 'integer');
});

test('a page that does not arrive in time is given up, without stopping the reading; stopping stops it at once', async () => {
  const { withTimeLimit } = await import('../src/volume-map.js');
  assert.equal(await withTimeLimit(async () => 'page', null, 1000), 'page');
  let seen = null;
  await assert.rejects(withTimeLimit(signal => { seen = signal; return new Promise(() => {}); }, null, 30), { name: 'TimeoutError' });
  assert.equal(seen.aborted, true, 'the stalled read is told to stop');
  const outer = new AbortController();
  const stopped = withTimeLimit(() => new Promise(() => {}), outer.signal, 60000);
  outer.abort();
  await assert.rejects(stopped, { name: 'AbortError' });
  const already = new AbortController(); already.abort();
  await assert.rejects(withTimeLimit(async () => 'x', already.signal, 1000), { name: 'AbortError' });
});

test('pages are read three at a time and kept in order; a page that fails is left blank and the reading goes on', async () => {
  const { readPagesInLanes } = await import('../src/volume-map.js');
  let inFlight = 0, most = 0; const done = [];
  const delays = { 1: 30, 2: 5, 3: 20, 4: 1, 5: 10, 6: 2, 7: 15 };
  const cells = await readPagesInLanes([1, 2, 3, 4, 5, 6, 7], async page => {
    inFlight++; most = Math.max(most, inFlight);
    await new Promise(resolve => setTimeout(resolve, delays[page]));
    inFlight--;
    if (page === 4) throw new Error('did not arrive');
    return `picture ${page}`;
  }, { lanes: 3, onPage: page => done.push(page) });
  assert.equal(most, 3, 'three pages at a time');
  assert.deepEqual(cells.map(cell => cell.page), [1, 2, 3, 4, 5, 6, 7], 'in page order, whatever arrives first');
  assert.equal(cells[3].image, null, 'the page that failed is left blank');
  assert.equal(cells[6].image, 'picture 7');
  assert.equal(done.length, 7, 'every page counts in the progress');
});

test('many pages in a row that do not arrive stop the reading; stopping stops it', async () => {
  const { readPagesInLanes } = await import('../src/volume-map.js');
  const failures = { inARow: 0 }, done = [];
  await assert.rejects(readPagesInLanes([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], async () => { throw new Error('offline'); }, { lanes: 3, failures, maxInARow: 8, brokenMessage: 'connection gone', onPage: page => done.push(page) }), /connection gone/);
  assert.ok(done.length < 8, 'it stops instead of mapping blank pages');
  // The count goes across sheets, and a page that arrives starts it again.
  const across = { inARow: 6 };
  const cells = await readPagesInLanes([1, 2, 3], async page => { if (page === 1) throw new Error('x'); return page; }, { lanes: 1, failures: across, maxInARow: 8 });
  assert.equal(cells.length, 3); assert.equal(across.inARow, 0);
  const stop = new AbortController();
  const stopped = readPagesInLanes([1, 2, 3, 4], async () => { stop.abort(); throw new DOMException('stopped', 'AbortError'); }, { signal: stop.signal });
  await assert.rejects(stopped, { name: 'AbortError' });
});

test('collection tips: a volume already read gives its map for free; the detailed tip of one volume gets its map and its place in the order', async () => {
  const { tipsRequest, detailTipPrompt, detailTipRequest } = await import('../src/assistant.js');
  const MB = 1024 * 1024;
  const comics = [
    { id: 'o1', name: 'X-Men Omnibus Vol 2.cbr', size: 900 * MB, path: 'Marvel/X-Men', source: 'mega', format: 'cbr', metadata: { title: 'X-Men Omnibus Vol 2' } },
    { id: 'i1', name: 'Uncanny X-Men 146.cbr', size: 40 * MB, path: 'Marvel/X-Men', source: 'mega', format: 'cbr', metadata: { title: 'Uncanny X-Men 146' } },
  ];
  const index = buildLibraryIndex({ comics, progress: {} }, { folderOf: c => c.path.split('/').join(' / ') });
  const collection = { id: 'col', name: 'Days of Future Past', ordered: true, comicIds: ['o1', 'i1'], missing: [], notes: { o1: { text: 'Só Uncanny X-Men #141 e #142.' } } };
  const map = { version: 1, pages: 46, method: 'pages', parts: [{ start: 1, end: 4, kind: 'front', label: 'X-Men Omnibus' }, { start: 5, end: 25, kind: 'issue', label: 'Uncanny X-Men #141' }, { start: 26, end: 43, kind: 'issue', label: 'Uncanny X-Men #142' }, { start: 44, end: 46, kind: 'extra', label: null }] };
  const comicsById = new Map(comics.map(c => [c.id, c]));
  const plain = tipsRequest(collection, index, { comicsById });
  assert.doesNotMatch(plain, /Mapa do volume/, 'nothing read, nothing sent');
  const withMap = tipsRequest(collection, index, { comicsById, maps: new Map([['o1', map]]) });
  assert.match(withMap, /1\. \[\[c1\]\] X-Men Omnibus Vol 2 .*dica atual: Só Uncanny X-Men #141 e #142\.\n   Mapa do volume \(já lido do arquivo\): 46 páginas, lido página por página\. Partes, na ordem:\n   - págs\. 1–4: X-Men Omnibus \(abertura do volume\)\n   - págs\. 5–25: Uncanny X-Men #141 \(edição\)/);
  assert.match(withMap, /\n2\. \[\[c2\]\] Uncanny X-Men 146/, 'the next item stays on its own line');
  const asked = detailTipRequest(collection, index, comics[0], volumeMapText(map, 'X-Men Omnibus Vol 2'), { comicsById, progress: { o1: { pageCount: 46 } } });
  assert.match(asked, /^Coleção: Days of Future Past\nItens, na ordem:\n► 1\. \[\[c1\]\] X-Men Omnibus Vol 2 — 46 páginas — dica atual: Só Uncanny X-Men #141 e #142\.\n2\. \[\[c2\]\] Uncanny X-Men 146\n/);
  assert.match(asked, /Volume: \[\[c1\]\] X-Men Omnibus Vol 2 \(arquivo: X-Men Omnibus Vol 2\.cbr\)\nMapa do volume: X-Men Omnibus Vol 2 — 46 páginas, lido página por página\. Partes, na ordem:\n- págs\. 1–4/);
  assert.match(asked, /págs\. 26–43: Uncanny X-Men #142 \(edição\)/); assert.match(asked, /Escreva a dica detalhada deste volume, com as páginas exatas\.$/);
  const prompt = detailTipPrompt('pt-BR');
  assert.match(prompt, /UM volume/); assert.match(prompt, /As páginas do mapa são as certas/); assert.match(prompt, /set_reading_tips uma vez só, com uma dica só/);
  assert.match(prompt, /em endPage, a última página da parte/); assert.match(prompt, /trechos separados/); assert.match(prompt, /português do Brasil/); assert.doesNotMatch(prompt, /read_volume/);
  // Only that volume's tip can be written.
  let saved = null;
  const tools = tipsTools(index, { comicIds: ['o1'] }, { onTips: notes => { saved = notes; } });
  tools.set_reading_tips.run({ tips: [{ ref: 'c1', note: 'Leia as págs. 5 a 43: Uncanny X-Men #141 e #142.', chapter: 'Uncanny X-Men #141', page: 5, endPage: 43 }, { ref: 'c2', note: 'other' }] });
  assert.deepEqual(saved, { o1: { text: 'Leia as págs. 5 a 43: Uncanny X-Men #141 e #142.', chapter: 'Uncanny X-Men #141', page: 5, endPage: 43 } });
});

test('a detailed tip can keep separate parts of a volume (each with its pages)', async () => {
  const { detailTipPrompt } = await import('../src/assistant.js');
  const comics = [{ id: 'o1', name: 'X-Men Omnibus Vol 2.cbr', size: 900 * 1024 * 1024, path: 'Marvel', source: 'mega', format: 'cbr', metadata: { title: 'X-Men Omnibus Vol 2' } }];
  const index = buildLibraryIndex({ comics, progress: {} }, { folderOf: () => 'Marvel' });
  let saved = null;
  const tools = tipsTools(index, { comicIds: ['o1'] }, { onTips: notes => { saved = notes; } });
  assert.ok(tools.set_reading_tips.definition.input_schema.properties.tips.items.properties.parts, 'the tool takes the parts');
  tools.set_reading_tips.run({ tips: [{ ref: 'c1', note: 'Leia as págs. 26 a 43 (#142) e 120 a 140 (#145).', chapter: 'Uncanny X-Men #142', page: 26, endPage: 43,
    parts: [{ page: 26, endPage: 43, chapter: 'Uncanny X-Men #142' }, { page: 120, endPage: 140, chapter: 'Uncanny X-Men #145' }] }] });
  assert.deepEqual(saved.o1.parts, [{ page: 26, endPage: 43, chapter: 'Uncanny X-Men #142' }, { page: 120, endPage: 140, chapter: 'Uncanny X-Men #145' }]);
  assert.match(detailTipPrompt('en'), /informe todos em parts \(page, endPage e chapter de cada trecho\)/);
  assert.match(tipsPrompt('en'), /com trechos separados, informe todos em parts/); assert.match(systemPrompt('(resumo)', 'en'), /com trechos separados, informe todos em parts/);
});

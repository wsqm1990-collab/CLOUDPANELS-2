import test from 'node:test';
import assert from 'node:assert/strict';
import { issueNumber, issueRanges, libraryContext } from '../src/assistant.js';

test('issue numbers come from metadata or file names', () => {
  assert.equal(issueNumber({ name: 'Saga 012 (2013).cbr', metadata: {} }), 12);
  assert.equal(issueNumber({ name: 'Batman #7.cbz', metadata: {} }), 7);
  assert.equal(issueNumber({ name: 'x.cbz', metadata: { issue: '42' } }), 42);
  assert.equal(issueNumber({ name: 'One-Shot (2020).cbz', metadata: {} }), null);
});

test('owned issue ranges and gaps are summarised', () => {
  assert.deepEqual(issueRanges([1, 2, 3, 4, 9, 10, 12]), { ranges: '1-4, 9-10, 12', missing: [5, 6, 7, 8, 11] });
});

test('library context lists series, progress and short references', () => {
  const comics = [1, 2, 4].map(n => ({ id: 'mega:' + n, name: `Saga 00${n}.cbr`, metadata: { title: `Saga 00${n}`, series: 'Saga', publisher: 'Image' } }));
  const { text, byRef } = libraryContext({ comics, progress: { 'mega:1': { status: 'finished', page: 20, pageCount: 22, updatedAt: '2026-10-01' }, 'mega:2': { status: 'reading', page: 4, pageCount: 22, updatedAt: '2026-10-02' } }, favorites: ['mega:1'] });
  assert.match(text, /Saga \(Image\): 3 ed\. nº 1-2, 4; lidas 1\/3; lendo \[\[c2\]\]; faltando: 3/);
  assert.match(text, /Favoritos: \[\[c1\]\]/);
  assert.equal(byRef.get('c3'), 'mega:4');
});

import { buildLibraryIndex, libraryBrief, libraryTools, cleanHistory, askAssistant, friendlyError } from '../src/assistant.js';

const bigLibrary = () => {
  const comics = [], progress = {};
  for (let f = 0; f < 60; f++) for (let n = 1; n <= 40; n++) {
    const id = `mega:f${f}n${n}`;
    comics.push({ id, name: `Series ${f} ${String(n).padStart(3, '0')}.cbr`, metadata: { title: `Series ${f} ${n}`, series: `Series ${f}`, publisher: f % 2 ? 'DC' : 'Marvel' }, path: `HQs/Pub ${f % 3}/Series ${f}/Series ${f} ${n}.cbr` });
    if (n <= 3) progress[id] = { status: n === 3 ? 'reading' : 'finished', page: 5, pageCount: 22, updatedAt: `2026-10-${String(1 + (f % 28)).padStart(2, '0')}` };
  }
  return { comics, progress, favorites: ['mega:f7n1'] };
};
const folderOf = c => c.path.split('/').slice(0, -1).join(' / ');

test('the library overview names every folder of a large collection without cutting it', () => {
  const index = buildLibraryIndex(bigLibrary(), { folderOf });
  const brief = libraryBrief(index);
  assert.match(brief, /Biblioteca: 2400 quadrinhos/);
  for (let f = 0; f < 60; f++) assert.ok(brief.includes(`HQs / Pub ${f % 3} / Series ${f} — 40`), `folder ${f} listed`);
  assert.ok(brief.length < 30000, `brief has ${brief.length} chars`);
});

test('library tools find comics in any folder, list folders and report gaps', () => {
  const state = bigLibrary(); state.comics = state.comics.filter(c => c.id !== 'mega:f59n20');
  const index = buildLibraryIndex(state, { folderOf }), tools = libraryTools(index);
  const found = tools.search_library.run({ query: 'series 59' });
  assert.match(found, /\[\[c\d+\]\] Series 59 1 \(#1\) — pasta: HQs \/ Pub 2 \/ Series 59/);
  assert.match(found, /39 no total/);
  const folder = tools.list_folder.run({ path: 'HQs / Pub 1' });
  assert.match(folder, /Subpastas:/); assert.match(folder, /HQs \/ Pub 1 \/ Series 58 — 40/);
  const inside = tools.list_folder.run({ path: 'Series 58' });
  assert.match(inside, /Revistas nesta pasta:/);
  assert.match(tools.series_status.run({ series: 'Series 59' }), /faltando: 20/);
  assert.match(tools.reading_history.run({ status: 'reading' }), /lendo \(pág\. 6\/22\)/);
  assert.match(tools.search_library.run({ query: 'nothing like this' }), /Nada encontrado/);
});

test('history sent to the AI always starts with the question side and has no empty turns', () => {
  const chat = [];
  for (let i = 0; i < 9; i++) chat.push({ role: 'user', text: `q${i}` }, { role: 'assistant', text: i === 4 ? '' : `a${i}` });
  chat.push({ role: 'user', text: 'latest' });
  const clean = cleanHistory(chat, 16);
  assert.equal(clean[0].role, 'user'); assert.equal(clean.at(-1).text, 'latest');
  for (let i = 1; i < clean.length; i++) assert.notEqual(clean[i].role, clean[i - 1].role);
  assert.ok(clean.every(m => m.text));
});

function sse(events) {
  const text = events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(text)); controller.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const textTurn = (text, stop = 'end_turn') => [{ type: 'message_start', message: {} },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: stop } }, { type: 'message_stop' }];

test('the assistant answers library questions through tools and resumes paused turns', async () => {
  const requests = [];
  const replies = [
    sse([{ type: 'message_start', message: {} },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Vou olhar.' } }, { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'search_library', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"query":' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"series 7"}' } }, { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } }]),
    sse(textTurn('Parte 1', 'pause_turn')),
    sse(textTurn('Você tem [[c1]].')),
  ];
  const fetchImpl = async (url, options) => { requests.push(JSON.parse(options.body)); return replies.shift(); };
  const index = buildLibraryIndex(bigLibrary(), { folderOf });
  const seen = [];
  const answer = await askAssistant({ key: 'sk-ant-test', system: 'x', web: false, tools: libraryTools(index), fetchImpl,
    messages: [{ role: 'assistant', text: 'olá' }, { role: 'user', text: 'o que tenho de series 7?' }], onText: value => seen.push(value) });
  assert.equal(requests.length, 3);
  assert.equal(requests[0].messages[0].role, 'user');
  assert.ok(requests[0].tools.some(tool => tool.name === 'list_folder'));
  const toolResult = requests[1].messages.at(-1).content[0];
  assert.equal(toolResult.type, 'tool_result'); assert.equal(toolResult.tool_use_id, 'toolu_1');
  assert.match(toolResult.content, /Series 7 1/);
  assert.deepEqual(requests[1].messages.at(-2).content[1].input, { query: 'series 7' });
  assert.equal(requests[2].messages.at(-1).role, 'assistant', 'paused turn sent back unchanged');
  assert.match(answer, /Vou olhar\.\n\nParte 1\n\nVocê tem \[\[c1\]\]\./);
  assert.ok(seen.length >= 3);
});

test('an empty answer or an API refusal becomes a clear message', async () => {
  const empty = async () => sse([{ type: 'message_start', message: {} }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }]);
  await assert.rejects(askAssistant({ key: 'k', system: 's', web: false, fetchImpl: empty, messages: [{ role: 'user', text: 'oi' }] }), error => error.type === 'empty_answer');
  const refused = async () => new Response(JSON.stringify({ error: { type: 'invalid_request_error', message: 'messages: roles must alternate' } }), { status: 400 });
  const error = await askAssistant({ key: 'k', system: 's', web: false, fetchImpl: refused, messages: [{ role: 'user', text: 'oi' }] }).catch(e => e);
  assert.equal(error.status, 400);
  assert.match(friendlyError(error, 'pt-BR'), /recusou o pedido: messages: roles must alternate/);
  assert.match(friendlyError({ type: 'empty_answer' }, 'pt-BR'), /não mandou resposta/);
});

test('thinking blocks (text left out, signature kept) go back exactly as received when a tool call continues', async () => {
  const requests = [];
  const replies = [
    sse([{ type: 'message_start', message: {} },
      // Newer models think first; with the thinking text omitted only the signature arrives.
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'EosnCkYICxIMsig' } }, { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_9', name: 'search_library', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"query":"series 7"}' } }, { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } }]),
    sse([{ type: 'message_start', message: {} },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Short summary.' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig2' } }, { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Leia [[c1]].' } }, { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } }]),
  ];
  const fetchImpl = async (url, options) => { requests.push(JSON.parse(options.body)); return replies.shift(); };
  const index = buildLibraryIndex(bigLibrary(), { folderOf });
  const answer = await askAssistant({ key: 'sk-ant-test', system: 'x', web: false, tools: libraryTools(index), fetchImpl, messages: [{ role: 'user', text: 'Be my lucky roulette.' }] });
  assert.equal(answer, 'Leia [[c1]].');
  const sentBack = requests[1].messages[1];
  assert.equal(sentBack.role, 'assistant');
  assert.deepEqual(sentBack.content[0], { type: 'thinking', thinking: '', signature: 'EosnCkYICxIMsig' });
  assert.equal(sentBack.content[1].type, 'tool_use');
});

import { collectionTools, assistantStore, systemPrompt } from '../src/assistant.js';

test('the assistant sees the collections and proposes one in reading order, never creating it', async () => {
  const state = bigLibrary(), index = buildLibraryIndex(state, { folderOf });
  const refOf = id => [...index.byRef].find(([, value]) => value === id)[0];
  const collections = [{ id: 'col-1', name: 'Guerra Civil', comicIds: ['mega:f1n1', 'mega:f1n2'], ordered: true, missing: [{ title: 'Front Line #1', before: 'mega:f1n2' }] },
    { id: 'col-2', name: 'Favoritas', comicIds: ['mega:f2n1'] }];
  const proposals = [], tools = collectionTools(index, { collections: () => collections, proposals });
  assert.match(tools.my_collections.run({}), /Guerra Civil — 2 revistas, em ordem de leitura própria, 1 edições faltando/);
  assert.match(tools.my_collections.run({}), /Favoritas — 1 revistas$/m);
  const inside = tools.my_collections.run({ name: 'guerra civil' });
  assert.match(inside, /1\. \[\[c\d+\]\] Series 1 1/); assert.match(inside, /2\. \(faltando, não está na biblioteca\) Front Line #1/); assert.match(inside, /3\. \[\[c\d+\]\] Series 1 2/);
  assert.match(tools.my_collections.run({ name: 'Nope' }), /Nenhuma coleção chamada "Nope"/);
  // A new one: proposed, kept for the card, nothing created.
  const said = tools.propose_collection.run({ name: 'Saga 7', order: [{ ref: refOf('mega:f7n2') }, { missing: 'Series 7 Annual #1' }, { ref: refOf('mega:f7n1') }] });
  assert.match(said, /Proposta pronta: "Saga 7" com 2 revistas da biblioteca e 1 edições faltando/); assert.match(said, /nada foi criado/);
  assert.deepEqual(proposals[0].comicIds, ['mega:f7n2', 'mega:f7n1']); assert.deepEqual(proposals[0].missing, [{ title: 'Series 7 Annual #1', before: 'mega:f7n1' }]);
  assert.equal(collections.length, 2, 'nothing created by the assistant');
  // Proposed again with the same name: the newer one replaces it in this answer.
  tools.propose_collection.run({ name: 'saga 7', order: [{ ref: refOf('mega:f7n1') }] });
  assert.equal(proposals.length, 1); assert.deepEqual(proposals[0].comicIds, ['mega:f7n1']);
  // A change to an existing one, and mistakes it can fix.
  assert.match(tools.propose_collection.run({ name: 'Guerra Civil', replace: 'Guerra Civil', order: [{ ref: refOf('mega:f1n2') }, { ref: refOf('mega:f1n1') }] }), /substituindo a coleção "Guerra Civil"/);
  assert.equal(proposals[1].replaceId, 'col-1');
  assert.match(tools.propose_collection.run({ name: 'Favoritas', order: [{ ref: refOf('mega:f2n1') }] }), /Já existe a coleção "Favoritas"/);
  assert.match(tools.propose_collection.run({ name: 'Bad', order: [{ ref: 'c999999' }] }), /c999999/);
  assert.equal(proposals.length, 2);
  // The tools go to the AI with the library ones; the prompt explains the card.
  assert.equal(tools.propose_collection.definition.input_schema.required.join(), 'name,order');
  assert.match(systemPrompt('x', 'en'), /só ele confirma, tocando no botão/);
});

test('the chat keeps the proposed collections with their answer, checked when they come back', () => {
  const data = new Map(), previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) };
  try {
    assistantStore.saveChat([{ role: 'user', text: 'Make Saga 7', proposals: [{ name: 'ignored' }] },
      { role: 'assistant', text: 'Here it is.', proposals: [{ name: 'Saga 7', comicIds: ['a', 'b'], missing: [{ title: 'M', before: 'b' }], state: 'created', collectionId: 'col-9', repeated: ['c3'] }, { name: '', comicIds: [] }] },
      { role: 'assistant', text: 'Plain answer.' }]);
    const loaded = assistantStore.loadChat();
    assert.deepEqual(loaded[0], { role: 'user', text: 'Make Saga 7' });
    assert.deepEqual(loaded[1].proposals, [{ name: 'Saga 7', comicIds: ['a', 'b'], missing: [{ title: 'M', before: 'b' }], replaceId: '', replaceName: '', state: 'created', collectionId: 'col-9', sources: [], doubtful: [], notes: {} }]);
    assert.deepEqual(loaded[2], { role: 'assistant', text: 'Plain answer.' });
  } finally { globalThis.localStorage = previous; }
});

import { comicDetailsTools, COMIC_SOURCES } from '../src/assistant.js';

test('a checked reading order: its sources go into the proposal; the AI decides every item, so nothing is left "to check"', () => {
  const state = bigLibrary(), index = buildLibraryIndex(state, { folderOf });
  const refOf = id => [...index.byRef].find(([, value]) => value === id)[0];
  const collections = [], proposals = [], tools = collectionTools(index, { collections: () => collections, proposals });
  const said = tools.propose_collection.run({ name: 'Saga 7', sources: [{ title: 'Comic Book Herald', url: 'https://www.comicbookherald.com/saga-7' }, { title: 'Metron', url: 'https://metron.cloud/series/saga-7/' }],
    order: [{ ref: refOf('mega:f7n1') }, { missing: 'Series 7 Annual #1', sure: false }, { ref: refOf('mega:f7n2'), sure: false }] });
  assert.match(said, /conferida em 2 fontes/); assert.doesNotMatch(said, /a conferir/);
  assert.deepEqual(proposals[0].doubtful, [], 'a "sure" it may still send is ignored');
  assert.deepEqual(proposals[0].missing, [{ title: 'Series 7 Annual #1', before: 'mega:f7n2' }]);
  assert.equal(proposals[0].sources[0].title, 'Comic Book Herald');
  assert.match(tools.propose_collection.run({ name: 'Saga 8', order: [{ ref: refOf('mega:f7n1') }] }), /sem fontes informadas/, 'it is told when it sent no sources');
  // A collection an older version marked "to check": the AI sees it decided, and where it was checked.
  collections.push({ id: 'col-7', name: 'Saga 7', ordered: true, comicIds: ['mega:f7n1', 'mega:f7n2'], missing: [{ title: 'Series 7 Annual #1', before: 'mega:f7n2', doubtful: true }], doubtful: ['mega:f7n2'], sources: proposals[0].sources });
  const inside = tools.my_collections.run({ name: 'Saga 7' });
  assert.match(inside, /Conferida em: Comic Book Herald \(https:\/\/www\.comicbookherald\.com\/saga-7\); Metron/);
  assert.match(inside, /^2\. \(faltando, não está na biblioteca\) Series 7 Annual #1$/m);
  assert.doesNotMatch(inside, /a conferir/);
  // There is no way left to hand an item to him to check; the instructions say it decides.
  const schema = tools.propose_collection.definition.input_schema;
  assert.equal(schema.properties.order.items.properties.sure, undefined); assert.equal(schema.properties.order.items.properties.noteSure, undefined);
  assert.equal(schema.properties.sources.items.required.join(), 'url');
  const prompt = systemPrompt('(resumo)', 'pt-BR');
  assert.match(prompt, /Nunca monte a ordem só de memória/); assert.match(prompt, /web_fetch/); assert.match(prompt, /read_comic_details/);
  assert.match(prompt, /Quem decide é você, nunca ele/); assert.match(prompt, /"Está certo\." ou "Está errado: o certo é…"/); assert.match(prompt, /Nada fica para ele conferir/);
  assert.match(prompt, /Use o que você já sabe junto com a pesquisa/); assert.match(prompt, /com personalidade/);
  assert.doesNotMatch(prompt, /sure: false|noteSure|"a conferir"|pode variar"?, use|diga exatamente o que ficou em aberto/);
});

test('the details file inside comics is read for the AI, three at a time, with a clear line for each', async () => {
  const state = bigLibrary(), index = buildLibraryIndex(state, { folderOf });
  const refOf = id => [...index.byRef].find(([, value]) => value === id)[0];
  let running = 0, most = 0; const asked = [];
  const readDetails = async id => {
    asked.push(id); running++; most = Math.max(most, running);
    await new Promise(resolve => setTimeout(resolve, 5)); running--;
    if (id === 'mega:f7n1') return { series: 'Series 7', volume: '2015', issue: '1', year: '2015', publisher: 'Marvel', pages: 640, chapters: [{ page: 1, label: 'Uncanny X-Men 141' }, { page: 25, label: 'Uncanny X-Men 142' }] };
    if (id === 'mega:f7n2') return { pages: 412 };
    if (id === 'mega:f1n1') return null;
    throw new Error('MEGA desconectado');
  };
  const tools = comicDetailsTools(index, { readDetails });
  const refs = ['mega:f7n1', 'mega:f7n2', 'mega:f1n1', 'mega:f1n2', 'mega:f2n1'].map(refOf);
  const out = (await tools.read_comic_details.run({ refs: [...refs, 'c999999', `[[${refs[0]}]]`] })).split(/\n(?=\[\[|c\d)/);
  assert.equal(out.length, 6, 'one entry each, the repeated one once');
  assert.match(out[0], /Série: Series 7; Volume: 2015; Número: 1; Ano: 2015; Editora: Marvel; Páginas: 640\n   Capítulos \(página onde começa\): 1\) pág\. 1 — Uncanny X-Men 141; 2\) pág\. 25 — Uncanny X-Men 142$/);
  assert.match(out[1], /sem ficha ComicInfo; Páginas: 412\n   O arquivo não marca onde começa cada capítulo\.$/); assert.match(out[2], /só arquivos CBZ têm\)\.$/);
  assert.doesNotMatch(out.join('\n'), /read_volume/, 'reading a whole volume is never suggested here: it takes minutes');
  assert.match(out[3], /não deu para ler agora \(MEGA desconectado\)/);
  assert.match(out[5], /c999999: não é um código/);
  assert.ok(most <= 3, 'three at a time at most'); assert.equal(asked.length, 5);
  const many = Array.from({ length: 14 }, (_, i) => 'c' + (i + 1));
  asked.length = 0; await tools.read_comic_details.run({ refs: many }); assert.equal(asked.length, 10, 'ten per call');
  assert.match(await tools.read_comic_details.run({}), /Mande os códigos/);
  assert.match(await comicDetailsTools(index).read_comic_details.run({ refs: [refs[0]] }), /Não dá para ler/);
});

test('the AI may read whole pages only from comic reference sites, and long research is kept cheap', async () => {
  const requests = [];
  const replies = [
    sse([{ type: 'message_start', message: {} },
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'search_library', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"series 7"}' } }, { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } }]),
    sse(textTurn('Pronto.')),
  ];
  const fetchImpl = async (url, options) => { requests.push(JSON.parse(options.body)); return replies.shift(); };
  const index = buildLibraryIndex(bigLibrary(), { folderOf });
  await askAssistant({ key: 'sk-ant-test', system: 'instruções', tools: libraryTools(index), fetchImpl, messages: [{ role: 'user', text: 'Monte a ordem de Saga 7' }] });
  const pages = requests[0].tools.find(tool => tool.name === 'web_fetch'), search = requests[0].tools.find(tool => tool.name === 'web_search');
  assert.equal(pages.type, 'web_fetch_20250910'); assert.ok(pages.max_uses <= 5); assert.ok(pages.max_content_tokens <= 25000);
  assert.deepEqual(pages.allowed_domains, [...COMIC_SOURCES]);
  for (const site of ['cmro.travis-starnes.com', 'comicbookherald.com', 'metron.cloud', 'comics.org', 'guiadosquadrinhos.com']) assert.ok(COMIC_SOURCES.includes(site), site);
  assert.equal(search.type, 'web_search_20250305');
  // The instructions and the newest turn are marked to be kept; only in the copy sent.
  assert.deepEqual(requests[0].system, [{ type: 'text', text: 'instruções', cache_control: { type: 'ephemeral' } }]);
  assert.deepEqual(requests[0].messages[0].content, [{ type: 'text', text: 'Monte a ordem de Saga 7', cache_control: { type: 'ephemeral' } }]);
  assert.equal(requests[1].messages[0].content, 'Monte a ordem de Saga 7', 'the earlier turn goes unmarked the next time');
  assert.deepEqual(requests[1].messages.at(-1).content.at(-1).cache_control, { type: 'ephemeral' });
  const marks = JSON.stringify(requests[1]).split('cache_control').length - 1;
  assert.equal(marks, 2, 'never more than the two marks');
});

test('an account without page reading goes on with the search alone, then without the web', async () => {
  const requests = []; let refusals = [/web_fetch is not enabled for this organization/, /tools.0: web_search is not enabled/];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body); requests.push(body);
    if (refusals.length) { const message = refusals.shift().source.replace(/\\/g, ''); return new Response(JSON.stringify({ error: { type: 'invalid_request_error', message } }), { status: 400 }); }
    return sse(textTurn('Oi.'));
  };
  assert.equal(await askAssistant({ key: 'k', system: 's', fetchImpl, messages: [{ role: 'user', text: 'oi' }] }), 'Oi.');
  assert.deepEqual(requests.map(body => (body.tools || []).map(tool => tool.name).join()), ['web_search,web_fetch', 'web_search', '']);
  // Any other refusal of a tool: page reading goes first, the search stays.
  requests.length = 0; refusals = [/tools.7.allowed_domains: invalid/];
  assert.equal(await askAssistant({ key: 'k', system: 's', fetchImpl, messages: [{ role: 'user', text: 'oi' }] }), 'Oi.');
  assert.deepEqual(requests.map(body => (body.tools || []).map(tool => tool.name).join()), ['web_search,web_fetch', 'web_search']);
});

import { tipsTools, tipsPrompt, tipsRequest } from '../src/assistant.js';
import { looksBig, needsTips } from '../src/collection-order.js';

test('tips for a collection already made: only its big volumes, only its own comics, the order untouched', () => {
  const MB = 1024 * 1024;
  const comics = [
    { id: 'o1', name: 'X-Men Omnibus Vol 2.cbr', size: 900 * MB, path: 'Marvel/X-Men', source: 'mega', format: 'cbr', metadata: { title: 'X-Men Omnibus Vol 2' } },
    { id: 'i1', name: 'Uncanny X-Men 146.cbr', size: 40 * MB, path: 'Marvel/X-Men', source: 'mega', format: 'cbr', metadata: { title: 'Uncanny X-Men 146' } },
    { id: 'x1', name: 'Other.cbz', size: 30 * MB, path: 'Other', source: 'mega', format: 'cbz', metadata: { title: 'Other' } },
  ];
  const state = { comics, progress: { i1: { status: 'finished', page: 21, pageCount: 22 } } };
  const index = buildLibraryIndex(state, { folderOf: c => c.path.split('/').join(' / ') });
  const collection = { id: 'col', name: 'Days of Future Past', ordered: true, comicIds: ['o1', 'i1'], missing: [{ title: 'Uncanny X-Men #142', before: 'i1' }], notes: {} };
  const request = tipsRequest(collection, index, { comicsById: new Map(comics.map(c => [c.id, c])), progress: state.progress });
  assert.match(request, /^Coleção: Days of Future Past\nItens, na ordem:\n1\. \[\[c1\]\] X-Men Omnibus Vol 2 \(arquivo: X-Men Omnibus Vol 2\.cbr\) — pasta: Marvel \/ X-Men — 900 MB\n2\. \(não está na biblioteca\) Uncanny X-Men #142\n3\. \[\[c2\]\] Uncanny X-Men 146 .*— 40 MB — 22 páginas/);
  let saved = null;
  const tools = tipsTools(index, collection, { onTips: notes => { saved = notes; } });
  const answer = tools.set_reading_tips.run({ tips: [{ ref: 'c1', note: 'Só os capítulos 8 a 12.', chapter: '8', page: 186 }, { ref: '[[c2]]', note: '  ' }, { ref: 'c3', note: 'not in this collection' }, { ref: 'c2', note: 'Leia inteira.', noteSure: false }] });
  assert.deepEqual(saved, { o1: { text: 'Só os capítulos 8 a 12.', chapter: '8', page: 186 }, i1: { text: 'Leia inteira.' } }, 'it decides: no tip is left to check');
  assert.doesNotMatch(tipsPrompt('pt-BR'), /noteSure/); assert.equal(tools.set_reading_tips.definition.input_schema.properties.tips.items.properties.noteSure, undefined);
  assert.match(answer, /^Dicas gravadas: 2\. Ignorados \(não são desta coleção\): c3\./);
  tools.set_reading_tips.run({ tips: [] }); assert.deepEqual(saved, {}, 'an empty list is an answer too: nothing big');
  assert.match(tipsPrompt('pt-BR'), /A ordem e os itens da coleção não mudam/); assert.match(tipsPrompt('pt-BR'), /português do Brasil/);
  assert.match(tipsPrompt('en'), /inglês \(English\)/); assert.match(tipsPrompt('en'), /set_reading_tips uma vez só/);
  // What counts as big, and which collections still need tips.
  assert.equal(looksBig(comics[0]), true, 'a big file'); assert.equal(looksBig(comics[1]), false);
  assert.equal(looksBig({ name: 'Saga TPB 01.cbz', size: 50 * MB }), true); assert.equal(looksBig({ name: 'Uncanny X-Men v1 141.cbr', size: 40 * MB }), false, 'a volume number alone is not enough');
  assert.equal(looksBig({ name: 'Batman - Capa Dura.cbz', size: 10 }), true); assert.equal(looksBig({ name: 'a.cbz', size: 10 }, 180), true, 'many pages');
  assert.equal(needsTips(collection), true); assert.equal(needsTips({ ...collection, tipsAt: '2026-12-19T10:00:00.000Z' }), false);
  assert.equal(needsTips({ ...collection, notes: { o1: { text: 'x' } } }), false); assert.equal(needsTips({ ...collection, ordered: false }), false);
});

import { BLOCKED_SOURCES, speak } from '../src/assistant.js';
test('the AI confirms specific facts in reference sources and says where; ComicBase is never searched, Comic Vine pages are not read', async () => {
  const prompt = systemPrompt('(resumo)', 'en');
  assert.match(prompt, /antes de afirmar um dado específico/);
  for (const source of ['comics.org', 'bedetheque.com', 'tebeosfera.com', 'mangabaka.org', 'lastdodo.com']) { assert.match(prompt, new RegExp(source.replace('.', '\\.'))); assert.ok(COMIC_SOURCES.includes(source), source); }
  assert.match(prompt, /contam como uma fonte só/); assert.match(prompt, /data de capa \(cover date\) ou a de lançamento \(on-sale\)/);
  assert.match(prompt, /cameo/); assert.match(prompt, /premissa errada/); assert.match(prompt, /semelhança temática ou hipótese/);
  assert.match(prompt, /linha "Sources:"/); assert.match(systemPrompt('(resumo)', 'pt-BR'), /linha "Fontes:"/);
  assert.match(prompt, /kind: "extra"/);
  assert.ok(!COMIC_SOURCES.some(site => /comicvine|comicbase|versedb|getcomics/.test(site)), 'not read');
  const requests = [];
  await askAssistant({ key: 'sk-ant-test', system: 'x', fetchImpl: async (url, options) => { requests.push(JSON.parse(options.body)); return sse(textTurn('Ok.')); }, messages: [{ role: 'user', text: 'Quem criou o Tex?' }] });
  const search = requests[0].tools.find(tool => tool.name === 'web_search'), pages = requests[0].tools.find(tool => tool.name === 'web_fetch');
  assert.deepEqual(search.blocked_domains, [...BLOCKED_SOURCES]); assert.ok(BLOCKED_SOURCES.includes('comicbase.com'));
  assert.equal(search.allowed_domains, undefined, 'one list or the other, never both');
  assert.equal(pages.max_uses, 5);
  const schema = collectionTools(buildLibraryIndex(bigLibrary(), { folderOf })).propose_collection.definition.input_schema;
  assert.deepEqual(schema.properties.order.items.properties.kind.enum, ['essential', 'extra']);
});

test('read aloud, an answer leaves out its line of sources and the web addresses', () => {
  const spoken = [];
  globalThis.speechSynthesis = { cancel() {}, speak: u => spoken.push(u.text), getVoices: () => [] };
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  try {
    speak('**Tex** debuted in 1948 ([Tebeosfera](https://tebeosfera.com/x)). See https://example.com/a.\n\nSources: [Wikipedia – Tex](https://en.wikipedia.org/wiki/Tex_Willer)', 'en-US');
    assert.equal(spoken.length, 1);
    assert.doesNotMatch(spoken[0], /https?:|Sources|Wikipedia/); assert.match(spoken[0], /Tex debuted in 1948 \(Tebeosfera\)/);
  } finally { delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance; }
});

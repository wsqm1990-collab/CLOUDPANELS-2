import test from 'node:test';
import assert from 'node:assert/strict';
import { cardAsChat, cardPrompt, cardRequest, cleanCard, cleanMore, comicLine, morePrompt, namesAt, namesRequest, parseNames, relationsFor, requestCard, requestMore, requestNames, whoKey } from '../src/who-is.js';
import { askAssistant, buildLibraryIndex } from '../src/assistant.js';
import { WHO_WORDS } from '../src/who-card.js';

const lines = [
  { panel: 1, x: .4, y: .2, kind: 'speech', speaker: 'Cyclops', text: 'Chuck, Sinister is behind this!' },
  { panel: 1, x: .7, y: .3, kind: 'speech', speaker: 'old man', text: 'Good God, run!' },
  { panel: 2, x: .5, y: .6, kind: 'sfx', speaker: '', text: 'BOOM' },
  { panel: 2, x: .5, y: .8, kind: 'caption', speaker: 'narrator', text: 'Meanwhile, in Genosha…' },
];
const comic = { id: 'mega:x221', source: 'mega', name: 'Uncanny X-Men 221 (1987).cbr', metadata: { title: 'Uncanny X-Men 221', series: 'Uncanny X-Men', issue: '221', year: '1987', publisher: 'Marvel' } };

test('names of a page: only those really in each line, and speakers with a name', () => {
  assert.equal(namesRequest(lines, comicLine(comic)), 'Comic: Uncanny X-Men 221 — série Uncanny X-Men, nº 221, 1987, Marvel (arquivo: Uncanny X-Men 221 (1987).cbr)\nLines:\n1. Cyclops: "Chuck, Sinister is behind this!"\n2. old man: "Good God, run!"\n4. narrator: "Meanwhile, in Genosha…"');
  const names = parseNames('```json\n' + JSON.stringify({
    names: [{ line: 1, name: 'Chuck', who: 'Professor X (Charles Xavier)', kind: 'character' }, { line: 1, name: 'Sinister', who: 'Mister Sinister (Nathaniel Essex)', kind: 'character' }, { line: 1, name: 'sinister', who: 'again', kind: 'character' },
      { line: 1, name: 'Magneto', who: 'not in the line', kind: 'character' }, { line: 3, name: 'Boom', who: 'a sound', kind: 'character' }, { line: 4, name: 'Genosha', who: 'Genosha', kind: 'planet' }, { line: 99, name: 'Nobody' }],
    speakers: [{ name: 'Cyclops', who: 'Cyclops (Scott Summers)', kind: 'character' }, { name: 'Storm', who: 'not on this page' }, { name: 'narrator' }],
  }) + '\n```', lines);
  assert.deepEqual(names.lines[0].map(item => item.name), ['Chuck', 'Sinister']);
  assert.deepEqual(names.lines[3], [{ name: 'Genosha', who: 'Genosha', kind: 'other' }], 'an unknown kind is "other"');
  assert.deepEqual(names.lines[2], [], 'nothing from a sound effect');
  assert.deepEqual(Object.keys(names.speakers), ['cyclops']);
  assert.deepEqual(namesAt(names, lines, [0]).map(item => [item.name, Boolean(item.speaking)]), [['Chuck', false], ['Sinister', false], ['Cyclops', true]], 'the names mentioned first, then who speaks');
  assert.deepEqual(namesAt(names, lines, [1]), [], 'a speaker without a name gives none');
  assert.throws(() => parseNames('I am not sure.', lines), { type: 'empty_answer' });
});

test('someone who says their own name is there once, as who speaks', () => {
  const own = [{ kind: 'speech', speaker: 'Doctor Doom', text: 'Doom needs no one!' }];
  const names = parseNames(JSON.stringify({ names: [{ line: 1, name: 'Doom', who: 'Doctor Doom (Victor von Doom)', kind: 'character' }], speakers: [{ name: 'Doctor Doom', who: 'Doctor Doom (Victor von Doom)', kind: 'character' }] }), own);
  assert.deepEqual(namesAt(names, own, [0]), [{ name: 'Doom', who: 'Doctor Doom (Victor von Doom)', kind: 'character', speaking: true }]);
});

test('a page without words asks nothing', async () => {
  let asked = 0;
  const names = await requestNames({ key: 'k', lines: [lines[2]], ask: async () => { asked++; return ''; } });
  assert.deepEqual([asked, names.lines, names.speakers], [0, [[]], {}]);
  await assert.rejects(requestNames({ lines }), { type: 'no_key' });
});

test('what the AI is told: the comic, the place in it, the reading order and the balloon', () => {
  const context = { comic, page: 12, pageCount: 24, folder: 'Marvel / X-Men', part: { label: 'Uncanny X-Men #221' }, collection: { name: 'Fall of the Mutants', position: 5, total: 20, before: ['Uncanny X-Men 219', 'Uncanny X-Men 220'] },
    before: [{ page: 11, lines: [{ kind: 'speech', speaker: 'Rogue', text: 'Where is Logan?' }] }], lines, touched: [0] };
  const text = cardRequest({ name: 'Sinister', who: 'Mister Sinister (Nathaniel Essex)', kind: 'character' }, context);
  assert.match(text, /^Revista que ele está lendo: Uncanny X-Men 221 — série Uncanny X-Men, nº 221, 1987, Marvel .* — pasta: Marvel \/ X-Men\nPágina 12 de 24\.\nNeste volume, ele está em: Uncanny X-Men #221/);
  assert.match(text, /pela coleção "Fall of the Mutants" \(5ª de 20\); antes desta vieram: Uncanny X-Men 219; Uncanny X-Men 220\./);
  assert.match(text, /O que foi dito na página 11:\n {2}Rogue: "Where is Logan\?"/);
  assert.match(text, /\n► Cyclops: "Chuck, Sinister is behind this!"\n {2}old man: "Good God, run!"/); assert.doesNotMatch(text, /BOOM/);
  assert.match(text, /Nome que ele quer conhecer: "Sinister" — deve ser Mister Sinister \(Nathaniel Essex\) \(personagem\)\.$/);
  assert.match(cardRequest({ name: 'Cyclops', who: 'Cyclops', kind: 'character', speaking: true }, context), /"Cyclops" \(personagem; é quem está falando no balão\)\.$/);
});

test('the rules: who, origin and the earlier stories; never the story being read nor what comes after', () => {
  const card = cardPrompt('pt-BR'), more = morePrompt('en');
  for (const prompt of [card, more]) {
    assert.match(prompt, /Não conte o papel dele na história que o leitor está lendo, nem nada do que acontece nela/);
    assert.match(prompt, /Não conte nada do que vem depois dela/); assert.match(prompt, /não conte e nem dê a entender que existe um segredo/); assert.match(prompt, /Nunca invente/);
  }
  assert.match(card, /sofar: o que aconteceu com ele nas histórias ANTERIORES e fez ele ter importância na história que o leitor está lendo/);
  assert.match(card, /origin: a história de origem/); assert.match(card, /primeiro quem fala no balão/); assert.match(card, /Em português do Brasil/);
  assert.match(more, /Nas que vêm depois, só title e year, sem note/); assert.match(more, /search_library/); assert.match(more, /em inglês \(English\)/);
  // The card has no place for the role in this story.
  assert.deepEqual(Object.keys(cleanCard({ name: 'A', who: 'B', here: 'what happens here' })), ['v', 'name', 'role', 'who', 'origin', 'sofar', 'relations']);
});

test('a card is checked: the essentials, sizes, no markdown or links', () => {
  assert.equal(cleanCard({ name: 'Mister Sinister' }), null); assert.equal(cleanCard(null), null);
  const card = cleanCard({ name: ' Mister  Sinister ', role: 'Vilão dos X-Men', who: 'Um **geneticista** [wiki](https://x.fandom.com/a).', origin: '', sofar: 'x'.repeat(3000), relations: [{ with: 'Cyclops', text: 'Observa ele desde criança.' }, { with: 'cyclops', text: 'de novo' }, { with: '', text: 'ninguém' }, { with: 'Rogue', text: 'b' }, { with: 'Storm', text: 'c' }, { with: 'Logan', text: 'd' }] });
  assert.equal(card.name, 'Mister Sinister'); assert.equal(card.who, 'Um geneticista wiki.'); assert.equal(card.sofar.length, 1000);
  assert.deepEqual(card.relations.map(item => item.with), ['Cyclops', 'Rogue', 'Storm']);
  assert.deepEqual(relationsFor(card, 'Rogue').map(item => item.with), ['Rogue', 'Cyclops', 'Storm'], 'who speaks in the balloon first');
  assert.deepEqual(relationsFor({ relations: [{ with: 'Tempestade', text: 'a' }, { with: 'Cyclops (Scott Summers)', text: 'b' }] }, 'Cyclops').map(item => item.text), ['b', 'a']);
});

test('the other stories: those after the one being read keep only their title and year; comics by their code', () => {
  const byRef = new Map([['c1', 'mega:x210'], ['c7', comic.id]]);
  const more = cleanMore({
    before: { title: 'Uncanny X-Men #210–213: Mutant Massacre', year: '1986', note: 'Manda os Carrascos.', ref: '[[c1]]' },
    stories: [{ title: 'X-Factor #38', year: '1989', when: 'after', note: 'ele morre', ref: 'c9' }, { title: 'Uncanny X-Men #212 (1986)', year: '1986', when: 'before', note: 'É citado.' }, { title: 'uncanny x-men #212 (1986)', when: 'before' }, { title: 'This very comic', when: 'before', ref: 'c7' }, { title: '' }],
    first: { title: 'Uncanny X-Men #221', date: 'setembro de 1987', note: 'Aparece nas sombras no #213.', ref: 'c1' },
    sources: [{ title: 'Marvel Database', url: 'https://marvel.fandom.com/wiki/Sinister' }, { url: 'http://insecure.example' }, { url: 'javascript:alert(1)' }, { url: 'https://www.comics.org/issue/1/' }],
  }, { byRef, readingId: comic.id });
  assert.deepEqual(more.before, { title: 'Uncanny X-Men #210–213: Mutant Massacre', year: '1986', comicId: 'mega:x210', note: 'Manda os Carrascos.' });
  assert.deepEqual(more.stories, [{ title: 'X-Factor #38', year: '1989', when: 'after' }, { title: 'Uncanny X-Men #212 (1986)', when: 'before', note: 'É citado.' }, { title: 'This very comic', when: 'before' }], 'no note on what comes after; no year twice; never the comic being read as a button');
  assert.deepEqual(more.first, { title: 'Uncanny X-Men #221', comicId: 'mega:x210', date: 'setembro de 1987', note: 'Aparece nas sombras no #213.' });
  assert.deepEqual(more.sources, [{ title: 'Marvel Database', url: 'https://marvel.fandom.com/wiki/Sinister' }, { title: 'comics.org', url: 'https://www.comics.org/issue/1/' }]);
  assert.equal(cleanMore({ stories: [] }), null);
});

test('kept once per comic, name and language; a big volume also by the place in it', () => {
  const name = { name: 'Chuck', who: 'Professor X (Charles Xavier)' };
  const key = whoKey({ comic, name, language: 'pt-BR', page: 5, pageCount: 24 });
  assert.equal(key, whoKey({ comic, name: { name: 'Xavier', who: 'Professor X (Charles Xavier)' }, language: 'pt-BR', page: 20, pageCount: 24 }), 'the same person by another name, on another page');
  assert.notEqual(key, whoKey({ comic, name, language: 'en', page: 5, pageCount: 24 })); assert.notEqual(key, whoKey({ comic: { ...comic, id: 'other' }, name, language: 'pt-BR' }));
  const volume = page => whoKey({ comic, name, language: 'en', page, pageCount: 600 });
  assert.equal(volume(10), volume(20)); assert.notEqual(volume(10), volume(300));
  assert.equal(whoKey({ comic, name, language: 'en', page: 10, pageCount: 600, part: { start: 5 } }), whoKey({ comic, name, language: 'en', page: 28, pageCount: 600, part: { start: 5 } }), 'by the issue, when it is known');
  assert.equal(whoKey({ comic: null, name }), null);
});

// ---- With the AI's address answering from here (a stream of events, as it really comes).
const stream = (...blocks) => {
  const events = [{ type: 'message_start', message: { content: [] } }]; let stop = 'end_turn';
  blocks.forEach((block, index) => {
    if (block.tool) { stop = 'tool_use'; events.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: `t${index}`, name: block.tool, input: {} } }, { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } }, { type: 'content_block_stop', index }); }
    else events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } }, { type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: stop } });
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { status: 200 });
};
const answering = (...answers) => { const sent = []; const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body)); return answers.shift()(); }; return { sent, ask: request => askAssistant({ ...request, fetchImpl }) }; };

test('the card ends the answer by itself: one request, with its own limits', async () => {
  const ai = answering(() => stream({ tool: 'show_card', input: { name: 'Mister Sinister', who: 'Um geneticista.', sofar: 'Antes…' } }));
  const card = await requestCard({ key: 'k', name: { name: 'Sinister' }, context: { comic, lines, touched: [0] }, language: 'pt-BR', ask: ai.ask });
  assert.equal(card.name, 'Mister Sinister'); assert.equal(ai.sent.length, 1);
  const body = ai.sent[0], tools = Object.fromEntries(body.tools.map(tool => [tool.name, tool]));
  assert.equal(tools.web_search.max_uses, 2); assert.equal(tools.web_fetch.max_uses, 1); assert.equal(tools.web_fetch.max_content_tokens, 9000); assert.equal(body.max_tokens, 5000);
  assert.deepEqual(Object.keys(tools).sort(), ['show_card', 'web_fetch', 'web_search']);
  assert.match(body.messages[0].content[0]?.text || body.messages[0].content, /Escreva a ficha dele\.$/);
});

test('a card without the essentials is asked for again; words without a card are an empty answer', async () => {
  const ai = answering(() => stream({ tool: 'show_card', input: { name: 'X' } }), () => stream({ tool: 'show_card', input: { name: 'X', who: 'Y' } }));
  assert.equal((await requestCard({ key: 'k', name: { name: 'X' }, context: { comic, lines, touched: [] }, web: false, ask: ai.ask })).who, 'Y');
  assert.equal(ai.sent.length, 2); assert.deepEqual(ai.sent[0].tools.map(tool => tool.name), ['show_card'], 'no web when it is off');
  await assert.rejects(requestCard({ key: 'k', name: { name: 'X' }, context: { comic, lines, touched: [] }, ask: answering(() => stream({ text: 'He is a villain.' })).ask }), { type: 'empty_answer' });
  await assert.rejects(requestCard({ name: { name: 'X' } }), { type: 'no_key' });
});

test('the other stories look in the library and come with their comics', async () => {
  const owned = { id: 'mega:x210', source: 'mega', name: 'Uncanny X-Men 210 (1986).cbr', path: 'X-Men/Uncanny X-Men 210 (1986).cbr', metadata: { title: 'Uncanny X-Men 210', series: 'Uncanny X-Men', issue: '210' } };
  const index = buildLibraryIndex({ comics: [comic, owned], progress: {} }, { folderOf: () => 'X-Men' }), seen = [];
  const ai = answering(() => stream({ tool: 'search_library', input: { query: 'Uncanny X-Men 210' } }), () => stream({ tool: 'show_more', input: { stories: [{ title: 'Uncanny X-Men #210', year: '1986', when: 'before', ref: 'c2' }] } }));
  const more = await requestMore({ key: 'k', name: { name: 'Sinister' }, card: { name: 'Mister Sinister', role: '', who: 'Um geneticista.', sofar: '' }, context: { comic, lines, touched: [0] }, index, language: 'en', ask: ai.ask, onStatus: kind => seen.push(kind) });
  assert.deepEqual(more.stories, [{ title: 'Uncanny X-Men #210', year: '1986', comicId: 'mega:x210', when: 'before' }]);
  assert.match(JSON.stringify(ai.sent[1].messages.at(-1)), /\[\[c2\]\] Uncanny X-Men 210/); assert.deepEqual(seen, ['library']);
  assert.match(JSON.stringify(ai.sent[0].messages[0]), /Ficha que ele já leu: Mister Sinister\. Um geneticista\./);
});

test('handed to the assistant as a question and its answer', () => {
  const card = cleanCard({ name: 'Mister Sinister', role: 'Vilão dos X-Men', who: 'Um geneticista.', origin: 'Era vitoriana.', sofar: 'Massacre.', relations: [{ with: 'Cyclops', text: 'O observa.' }] });
  const chat = cardAsChat(card, { before: { title: 'Uncanny X-Men #210', year: '1986' }, stories: [{ title: 'A', year: '1990' }, { title: 'B' }], first: { title: 'Uncanny X-Men #221', date: 'setembro de 1987' } }, { comic, page: 12, words: WHO_WORDS.en });
  assert.equal(chat.question, 'Who is Mister Sinister? I am reading Uncanny X-Men 221 (page 12).');
  assert.equal(chat.answer, '**Mister Sinister** — Vilão dos X-Men\n\nUm geneticista.\n\n**Origin:** Era vitoriana.\n\n**The story so far:** Massacre.\n\n**Relation:** Cyclops: O observa.\n\n**Before this one:** Uncanny X-Men #210 (1986)\n\n**Also appears in:** A (1990); B\n\n**First appearance:** Uncanny X-Men #221 (setembro de 1987)');
  for (const lang of ['en', 'pt-BR', 'es']) assert.deepEqual(Object.keys(WHO_WORDS[lang]), Object.keys(WHO_WORDS.en), `every text in ${lang}`);
});

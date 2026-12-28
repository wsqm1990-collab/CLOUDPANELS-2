import test from 'node:test';
import assert from 'node:assert/strict';
import { cardAsChat, cardPrompt, cardRequest, cleanCard, cleanMore, comicLine, findStory, morePrompt, namesAt, namesPrompt, namesRequest, parseNames, partialJson, pastPrompt, peopleOn, placeStories, relationsFor, sureNumbers, requestCard, requestMore, requestNames, startPrompt, whoKey } from '../src/who-is.js';
import { askAssistant, buildLibraryIndex } from '../src/assistant.js';
import { parseMetadata } from '../src/store.js';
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
  assert.throws(() => parseNames('I am not sure.', lines), { type: 'empty_answer' }); assert.throws(() => parseNames('{"a":1}', lines), { type: 'empty_answer' });
  // Written twice, or with words around it: the last list counts.
  const twice = parseNames('{"names":[{"line":1,"name":"Chuck","who":"Chuck"}],"speakers":[]}\nWait, Chuck is Xavier:\n{"names":[{"line":1,"name":"Chuck","who":"Professor X"}],"speakers":[]}\nDone {ok}.', lines);
  assert.deepEqual(twice.lines[0].map(item => item.who), ['Professor X']);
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
  const card = cardPrompt('pt-BR'), more = morePrompt('en'), start = startPrompt('pt-BR'), past = pastPrompt('pt-BR');
  for (const prompt of [card, more, start, past]) {
    assert.match(prompt, /Não conte o papel dele na história que o leitor está lendo, nem nada do que acontece nela/);
    assert.match(prompt, /Não conte nada do que vem depois dela/); assert.match(prompt, /não conte e nem dê a entender que existe um segredo/); assert.match(prompt, /Nunca invente/);
  }
  assert.match(card, /sofar: o que aconteceu com ele nas histórias ANTERIORES e fez ele ter importância na história que o leitor está lendo/);
  assert.match(card, /origin: a história de origem/); assert.match(card, /primeiro quem fala no balão/); assert.match(card, /Todos os campos em português do Brasil/); assert.match(startPrompt('en'), /Todos os campos em inglês \(English\)/); assert.match(pastPrompt('es'), /Todos os campos em espanhol/);
  assert.match(card, /Nunca um nome ou uma identidade que só aparece nesta história ou depois dela/); assert.match(namesPrompt(), /only comes out in this comic or in a later one, who is just the name as written, with no hint/);
  assert.match(more, /Nas que vêm depois, sem note/); assert.match(more, /em inglês \(English\)/);
  // The two parts of a card: each asks for its own.
  assert.match(start, /origin: a história de origem/); assert.doesNotMatch(start, /sofar:/); assert.match(past, /conte o que explica por que falam dele/); assert.doesNotMatch(past, /- who:/);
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

test('the other stories: those after the one being read keep only their title and year', () => {
  const more = cleanMore({
    before: { title: 'Uncanny X-Men #210–213: Mutant Massacre', series: 'Uncanny X-Men', number: '#210–213', year: '1986', arc: 'Mutant Massacre', note: 'Manda os Carrascos.' },
    stories: [{ title: 'X-Factor #38', year: '1989', when: 'after', note: 'ele morre' }, { title: 'Uncanny X-Men #212 (1986)', when: 'before', note: 'É citado.' }, { title: 'uncanny x-men #212 (1986)', when: 'before' }, { title: 'One Piece', volume: 'v. 45', when: 'before' }, { title: '' }],
    first: { title: 'Uncanny X-Men #221', date: 'setembro de 1987', note: 'Aparece nas sombras no #213.' },
    sources: [{ title: 'Marvel Database', url: 'https://marvel.fandom.com/wiki/Sinister' }, { url: 'http://insecure.example' }, { url: 'javascript:alert(1)' }, { url: 'https://www.comics.org/issue/1/' }],
  });
  assert.deepEqual(more.before, { title: 'Uncanny X-Men #210–213: Mutant Massacre', year: '1986', series: 'Uncanny X-Men', number: '210', arc: 'Mutant Massacre', note: 'Manda os Carrascos.' });
  assert.deepEqual(more.stories, [{ title: 'X-Factor #38', year: '1989', when: 'after' }, { title: 'Uncanny X-Men #212 (1986)', year: '1986', when: 'before', note: 'É citado.' }, { title: 'One Piece', volume: '45', when: 'before' }], 'no note on what comes after');
  assert.deepEqual(more.first, { title: 'Uncanny X-Men #221', date: 'setembro de 1987', note: 'Aparece nas sombras no #213.' });
  assert.deepEqual(more.sources, [{ title: 'Marvel Database', url: 'https://marvel.fandom.com/wiki/Sinister' }, { title: 'comics.org', url: 'https://www.comics.org/issue/1/' }]);
  assert.equal(cleanMore({ stories: [] }), null);
});

// ---- The other stories in the library.
const shelf = (...paths) => {
  const comics = paths.map((path, at) => { const name = path.split('/').pop(); return { id: `mega:${at}`, source: 'mega', name, path, metadata: parseMetadata(name, path) }; });
  const index = buildLibraryIndex({ comics, progress: {} }, { folderOf: item => item.path.split('/').slice(0, -1).join(' / ') });
  return (story, readingId) => { const found = findStory({ title: story.series, ...story }, index, readingId); return found.comicId ? comics.find(item => item.id === found.comicId).name : found.absent ? 'absent' : 'unclear'; };
};
test('a story in the library: the same series, number and time, however the file is named', () => {
  const find = shelf('X-Men/Uncanny X-Men 210 (1986).cbr', 'X-Men/Uncanny X-Men 221 (1987) (Digital) (Zone-Empire).cbr', 'X-Men/Uncanny X-Men 094 (1975).cbr', 'Spider-Man/The Amazing Spider-Man 031 (2019).cbr', 'Spider-Man/The Amazing Spider-Man 031 (1965).cbr',
    'Avengers/Avengers 005.cbr', 'Batman/Batman 404.cbr', 'Batman/Batman Annual 001 (1961).cbr', 'Hickman/New Avengers Vol. 3 #22 (2014).cbr', 'Marvel/Spectacular Spider-Man 131 (1987).cbr');
  assert.equal(find({ series: 'Uncanny X-Men', number: '210', year: '1986' }), 'Uncanny X-Men 210 (1986).cbr');
  assert.equal(find({ series: 'The Uncanny X-Men', number: '221', year: '1987' }), 'Uncanny X-Men 221 (1987) (Digital) (Zone-Empire).cbr');
  assert.equal(find({ series: 'Amazing Spider-Man', number: '31', year: '1965' }), 'The Amazing Spider-Man 031 (1965).cbr', 'not the one of 2019');
  assert.equal(find({ series: 'The Amazing Spider-Man', number: '31', year: '2016' }), 'absent', 'nor another run’s');
  assert.equal(find({ series: 'X-Men', number: '94', year: '1975' }), 'Uncanny X-Men 094 (1975).cbr', 'the series’ older name');
  assert.equal(find({ series: 'X-Men', number: '94', year: '1999' }), 'absent', 'but not the other X-Men series');
  assert.equal(find({ series: 'Spectacular Spider-Man', number: '131', year: '1987' }), 'Spectacular Spider-Man 131 (1987).cbr');
  assert.equal(find({ series: 'Peter Parker, The Spectacular Spider-Man', number: '131', year: '1987' }), 'Spectacular Spider-Man 131 (1987).cbr');
  assert.equal(find({ series: 'New Avengers', number: '22', year: '2014' }), 'New Avengers Vol. 3 #22 (2014).cbr');
  assert.equal(find({ series: 'Avengers', number: '22', year: '2014' }), 'absent');
  assert.equal(find({ series: 'Avengers', number: '5', year: '2013' }), 'unclear', 'no year anywhere: which Avengers #5?');
  assert.equal(find({ series: 'Batman', number: '404', year: '1987' }), 'Batman 404.cbr', 'a high number can only be the first run');
  assert.equal(find({ series: 'Batman', number: '1', year: '1940' }), 'absent', 'an annual is not the first number');
  assert.equal(find({ series: 'Daredevil', number: '181', year: '1982' }), 'absent');
  assert.equal(find({ series: 'Uncanny X-Men', number: '210', year: '1986' }, 'mega:0'), 'absent', 'never the comic being read');
  // Files with the same name: the year of the folder tells the runs apart.
  const twins = [1963, 1991].map(year => ({ id: `run-${year}`, source: 'mega', name: 'X-Men 001.cbr', path: `X-Men/X-Men (${year})/X-Men 001.cbr`, metadata: parseMetadata('X-Men 001.cbr', '') }));
  const index = buildLibraryIndex({ comics: twins, progress: {} }, { folderOf: item => item.path.split('/').slice(0, -1).join(' / ') });
  for (const year of ['1963', '1991']) assert.deepEqual(findStory({ title: 'X-Men #1', series: 'X-Men', number: '1', year }, index), { comicId: `run-${year}` });
  assert.deepEqual(findStory({ title: 'X-Men #1', series: 'X-Men', number: '1', year: '2024' }, index), { absent: true });
});
test('a story in a collected edition: by its name, never by a look-alike', () => {
  const find = shelf('DC/Batman - A Death in the Family (1988) TPB.cbr', 'Marvel/Avengers vs. X-Men (2012) TPB.cbr', 'Marvel/Civil War II (2016) TPB.cbr', 'Marvel/Amazing Spider-Man - Civil War (2007) TPB.cbr', 'Marvel/Uncanny X-Men Omnibus Vol. 3 (2011).cbr', 'Marvel/X-Men - Mutant Massacre (2013) TPB.cbr', 'Marvel/Spider-Man - Blue (2002) TPB.cbr',
    'Mangás/One Piece v45 (2007).cbz', 'Mangás/One Piece v46 (2007).cbz', 'BD/Blacksad 02 - Arctic Nation (2003).cbz', 'Marvel/Daredevil Epic Collection v07 - The Concrete Jungle (2023).cbr');
  assert.equal(find({ series: 'Batman', number: '426', year: '1988', arc: 'A Death in the Family' }), 'Batman - A Death in the Family (1988) TPB.cbr');
  assert.equal(find({ series: 'Avengers vs. X-Men', number: '1', year: '2012' }), 'Avengers vs. X-Men (2012) TPB.cbr');
  assert.equal(find({ series: 'Uncanny X-Men', number: '210', year: '1986', arc: 'Mutant Massacre' }), 'X-Men - Mutant Massacre (2013) TPB.cbr');
  assert.equal(find({ series: 'Spider-Man: Blue', number: '1', year: '2002', arc: 'Spider-Man: Blue' }), 'Spider-Man - Blue (2002) TPB.cbr');
  assert.equal(find({ series: 'Civil War', number: '1', year: '2006', arc: 'Civil War' }), 'unclear', 'neither Civil War II nor a tie-in');
  assert.equal(find({ series: 'Uncanny X-Men', number: '150', year: '1981' }), 'unclear', 'it may be inside the omnibus');
  assert.equal(find({ series: 'Daredevil', number: '100', year: '1973', arc: 'The Concrete Jungle' }), 'Daredevil Epic Collection v07 - The Concrete Jungle (2023).cbr');
  assert.equal(find({ series: 'One Piece', volume: '45', year: '2007' }), 'One Piece v45 (2007).cbz');
  assert.equal(find({ series: 'One Piece', volume: '1', year: '1997' }), 'unclear'); assert.equal(find({ series: 'Naruto', volume: '45', year: '2009' }), 'absent');
  assert.equal(find({ series: 'Batman', number: '427', year: '1989', arc: 'Hush' }), 'unclear');
  assert.deepEqual(findStory({ title: 'X #1' }, null), {}, 'without a library nothing is said');
});

test('what can be read of an answer still being written', () => {
  const whole = { name: 'Moira "X" ção', role: 'a\\b', who: 'linha\nnova é', relations: [{ with: 'A', text: 'b' }, { with: 'C', text: 'd' }] }, text = JSON.stringify(whole);
  for (let at = 1; at <= text.length; at++) assert.ok(partialJson(text.slice(0, at)), `at ${at}`);
  // A title’s quotation marks not marked as part of the text: it reads on.
  const broken = '{"name":"Jason Todd","sofar":"Em "A Death in the Family", de 1988, o Coringa o matou. "Foi culpa minha", disse Batman: "nunca mais".","relations":[{"with":"Alfred "Penny" Pennyworth","text":"Cuidou dele."},{"with":"Batman","text":"O adotou em "Batman" #408."}]}';
  assert.deepEqual(partialJson(broken), { name: 'Jason Todd', sofar: 'Em "A Death in the Family", de 1988, o Coringa o matou. "Foi culpa minha", disse Batman: "nunca mais".', relations: [{ with: 'Alfred "Penny" Pennyworth', text: 'Cuidou dele.' }, { with: 'Batman', text: 'O adotou em "Batman" #408.' }] });
  for (let at = 1; at <= broken.length; at++) assert.ok(partialJson(broken.slice(0, at)), `broken at ${at}: ${broken.slice(0, at).slice(-30)}`);
  assert.equal(partialJson('{"who":"uma\nlinha"}').who, 'uma\nlinha');
  // Nothing where a list is empty, or a comma too many.
  assert.deepEqual(partialJson('{"before": true, "sofar": "Sumiu.", "relations": }'), { before: true, sofar: 'Sumiu.', relations: null }); assert.deepEqual(partialJson('{"sofar": , "relations": [{"with":"A","text":"b"}, ], }'), { sofar: null, relations: [{ with: 'A', text: 'b' }] });
  assert.deepEqual(partialJson(text), whole); assert.equal(partialJson('{"a":"caf\\u00e').a, 'caf'); assert.equal(partialJson(''), null); assert.equal(partialJson('nothing'), null);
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
    if (block.tool) {
      stop = 'tool_use'; events.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: `t${index}`, name: block.tool, input: {} } });
      for (const piece of JSON.stringify(block.input).match(/.{1,9}/gs)) events.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: piece } });
      events.push({ type: 'content_block_stop', index });
    }
    else events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } }, { type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: stop } });
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { status: 200 });
};
const answering = (...answers) => { const sent = []; const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body)); return answers.shift()(); }; return { sent, ask: request => askAssistant({ ...request, fetchImpl }) }; };

test('who is on the page, for their articles: first who speaks in the balloon touched, then who is mentioned in it', () => {
  const names = parseNames(JSON.stringify({ names: [{ line: 1, name: 'Chuck', who: 'Professor X (Charles Xavier)', wiki: 'Professor X' }, { line: 1, name: 'Sinister', who: 'Mister Sinister' }, { line: 4, name: 'Genosha', who: 'Genosha', kind: 'place', wiki: 'Genosha' }], speakers: [{ name: 'Cyclops', who: 'Cyclops (Scott Summers)', wiki: 'Cyclops (Marvel Comics)' }] }), lines);
  assert.deepEqual(names.lines[0], [{ name: 'Chuck', who: 'Professor X (Charles Xavier)', kind: 'other', wiki: 'Professor X' }, { name: 'Sinister', who: 'Mister Sinister', kind: 'other' }]);
  assert.deepEqual(peopleOn(names, lines, [0]).map(person => person.name), ['Cyclops', 'Chuck', 'Sinister', 'Genosha']); assert.deepEqual(peopleOn(names, lines, [3]).map(person => person.name), ['Genosha', 'Cyclops', 'Chuck', 'Sinister']);
  // Who someone really is, a secret of the comic: told to the AI as such, and no link to an article with the other name.
  const secret = parseNames(JSON.stringify({ names: [{ line: 1, name: 'Sinister', who: 'Sinister', wiki: 'Somebody Else', secret: true }], speakers: [] }), lines).lines[0][0];
  assert.equal(secret.secret, true); assert.match(cardRequest(secret, { comic, lines, touched: [0] }), /quem ele é de verdade é um segredo/); assert.doesNotMatch(cardRequest(names.lines[0][1], { comic, lines, touched: [0] }), /segredo/); assert.match(namesPrompt(), /add "secret":true to it/);
  assert.equal(peopleOn(names, lines, [0])[0].wiki, 'Cyclops (Marvel Comics)'); assert.deepEqual(peopleOn(null, lines, [0]), []);
});

const WIKI = { title: 'Mister Sinister', url: 'https://en.wikipedia.org/wiki/Mister_Sinister', start: 'Nathaniel Essex was a scientist.', past: 'He sends the Marauders.', known: 'All of it.', people: [{ name: 'Cyclops (Scott Summers)', text: 'Sinister watched the boy.' }] };
test('the card from Wikipedia: its two parts at the same time, shown while they are written', async () => {
  const sent = [], parts = [], fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body), tool = body.tools[0].name; sent.push(body);
    return stream(tool === 'show_who' ? { tool, input: { name: 'Mister Sinister', role: 'Vilão', who: 'Um geneticista.', origin: 'Londres, 1859.' } } : { tool, input: { sofar: 'Em Mutant Massacre (1986)…', relations: [{ with: 'Cyclops', text: 'O observa.' }] } });
  };
  const card = await requestCard({ key: 'k', name: { name: 'Sinister' }, context: { comic, lines, touched: [0] }, wiki: WIKI, language: 'pt-BR', ask: request => askAssistant({ ...request, fetchImpl }), onPart: part => parts.push(part) });
  assert.deepEqual(card, { v: 1, sofar: 'Em Mutant Massacre (1986)…', relations: [{ with: 'Cyclops', text: 'O observa.' }], source: WIKI.url, name: 'Mister Sinister', role: 'Vilão', who: 'Um geneticista.', origin: 'Londres, 1859.' });
  assert.equal(sent.length, 2); const [start, past] = ['show_who', 'show_past'].map(name => sent.find(body => body.tools[0].name === name)), said = body => body.messages[0].content[0].text;
  assert.deepEqual(start.tools.map(tool => tool.name), ['show_who'], 'who it is: no web'); assert.deepEqual(past.tools.map(tool => tool.name), ['show_past', 'web_search']); assert.equal(past.tools[1].max_uses, 1); assert.ok(sent.every(body => body.tools[0].eager_input_streaming));
  assert.deepEqual([start.output_config.effort, past.output_config.effort], ['low', 'medium']);
  assert.match(said(start), /<artigo>\nNathaniel Essex was a scientist\.\n<\/artigo>\n\nEscreva o começo da ficha dele, em português do Brasil\.$/); assert.doesNotMatch(said(start), /Marauders/);
  assert.match(said(past), /He sends the Marauders\.[^]*O que o artigo da Wikipédia sobre Cyclops \(Scott Summers\) diz dele:\n<artigo>\nSinister watched the boy\./);
  // Its words as they came: nothing before there is something to read; the second part marked as still to come.
  assert.ok(parts.length > 8); assert.ok(parts.every(part => part.name === 'Mister Sinister' && part.who)); assert.equal(parts[0].pending, true); assert.equal(parts.at(-1).pending, undefined);
  assert.ok(parts.filter(part => part.pending).every(part => !part.sofar));
});
test('a secret identity: more thought from the start, and no article to follow', async () => {
  const sent = [], fetchImpl = async (url, init) => { const body = JSON.parse(init.body), tool = body.tools[0].name; sent.push(body); return stream({ tool, input: tool === 'show_who' ? { name: 'X', who: 'Y' } : { sofar: '', relations: [] } }); };
  const card = await requestCard({ key: 'k', name: { name: 'Winter Soldier', who: 'Winter Soldier', secret: true }, context: { comic, lines, touched: [0] }, wiki: WIKI, ask: request => askAssistant({ ...request, fetchImpl }) });
  assert.deepEqual(sent.map(body => body.output_config.effort), ['medium', 'medium']); assert.equal(card.source, undefined); assert.equal(card.sofar, '');
  const more = await requestMore({ key: 'k', name: { name: 'Winter Soldier', secret: true }, card, context: { comic, lines, touched: [0] }, ask: answering(() => stream({ tool: 'show_more', input: { stories: [{ title: 'Captain America #1', when: 'before' }], sources: [{ url: 'https://en.wikipedia.org/wiki/The_Other_Name' }] } })).ask });
  assert.deepEqual([more.stories.length, more.sources], [1, []]);
});
test('an empty list left out of the answer: taken at the first time', async () => {
  let asked = 0; const broken = '{"before": true, "sofar": "Sumiu.", "relations": }', events = piece => [{ type: 'message_start', message: { content: [] } }, { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't', name: 'show_past', input: {} } }, { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: piece } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'tool_use' } }].map(event => `data: ${JSON.stringify(event)}\n\n`).join('');
  const fetchImpl = async (url, init) => { asked++; const tool = JSON.parse(init.body).tools[0].name; return tool === 'show_who' ? stream({ tool, input: { name: 'X', who: 'Y' } }) : new Response(events(broken), { status: 200 }); };
  const card = await requestCard({ key: 'k', name: { name: 'X' }, context: { comic, lines, touched: [0] }, wiki: WIKI, ask: request => askAssistant({ ...request, fetchImpl }) });
  assert.deepEqual([card.sofar, card.relations, asked], ['Sumiu.', [], 2]);
});
test('someone who only now appears has no earlier stories, whatever was written', async () => {
  const answer = input => async (url, init) => { const tool = JSON.parse(init.body).tools[0].name; return stream({ tool, input: tool === 'show_who' ? { name: 'X', who: 'Y' } : input }); }, seen = [];
  const asked = input => requestCard({ key: 'k', name: { name: 'X' }, context: { comic, lines, touched: [0] }, wiki: WIKI, onPart: part => seen.push(part), ask: request => askAssistant({ ...request, fetchImpl: answer(input) }) });
  const debut = await asked({ before: false, sofar: 'Estreia aqui.', relations: [{ with: 'A', text: 'b' }] }); assert.deepEqual([debut.sofar, debut.relations], ['', []]); assert.doesNotMatch(JSON.stringify(seen), /Estreia aqui/);
  assert.equal((await asked({ before: true, sofar: 'Sumiu.', relations: [] })).sofar, 'Sumiu.');
});
test('an issue number is only shown when what was read has it', () => {
  const read = 'She first appeared in Uncanny X-Men #96 (1975). See issues 141 and 142, and Avengers #1–12.';
  assert.equal(sureNumbers('Em Uncanny X-Men #96 (1975), ela chega. Em Uncanny X-Men #150 (1981), some.', read), 'Em Uncanny X-Men #96 (1975), ela chega. Em Uncanny X-Men (1981), some.');
  assert.equal(sureNumbers('Em #141–142 e #1–12; em X-Men #125–128, não.', read), 'Em #141–142 e #1–12; em X-Men, não.'); assert.equal(sureNumbers('Em X #5.', ''), 'Em X #5.', 'nothing to check against');
});
test('one part failing stops the card; a name Wikipedia has nothing on is looked up on the web in one go', async () => {
  let stopped = 0;
  const fetchImpl = (url, init) => (JSON.parse(init.body).tools[0].name === 'show_who' ? new Promise((resolve, reject) => init.signal.addEventListener('abort', () => { stopped++; reject(init.signal.reason); })) : Promise.resolve(new Response(JSON.stringify({ error: { type: 'overloaded_error', message: 'Overloaded' } }), { status: 529 })));
  await assert.rejects(requestCard({ key: 'k', name: { name: 'X' }, context: { comic, lines, touched: [] }, wiki: WIKI, ask: request => askAssistant({ ...request, fetchImpl }) }), { status: 529 }); assert.equal(stopped, 1);
  const input = { name: 'Mister Sinister', role: 'Vilão', who: 'Um geneticista.', origin: 'Londres, 1859.', sofar: 'Antes…', relations: [{ with: 'Cyclops', text: 'O observa.' }] };
  const ai = answering(() => stream({ tool: 'show_card', input })), parts = [];
  const card = await requestCard({ key: 'k', name: { name: 'Sinister' }, context: { comic, lines, touched: [0] }, language: 'pt-BR', ask: ai.ask, onPart: part => parts.push(part) });
  assert.equal(card.name, 'Mister Sinister'); assert.equal(card.source, undefined); assert.equal(ai.sent.length, 1);
  const body = ai.sent[0], tools = Object.fromEntries(body.tools.map(tool => [tool.name, tool]));
  assert.deepEqual(Object.keys(tools).sort(), ['show_card', 'web_search'], 'one search at most, and no whole pages'); assert.equal(tools.web_search.max_uses, 1); assert.equal(body.max_tokens, 5000);
  assert.match(body.messages[0].content[0].text, /Escreva a ficha dele, em português do Brasil\.$/); assert.deepEqual(parts.at(-1), card); assert.ok(parts[0].who && 'Um geneticista.'.startsWith(parts[0].who));
});

test('a card without the essentials is asked for again; words without a card are an empty answer', async () => {
  const ai = answering(() => stream({ tool: 'show_card', input: { name: 'X' } }), () => stream({ tool: 'show_card', input: { name: 'X', who: 'Y' } }));
  assert.equal((await requestCard({ key: 'k', name: { name: 'X' }, context: { comic, lines, touched: [] }, web: false, ask: ai.ask })).who, 'Y');
  assert.equal(ai.sent.length, 2); assert.deepEqual(ai.sent[0].tools.map(tool => tool.name), ['show_card'], 'no web when it is off');
  await assert.rejects(requestCard({ key: 'k', name: { name: 'X' }, context: { comic, lines, touched: [] }, ask: answering(() => stream({ text: 'He is a villain.' })).ask }), { type: 'empty_answer' });
  await assert.rejects(requestCard({ name: { name: 'X' } }), { type: 'no_key' });
});

test('the other stories, while they are written: none of what comes after gives anything away', async () => {
  const owned = { id: 'mega:x210', source: 'mega', name: 'Uncanny X-Men 210 (1986).cbr', path: 'X-Men/Uncanny X-Men 210 (1986).cbr', metadata: { title: 'Uncanny X-Men 210', series: 'Uncanny X-Men', issue: '210', year: '1986' } };
  const ai = answering(() => stream({ tool: 'show_more', input: { before: { title: 'Uncanny X-Men #210', series: 'Uncanny X-Men', number: '210', year: '1986', note: 'Os Carrascos.' }, stories: [{ title: 'X-Factor #38', series: 'X-Factor', number: '38', year: '1989', note: 'ele morre', when: 'after' }, { title: 'X-Factor #1', when: 'before', note: 'Outra.' }], first: { title: 'Uncanny X-Men #221' }, sources: [{ url: 'https://www.comics.org/issue/1/' }] } })), parts = [], seen = [];
  const more = await requestMore({ key: 'k', name: { name: 'Sinister' }, card: { name: 'Mister Sinister', role: '', who: 'Um geneticista.', sofar: '' }, context: { comic, lines, touched: [0] }, language: 'en', ask: ai.ask, onPart: part => parts.push(part), onStatus: kind => seen.push(kind) });
  assert.deepEqual([more.before.title, more.stories.length, more.sources.length], ['Uncanny X-Men #210', 2, 1]); assert.equal(ai.sent.length, 1); assert.deepEqual(ai.sent[0].tools.map(tool => tool.name), ['show_more', 'web_search']);
  assert.ok(parts.length > 8); assert.ok(!JSON.stringify(parts).includes('ele morre') && !JSON.stringify(more).includes('ele morre'));
  assert.match(JSON.stringify(ai.sent[0].messages[0]), /Ficha que ele já leu: Mister Sinister\. Um geneticista\./);
  const index = buildLibraryIndex({ comics: [comic, owned], progress: {} }, { folderOf: () => 'X-Men' }), placed = placeStories(more, index, comic.id);
  assert.equal(placed.before.comicId, 'mega:x210'); assert.equal(placed.stories[0].absent, true); assert.equal(placed.first.comicId, undefined);
});

test('handed to the assistant as a question and its answer', () => {
  const card = cleanCard({ name: 'Mister Sinister', role: 'Vilão dos X-Men', who: 'Um geneticista.', origin: 'Era vitoriana.', sofar: 'Massacre.', relations: [{ with: 'Cyclops', text: 'O observa.' }] });
  const chat = cardAsChat(card, { before: { title: 'Uncanny X-Men #210', year: '1986' }, stories: [{ title: 'A', year: '1990', when: 'before' }, { title: 'B' }, { title: 'The Return of Sinister', year: '1994', when: 'after' }], first: { title: 'Uncanny X-Men #221', date: 'setembro de 1987' } }, { comic, page: 12, words: WHO_WORDS.en });
  assert.doesNotMatch(chat.answer, /Return of/, 'nothing of what comes after');
  assert.equal(chat.question, 'Who is Mister Sinister? I am reading Uncanny X-Men 221 (page 12).');
  assert.equal(chat.answer, '**Mister Sinister** — Vilão dos X-Men\n\nUm geneticista.\n\n**Origin:** Era vitoriana.\n\n**The story so far:** Massacre.\n\n**Relation:** Cyclops: O observa.\n\n**Before this one:** Uncanny X-Men #210 (1986)\n\n**Also appears in:** A (1990); B\n\n**First appearance:** Uncanny X-Men #221 (setembro de 1987)');
  for (const lang of ['en', 'pt-BR', 'es']) assert.deepEqual(Object.keys(WHO_WORDS[lang]), Object.keys(WHO_WORDS.en), `every text in ${lang}`);
});

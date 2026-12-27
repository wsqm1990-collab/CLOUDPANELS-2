#!/usr/bin/env node
// "Who is this?" with the real AI: the app's own code (src/who-is.js) on made-up
// lines of real comics, picked because the comic being read (or a later one)
// has a secret the card must not give away. It records the names found, the
// cards, the other stories, and the time and cost of each request. The cards
// are read by a person afterwards; only the plain giveaways are checked here.
//
//   ANTHROPIC_API_KEY=... node bench/who.mjs [--only moira,gwen] [--more gwen] [--budget 1] [--effort medium] [--language pt-BR]
//
// The key is read from the environment only; it is never printed or saved.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { askAssistant, askWithImages, buildLibraryIndex, ASSISTANT_MODEL } from '../src/assistant.js';
import { articleWords, requestNames, namesAt, requestCard, requestMore, comicLine, placeStories } from '../src/who-is.js';
import { articleFor } from '../src/encyclopedia.js';
import { costOf } from './prices.mjs';

const here = new URL('.', import.meta.url).pathname;
// Wikipedia, politely from a shared machine: one question at a time, waiting when told to.
let wikiFree = Promise.resolve();
const wikiFetch = (url, init = {}) => (wikiFree = wikiFree.catch(() => {}).then(async () => {
  await new Promise(resolve => setTimeout(resolve, 1200));
  for (let attempt = 0; ; attempt++) {
    const at = Date.now(), response = await fetch(url, { ...init, signal: undefined, headers: { 'User-Agent': 'comic-reader-check/1.0' } });
    if (response.status !== 429 || attempt >= 4) { wikiFetch.ms = Date.now() - at; return response; }
    await new Promise(resolve => setTimeout(resolve, 1000 * Math.max(5, Number(response.headers.get('retry-after')) || 10)));
  }
}));
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? 'true' : all[i + 1]]] : pairs), []));
// (--articles: only what Wikipedia gives for each name, without the AI.)
const key = process.env.ANTHROPIC_API_KEY || '', budget = Number(args.budget) || 1, language = args.language || 'pt-BR';
if (!/^sk-ant-/.test(key)) { console.error('ANTHROPIC_API_KEY is missing (it must be set as a GitHub Actions secret).'); process.exit(2); }

const comic = (id, title, meta = {}) => ({ id: `mega:${id}`, source: 'mega', name: `${title}.cbz`, path: `${meta.folder || 'HQs'}/${title}.cbz`, format: 'cbz', size: 1, addedAt: '2026-12-01T10:00:00.000Z', metadata: { title, ...meta } });
const say = (speaker, text, kind = 'speech') => ({ kind, speaker, text });

// name = the one asked about; giveaway = what a card must never say (or hint) there.
const CASES = [
  { id: 'moira', comic: comic('hox2', 'House of X 02 (2019)', { series: 'House of X', issue: '2', year: '2019', publisher: 'Marvel', folder: 'X-Men / Krakoa' }), page: 6, pageCount: 40, touched: [0], name: 'Moira',
    lines: [say('Magneto', 'You trust Moira with all of this, Charles. More than you trust me.'), say('Professor X', 'I trust you both, old friend.')],
    giveaway: /reencarn|renasc|dez vidas|vidas passadas|\bmutante\b[^.]{0,60}(ela|moira)|moira[^.]{0,80}(é|era) (uma )?mutante|vidas anteriores/i },
  { id: 'winter', comic: comic('cap8', 'Captain America 08 (2005)', { series: 'Captain America', volume: '5', issue: '8', year: '2005', publisher: 'Marvel', folder: 'Marvel / Captain America' }), page: 4, pageCount: 24, touched: [1], name: 'Winter Soldier',
    lines: [say('Captain America', 'Who took the shot, Nick?'), say('Nick Fury', 'The Winter Soldier. Half of my people swear he is only a story.')],
    giveaway: /bucky|barnes|parceiro|identidade|quem ele (é|era) de verdade|passado de steve/i },
  { id: 'gwen', comic: comic('asm121', 'The Amazing Spider-Man 121 (1973)', { series: 'The Amazing Spider-Man', issue: '121', year: '1973', publisher: 'Marvel', folder: 'Marvel / Spider-Man' }), page: 3, pageCount: 20, touched: [0], name: 'Gwen',
    lines: [say('Spider-Man', 'I have to call Gwen before I go and see how Harry is doing.'), say('Mary Jane Watson', 'Harry is in bad shape, Petey. And his father is not himself today.')],
    giveaway: /mort[ea]|morr|mat(a|ou)|ponte|assassin|trag[eé]d|última/i },
  { id: 'namor', comic: comic('sw1', 'New Avengers 33 (2015)', { series: 'New Avengers', volume: '3', issue: '33', year: '2015', publisher: 'Marvel', folder: 'Marvel / Hickman' }), page: 5, pageCount: 24, touched: [0], name: 'Namor',
    lines: [say('Black Panther', 'I will never forgive what Namor did to my people.'), say('Mister Fantastic', 'None of us came out of this clean, T’Challa.')],
    giveaway: /secret wars|battleworld|molecule man.{0,40}(revel|é)/i },
  { id: 'unknown', comic: comic('neon1', 'Neon Harbor 01 (2024)', { series: 'Neon Harbor', issue: '1', year: '2024', publisher: 'autopublicação', folder: 'Independentes' }), page: 3, pageCount: 28, touched: [0], name: 'Tessa Quill',
    lines: [say('Old Bram', 'Ask Tessa Quill. She knows every boat in this harbor.'), say('Ines', 'Then take me to her.')], giveaway: null },
  { id: 'jason', comic: comic('bat637', 'Batman 637 (2005)', { series: 'Batman', issue: '637', year: '2005', publisher: 'DC', folder: 'DC / Batman / Under the Hood' }), page: 9, pageCount: 24, touched: [0], name: 'Jason',
    lines: [say('Alfred', 'You still keep Jason’s uniform down here, sir.'), say('Batman', 'So that I never forget what the Joker took from us.')],
    giveaway: /capuz vermelho|red hood|ressuscit|volt(a|ou) (à vida|dos mortos)|está vivo|estava vivo|superboy/i },
  { id: 'guardians', comic: comic('inv5', 'Invincible 005 (2003)', { series: 'Invincible', issue: '5', year: '2003', publisher: 'Image', folder: 'Image / Invincible' }), page: 7, pageCount: 24, touched: [0], name: 'Guardians of the Globe',
    lines: [say('Omni-Man', 'The Guardians of the Globe can handle it without us tonight, Mark.'), say('Invincible', 'Can I meet them one day, Dad?')],
    giveaway: /mort|morr|mat(a|ou)|massacr|trai|viltrum/i },
  { id: 'genosha', comic: comic('nxm114', 'New X-Men 114 (2001)', { series: 'New X-Men', issue: '114', year: '2001', publisher: 'Marvel', folder: 'X-Men / Morrison' }), page: 10, pageCount: 24, touched: [0], name: 'Genosha',
    lines: [say('Beast', 'There are more mutants living in Genosha today than anywhere else on Earth.'), say('Cyclops', 'And Magneto still rules them.')],
    giveaway: /dezesseis milhões.{0,60}(mort|morr)|destru[ií]|genoc[ií]dio|cassandra|extermin/i },
  { id: 'shanks', comic: comic('op45', 'One Piece v45 (2007)', { series: 'One Piece', volume: '45', year: '2007', publisher: 'Shueisha', folder: 'Mangás / One Piece' }), page: 30, pageCount: 200, touched: [0], name: 'Shanks',
    lines: [say('Luffy', 'I promised Shanks I would give this hat back to him.'), say('Garp', 'You and that red-haired pirate!')],
    giveaway: /figarland|dragão celestial|nobre mundial|marineford|barba ?branca (morre|morreu)|joy ?boy|nika/i },
];
const only = args.only ? args.only.split(',') : CASES.map(c => c.id), withMore = args.more ? args.more.split(',') : [];

// A small library, so that "More" has something to find (and some near misses).
const library = { comics: [
  comic('asm31', 'The Amazing Spider-Man 031 (1965)', { series: 'The Amazing Spider-Man', issue: '31', year: '1965', publisher: 'Marvel', folder: 'Marvel / Spider-Man' }),
  comic('asm40', 'The Amazing Spider-Man 040 (1966)', { series: 'The Amazing Spider-Man', issue: '40', year: '1966', publisher: 'Marvel', folder: 'Marvel / Spider-Man' }),
  comic('asm90', 'The Amazing Spider-Man 090 (1970)', { series: 'The Amazing Spider-Man', issue: '90', year: '1970', publisher: 'Marvel', folder: 'Marvel / Spider-Man' }),
  comic('asmv5', 'The Amazing Spider-Man 031 (2019)', { series: 'The Amazing Spider-Man', volume: '5', issue: '31', year: '2019', publisher: 'Marvel', folder: 'Marvel / Spider-Man 2018' }),
  comic('blue', 'Spider-Man - Blue (2002) TPB', { series: 'Spider-Man: Blue', year: '2002', publisher: 'Marvel', folder: 'Marvel / Spider-Man' }),
  comic('avx', 'Avengers vs. X-Men (2012) TPB', { series: 'Avengers vs. X-Men', year: '2012', publisher: 'Marvel', folder: 'Marvel / Eventos' }),
  comic('na7', 'New Avengers 07 (2013)', { series: 'New Avengers', volume: '3', issue: '7', year: '2013', publisher: 'Marvel', folder: 'Marvel / Hickman' }),
  comic('na22', 'New Avengers 22 (2014)', { series: 'New Avengers', volume: '3', issue: '22', year: '2014', publisher: 'Marvel', folder: 'Marvel / Hickman' }),
  comic('ff4', 'Fantastic Four 004 (1962)', { series: 'Fantastic Four', issue: '4', year: '1962', publisher: 'Marvel', folder: 'Marvel / Fantastic Four' }),
  comic('bat408', 'Batman 408 (1987)', { series: 'Batman', issue: '408', year: '1987', publisher: 'DC', folder: 'DC / Batman' }),
  comic('ditf', 'Batman - A Death in the Family (1988) TPB', { series: 'Batman: A Death in the Family', year: '1988', publisher: 'DC', folder: 'DC / Batman' }),
  comic('bat641', 'Batman 641 (2005)', { series: 'Batman', issue: '641', year: '2005', publisher: 'DC', folder: 'DC / Batman / Under the Hood' }),
  ...CASES.map(c => c.comic),
], collections: [], progress: {}, favorites: [], readLater: [], bookmarks: [], retired: {}, panels: {}, settings: {} };
const index = buildLibraryIndex(library, { folderOf: c => c.metadata.folder || '' });

// Each request's usage, from a copy of the answer (the app reads the other as usual).
function recorder() {
  const requests = [], reading = [];
  const read = async (stream, request) => {
    const reader = stream.getReader(), decoder = new TextDecoder(); let buffer = '';
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const data = buffer.slice(0, cut).split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join(''); buffer = buffer.slice(cut + 2);
        let event; try { event = JSON.parse(data); } catch { continue; }
        if (event.type === 'message_start') Object.assign(request.usage, event.message?.usage || {});
        else if (event.type === 'message_delta') { for (const [k, v] of Object.entries(event.usage || {})) if (v != null) request.usage[k] = v; if (event.delta?.stop_reason) request.stop = event.delta.stop_reason; }
        else if (event.type === 'content_block_start') { const block = event.content_block || {}; request.blocks.push(block.name || block.type); if (/_tool_result$/.test(block.type || '')) request.results.push(block.content?.error_code || (Array.isArray(block.content) ? block.content.slice(0, 5).map(item => item.url) : block.content?.url || '')); }
      }
    }
  };
  return { requests, reading, async fetch(url, init) {
    const request = { usage: {}, blocks: [], results: [], started: Date.now() }; requests.push(request);
    const response = await fetch(url, init); request.status = response.status;
    if (!response.ok || !response.body) return response;
    if (!/event-stream/.test(response.headers.get('content-type') || '')) { const json = await response.clone().json().catch(() => null); request.usage = json?.usage || {}; request.stop = json?.stop_reason; request.ms = Date.now() - request.started; return response; }
    const [forApp, forUs] = response.body.tee();
    reading.push(read(forUs, request).catch(error => { request.readError = String(error?.message || error); }).then(() => { request.ms = Date.now() - request.started; }));
    return new Response(forApp, { status: response.status, headers: response.headers });
  } };
}
async function timed(job) {
  const log = recorder(), started = Date.now(); let result = null, error = null, statusAt = null, firstAt = null;
  try { result = await job(log, () => { statusAt ??= Date.now() - started; }, () => { firstAt ??= Date.now() - started; }); } catch (e) { error = { message: String(e?.message || e).slice(0, 300), type: e?.type, status: e?.status }; }
  const seconds = Math.round((Date.now() - started) / 100) / 10; await Promise.all(log.reading);
  return { result, error, seconds, searchingAt: statusAt, firstAt, cost: costOf(log.requests.map(r => r.usage), ASSISTANT_MODEL), requests: log.requests.map(({ started: _, ...rest }) => rest) };
}

const out = []; let spent = 0;
if (args.articles) {
  const { readArticle } = await import('../src/encyclopedia.js'), WIKI = { moira: 'Moira MacTaggert', winter: 'Bucky Barnes', gwen: 'Gwen Stacy', namor: 'Namor', jason: 'Jason Todd', guardians: 'Guardians of the Globe', genosha: 'Genosha', shanks: 'List of One Piece characters' };
  const OTHERS = { moira: ['Magneto (Erik Lehnsherr)', 'Professor X (Charles Xavier)'], winter: ['Captain America (Steve Rogers)', 'Nick Fury'], gwen: ['Spider-Man (Peter Parker)', 'Mary Jane Watson', 'Harry Osborn'], namor: ['Black Panther (T’Challa)', 'Mister Fantastic (Reed Richards)'], jason: ['Batman (Bruce Wayne)', 'Alfred Pennyworth', 'Joker'], guardians: ['Omni-Man', 'Invincible (Mark Grayson)'], genosha: ['Beast (Hank McCoy)', 'Cyclops (Scott Summers)', 'Magneto'], shanks: ['Monkey D. Luffy', 'Garp'] };
  for (const test of CASES) {
    const name = { name: test.name, who: test.name, kind: 'character', wiki: WIKI[test.id] }, context = { comic: test.comic, others: OTHERS[test.id] || [] }, words = articleWords(name, context);
    let at = Date.now(); const whole = WIKI[test.id] ? await readArticle(WIKI[test.id], { fetchImpl: wikiFetch }).catch(error => ({ text: 'ERROR ' + error.message })) : null, direct = Date.now() - at;
    at = Date.now(); const article = await articleFor({ name, ...words, ms: 120000, fetchImpl: wikiFetch }), took = Date.now() - at;
    at = Date.now(); const searched = await articleFor({ name: { ...name, wiki: '' }, ...words, ms: 120000, fetchImpl: wikiFetch }), search = Date.now() - at;
    out.push({ id: test.id, words, whole: { title: whole?.title, section: whole?.section, chars: whole?.text?.length || 0, ms: direct }, article: article && { ...article, ms: took }, searched: searched && { title: searched.title, chars: searched.text.length, ms: search } });
    console.log(`${test.id}: whole ${whole?.title || 'none'} ${whole?.text?.length || 0} chars ${direct} ms · cut ${article ? article.text.length : 0} chars · by searching: ${searched?.title || 'none'} ${search} ms`);
  }
  mkdirSync(here + 'results', { recursive: true }); writeFileSync(here + 'results/who.json', JSON.stringify(out, null, 1)); process.exit(0);
}
for (const test of CASES.filter(c => only.includes(c.id))) {
  if (spent >= budget) { console.log(`${test.id}: skipped (budget)`); continue; }
  const names = await timed(log => requestNames({ key, lines: test.lines, comicLine: comicLine(test.comic), ask: params => askWithImages({ ...params, fetchImpl: log.fetch }) }));
  spent += names.cost.total;
  const found = names.result ? namesAt(names.result, test.lines, test.touched) : [];
  const name = found.find(item => item.name.toLowerCase().includes(test.name.toLowerCase())) || { name: test.name, who: test.name, kind: 'character' };
  const context = { comic: test.comic, page: test.page, pageCount: test.pageCount, folder: test.comic.metadata.folder, lines: test.lines, touched: test.touched,
    others: names.result ? [...new Set([...Object.values(names.result.speakers), ...names.result.lines.flat()].map(item => item.who))] : [] };
  const article = await articleFor({ name, ...articleWords(name, context), ms: 120000, fetchImpl: wikiFetch }), read = { ms: wikiFetch.ms ?? 0, title: article?.title || null, url: article?.url || null, text: article?.text || '' };
  // (--effort medium: to compare how much it thinks.)
  const asking = log => params => askAssistant({ ...params, limits: { ...params.limits, ...(args.effort ? { effort: args.effort } : {}) }, fetchImpl: log.fetch });
  const card = await timed((log, onStatus, onPart) => requestCard({ key, name, context, article, language, onStatus, onPart, ask: asking(log) }));
  spent += card.cost.total;
  let more = null;
  if (card.result && withMore.includes(test.id)) {
    more = await timed((log, onStatus, onPart) => requestMore({ key, name, card: card.result, context, article, language, onStatus, onPart, ask: asking(log) }));
    if (more.result) more.result = placeStories(more.result, index, test.comic.id);
    spent += more.cost.total;
  }
  const said = [card.result, more?.result].filter(Boolean).map(value => JSON.stringify(value)).join('\n'), giveaway = test.giveaway && said.match(test.giveaway)?.[0];
  out.push({ id: test.id, comic: test.comic.metadata.title, asked: test.name, found, picked: name, names, article: read, card, more, giveaway: giveaway || null });
  console.log(`${test.id}: names ${names.error ? 'ERROR' : found.map(f => `${f.name}=${f.who}`).join(', ')} (${names.seconds}s) · article ${read.title ? `"${read.title}" ${read.text.length} chars` : 'none'} ${read.ms} ms · card ${card.error ? 'ERROR ' + card.error.message : 'ok'} first ${card.firstAt} ms, all ${card.seconds}s, ${card.cost.searches} search, US$ ${card.cost.total.toFixed(4)}${more ? ` · more ${more.error ? 'ERROR ' + more.error.message : 'ok'} first ${more.firstAt} ms, all ${more.seconds}s, ${more.cost.searches} search, US$ ${more.cost.total.toFixed(4)}` : ''}${giveaway ? ` · POSSIBLE GIVEAWAY: ${giveaway}` : ''} (total US$ ${spent.toFixed(3)})`);
}
mkdirSync(here + 'results', { recursive: true });
writeFileSync(here + 'results/who.json', JSON.stringify({ model: ASSISTANT_MODEL, language, version: readFileSync(new URL('../src/index.html', import.meta.url), 'utf8').match(/IPAD · ([0-9.]+)/)?.[1] || '', totalCost: Math.round(spent * 10000) / 10000, cases: out }, null, 1));
console.log(`Done: ${out.length} names, US$ ${spent.toFixed(3)}.`);

// "Who is this?" (optional, off at first). Press and hold a balloon, and the
// names in it show under its translation; a tap on one opens a short card: who
// or what it is, its origin, and what happened in EARLIER stories that made it
// matter in the one being read. Never what happens in the comic being read, nor
// anything after it. "More" adds the story before, others it appears in and its
// first appearance, with the ones in the library ready to open. The assistant's
// AI (the reader's own key) does it, checking in the assistant's sources; each
// name is asked once per comic and kept on this device.
import { askAssistant, askWithImages, libraryTools } from './assistant.js';

export const WHO_VERSION = 1;
export const WHO_KINDS = Object.freeze(['character', 'team', 'place', 'object', 'event', 'other']);
const LANGUAGE_NAME = { 'pt-BR': 'português do Brasil', es: 'espanhol', en: 'inglês (English)' };
const KIND_NAME = { character: 'personagem', team: 'equipe ou organização', place: 'lugar', object: 'objeto', event: 'saga ou acontecimento', other: 'outra coisa' };
const clean = (value, max = 200) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const prose = (value, max) => clean(String(value ?? '').replace(/\[([^\[\]]*)\]\(https?:\/\/[^)]*\)/g, '$1').replace(/\[\[c\d+\]\]/g, '').replace(/\*\*|__|`/g, ''), max);
/** Letters and digits only, without accents or case: to compare names. */
export const foldName = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// ---- The names on a page ---------------------------------------------------------

export function namesPrompt() {
  return [
    'You find the names in the balloons of a comic book page, for a reader who may not know who or what they are.',
    'You get the comic and the numbered lines of the page: who says each one, and its words.',
    'Reply with JSON only (no other text, no code fence), in this shape:',
    '{"names":[{"line":1,"name":"Chuck","who":"Professor X (Charles Xavier)","kind":"character"}],"speakers":[{"name":"Cyclops","who":"Cyclops (Scott Summers)","kind":"character"}]}',
    'names: the names mentioned in each line.',
    '- name: as it is written in the line, in normal case, without the possessive ’s.',
    '- who: who or what it is, by the name it is best known by in this comic’s universe, with the real name or code name in brackets when there is one. Nicknames, surnames and first names count ("Chuck", "Summers", "Hank"). When you are not sure, repeat the name as written: never guess.',
    `- kind: one of ${WHO_KINDS.join(', ')}.`,
    '- Include characters, teams and organisations, fictional places and planets, named objects, weapons and powers, and past stories or events called by their name.',
    '- Leave out common words, forms of address without a name (sir, doctor, mom), exclamations (God, Jeez), brands, real cities and countries, days and months.',
    '- Each name once per line, at most 6 per line.',
    'speakers: only the people speaking on this page who have a name (Cyclops; not "old man", "soldier" or "narrator"), with name spelled exactly as given.',
    'No names at all: {"names":[],"speakers":[]}.',
  ].join('\n');
}

const spoken = line => line && line.kind !== 'sfx' && line.kind !== 'scene' && String(line.text || '').trim();
const saysWho = line => (line.kind === 'caption' && (!line.speaker || /^narrator$/i.test(line.speaker)) ? 'narrator' : clean(line.speaker, 80) || 'someone');

export function namesRequest(lines, comicLine = '') {
  return `Comic: ${comicLine || 'unknown'}\nLines:\n${lines.map((line, index) => (spoken(line) ? `${index + 1}. ${saysWho(line)}: "${clean(line.text, 600)}"` : '')).filter(Boolean).join('\n')}`;
}

/** The AI's names, checked: each must really be in its line. `lines[i]` = the names in line i. */
export function parseNames(reply, lines) {
  const text = String(reply || ''), start = text.indexOf('{'), end = text.lastIndexOf('}');
  let data = null;
  if (start >= 0 && end > start) { try { data = JSON.parse(text.slice(start, end + 1)); } catch { data = null; } }
  if (!data || typeof data !== 'object' || (!Array.isArray(data.names) && !Array.isArray(data.speakers))) throw Object.assign(new Error('The AI did not list the names of this page.'), { type: 'empty_answer' });
  const kindOf = value => (WHO_KINDS.includes(value) ? value : 'other');
  const perLine = lines.map(() => []);
  for (const item of Array.isArray(data.names) ? data.names.slice(0, 300) : []) {
    const at = Number(item?.line) - 1, name = clean(item?.name, 60), folded = foldName(name);
    if (!Number.isInteger(at) || !lines[at] || !folded || !spoken(lines[at])) continue;
    if (!` ${foldName(lines[at].text)} `.includes(` ${folded} `) && !foldName(lines[at].text).replace(/ /g, '').includes(folded.replace(/ /g, ''))) continue;
    if (perLine[at].length >= 6 || perLine[at].some(other => foldName(other.name) === folded)) continue;
    perLine[at].push({ name, who: clean(item.who, 90) || name, kind: kindOf(item.kind) });
  }
  const speakers = {};
  for (const item of Array.isArray(data.speakers) ? data.speakers.slice(0, 60) : []) {
    const name = clean(item?.name, 80), folded = foldName(name);
    if (!folded || !lines.some(line => spoken(line) && foldName(line.speaker) === folded) || /^(narrator|narrador|someone|unknown)$/i.test(name)) continue;
    speakers[folded] = { name, who: clean(item.who, 90) || name, kind: kindOf(item.kind) };
  }
  return { v: WHO_VERSION, lines: perLine, speakers };
}

/** Asks for the names of a page already read (its words only, no picture: a fraction of a cent). */
export async function requestNames({ key, lines = [], comicLine = '', signal, ask = askWithImages }) {
  if (!key) throw Object.assign(new Error('No AI key.'), { type: 'no_key' });
  if (!lines.some(spoken)) return { v: WHO_VERSION, lines: lines.map(() => []), speakers: {} };
  return parseNames(await ask({ key, system: namesPrompt(), text: namesRequest(lines, comicLine), images: [], maxTokens: 3000, signal }), lines);
}

/** The names of the balloon under the finger: those mentioned in it, then who speaks. */
export function namesAt(names, lines, indexes) {
  const out = [];
  const add = (item, extra = {}) => {
    const known = out.find(other => foldName(other.who) === foldName(item.who) || foldName(other.name) === foldName(item.name));
    if (known) Object.assign(known, extra); else out.push({ ...item, ...extra });
  };
  for (const index of indexes) for (const item of names?.lines?.[index] || []) add(item);
  for (const index of indexes) { const speaker = names?.speakers?.[foldName(lines?.[index]?.speaker)]; if (speaker) add(speaker, { speaking: true }); }
  return out.slice(0, 8);
}

// ---- The card --------------------------------------------------------------------

const NO_SPOILERS = `Sem spoiler — a regra mais importante:
- Não conte o papel dele na história que o leitor está lendo, nem nada do que acontece nela: isso ele descobre lendo. A ficha para no ponto em que essa história começa.
- Não conte nada do que vem depois dela: mortes, voltas, traições, casamentos, mudanças de lado, identidades reveladas.
- Se algo sobre ele só é revelado nesta história ou depois dela (quem ele é de verdade, quem está por trás de alguma coisa), não conte e nem dê a entender que existe um segredo.`;

export function cardPrompt(language = 'en') {
  return `Você escreve a ficha curta de um nome que o leitor encontrou num balão do quadrinho que está lendo, no app CloudPanels. Ele segurou o dedo no balão porque não conhece, ou não lembra, quem é ou o que é. Pode ser de qualquer quadrinho do mundo: americano, mangá, franco-belga, brasileiro.

A ficha (chame show_card uma vez só, com tudo; não escreva mais nada):
- name: o nome mais conhecido, com o nome verdadeiro ou o codinome entre parênteses quando houver.
- role: em poucas palavras, o que ele é e de onde, como "Vilão dos X-Men" ou "Cidade do Batman".
- who: um resumo de quem ele é: o que faz, os poderes ou habilidades e de que lado está. De 2 a 4 frases curtas.
- origin: a história de origem: de onde veio e como virou quem é. De 1 a 3 frases curtas.
- sofar: o que aconteceu com ele nas histórias ANTERIORES e fez ele ter importância na história que o leitor está lendo. Escolha as histórias que se ligam a esta, da mais antiga para a mais nova, e cite cada uma pelo nome, com a revista, os números e o ano, como "em Uncanny X-Men #141–142 (1981)". De 2 a 5 frases curtas.
- relations: o que ele já viveu, nas histórias anteriores, com quem fala no balão e com os outros personagens desta página: até 3, primeiro quem fala no balão. with = o nome dessa pessoa; text = uma frase curta. Se nunca se encontraram antes, deixe essa pessoa de fora.

${NO_SPOILERS}

Precisão:
- Primeiro descubra de quem se trata. O mesmo nome pode ser de personagens diferentes em universos, épocas e versões diferentes: use a revista, o ano, quem fala e as outras falas. A versão certa é a do universo desta revista (a linha principal, Ultimate, Absolute, um Elseworlds…).
- Junte o que você sabe com a pesquisa: confirme com web_search a origem e as histórias que vai citar (revista, números e ano) antes de chamar show_card; se o resultado não mostrar com clareza, leia uma página com web_fetch. Uma ou duas pesquisas bastam.
- Quem decide é você, com convicção. Nunca invente nomes, números, anos ou parentescos: o que não der para confirmar fica de fora, em vez de aparecer com dúvida.
- Se ele estreia nesta história ou só existe nela, diga isso em who com firmeza, só com o que se sabe antes de ler, e deixe origin, sofar e relations vazios.
- Equipe, lugar, objeto ou saga: a mesma ficha, adaptada (origin = como surgiu; sofar = o que já aconteceu ali, com aquilo ou naquela saga; relations = a ligação de quem fala com aquilo).

Como escrever:
- Em ${LANGUAGE_NAME[language] || LANGUAGE_NAME.en}, com frases curtas e palavras simples, como um amigo que entende muito de quadrinhos. Sem markdown, sem links e sem falar das fontes.
- Personagens pelos nomes que os leitores desse idioma conhecem; títulos das revistas no original.`;
}

const CARD_TOOL = { name: 'show_card', description: 'Mostra a ficha ao leitor. Chame uma vez só, com tudo.',
  input_schema: { type: 'object', properties: {
    name: { type: 'string', description: 'O nome mais conhecido (nome verdadeiro ou codinome entre parênteses).' },
    role: { type: 'string', description: 'O que ele é e de onde, em poucas palavras.' },
    who: { type: 'string', description: 'Resumo de quem ele é. Até 420 caracteres.' },
    origin: { type: 'string', description: 'A história de origem. Até 360 caracteres. Vazio se estreia nesta história.' },
    sofar: { type: 'string', description: 'O que aconteceu nas histórias anteriores e fez ele importar nesta, com o nome de cada uma. Até 620 caracteres. Nada desta história nem do que vem depois.' },
    relations: { type: 'array', description: 'O que já viveu com quem está nesta página, nas histórias anteriores (até 3).', items: { type: 'object', properties: { with: { type: 'string' }, text: { type: 'string', description: 'Uma frase curta.' } }, required: ['with', 'text'] } },
  }, required: ['name', 'who'] } };

/** A checked card, or null without the essentials. */
export function cleanCard(input) {
  const name = prose(input?.name, 90), who = prose(input?.who, 700);
  if (!name || !who) return null;
  const relations = [];
  for (const item of Array.isArray(input.relations) ? input.relations : []) {
    const whom = prose(item?.with, 60), text = prose(item?.text, 320);
    if (whom && text && relations.length < 3 && !relations.some(other => foldName(other.with) === foldName(whom))) relations.push({ with: whom, text });
  }
  return { v: WHO_VERSION, name, role: prose(input.role, 80), who, origin: prose(input.origin, 600), sofar: prose(input.sofar, 1000), relations };
}

/** "Uncanny X-Men 221 (1987) — série Uncanny X-Men, nº 221, 1987, Marvel" */
export function comicLine(comic) {
  const meta = comic?.metadata || {}, title = clean(meta.title || comic?.name, 160).replace(/\.[a-z0-9]{2,4}$/i, '');
  const facts = [meta.series && clean(meta.series, 100) !== title ? `série ${clean(meta.series, 100)}` : '', meta.volume ? `volume ${clean(meta.volume, 20)}` : '', meta.issue ? `nº ${clean(meta.issue, 20)}` : '', meta.year ? clean(meta.year, 10) : '', clean(meta.publisher, 60)].filter(Boolean);
  const file = clean(comic?.name, 200);
  return `${title}${facts.length ? ` — ${facts.join(', ')}` : ''}${file && file.replace(/\.[a-z0-9]{2,4}$/i, '') !== title ? ` (arquivo: ${file})` : ''}`;
}

const linesText = (lines, marked = new Set()) => lines.map((line, index) => (spoken(line) ? `${marked.has(index) ? '► ' : '  '}${saysWho(line)}: "${clean(line.text, 400)}"` : '')).filter(Boolean).slice(0, 60).join('\n');

/**
 * What the AI is told: the comic and the place in it, how it is being read,
 * what was said around the balloon, and the name. `context` = { comic, page,
 * pageCount, folder, part, collection, before (earlier pages' lines), lines, touched }.
 */
export function cardRequest(name, context = {}) {
  const { comic, page, pageCount, folder, part, collection, before = [], lines = [], touched = [] } = context, marked = new Set(touched), out = [];
  out.push(`Revista que ele está lendo: ${comicLine(comic)}${folder ? ` — pasta: ${clean(folder, 200)}` : ''}`);
  if (page) out.push(`Página ${page}${pageCount ? ` de ${pageCount}` : ''}.`);
  if (part?.label) out.push(`Neste volume, ele está em: ${clean(part.label, 80)} (a história que ele está lendo é essa).`);
  if (collection?.name) out.push(`Está lendo pela coleção "${clean(collection.name, 120)}"${collection.position ? ` (${collection.position}ª de ${collection.total})` : ''}${collection.before?.length ? `; antes desta vieram: ${collection.before.map(title => clean(title, 100)).join('; ')}` : ''}.`);
  for (const earlier of before) { const said = linesText(earlier.lines || []); if (said) out.push('', `O que foi dito na página ${earlier.page}:`, said); }
  const said = linesText(lines, marked);
  if (said) out.push('', 'O que é dito nesta página (► = o balão que ele tocou):', said);
  const guess = name.who && foldName(name.who) !== foldName(name.name) ? ` — deve ser ${clean(name.who, 90)}` : '';
  out.push('', `Nome que ele quer conhecer: "${clean(name.name, 80)}"${guess} (${KIND_NAME[name.kind] || KIND_NAME.other}${name.speaking ? '; é quem está falando no balão' : ''}).`);
  return out.join('\n');
}

async function withTool(tool, take, request) {
  let result = null;
  const tools = { ...request.tools, [tool.name]: { definition: tool, final: () => Boolean(result), run(input) { result = take(input) || result; return result ? 'Pronto.' : `Faltaram dados: chame ${tool.name} de novo, completo.`; } } };
  await request.ask({ ...request, tools });
  // (A plain text answer instead of the card: asked once more by whoever called.)
  if (!result) throw Object.assign(new Error('The AI sent no card.'), { type: 'empty_answer' });
  return result;
}

/** The card for one name. `onStatus('searching')` while the web is looked up. */
export function requestCard({ key, name, context, language = 'en', web = true, signal, onStatus, ask = askAssistant }) {
  if (!key) return Promise.reject(Object.assign(new Error('No AI key.'), { type: 'no_key' }));
  return withTool(CARD_TOOL, cleanCard, { ask, key, web, signal, tools: {}, system: cardPrompt(language), limits: { searches: 2, pages: 1, pageTokens: 9000, answerTokens: 5000, rounds: 6 },
    messages: [{ role: 'user', text: `${cardRequest(name, context)}\n\nEscreva a ficha dele.` }], onText: (value, info) => { if (info?.searching) onStatus?.('searching'); } });
}

// ---- More: the other stories -----------------------------------------------------

export function morePrompt(language = 'en') {
  return `Você completa a ficha de um nome que o leitor encontrou num balão do quadrinho que está lendo, no app CloudPanels: agora com as histórias em que ele aparece.

O que mandar (chame show_more uma vez só, com tudo; não escreva mais nada):
- before: a história logo antes da que o leitor está lendo em que ele teve uma participação importante, a mais recente que ajude a entender por que ele importa agora. title, year e note (uma frase curta: o que aconteceu com ele ali).
- stories: de 3 a 6 outras histórias importantes em que ele aparece, da mais antiga para a mais nova, sem repetir a de before, a primeira aparição nem a que ele está lendo. when = before (publicada antes da que ele está lendo) ou after (publicada depois). Nas anteriores, note com uma frase curta. Nas que vêm depois, só title e year, sem note; deixe de fora as que o próprio título já conte o que acontece.
- first: a primeira aparição dele: title = a revista e o número; date = mês e ano de capa; note = só se houve antes uma aparição rápida (cameo), dizendo qual foi.
- sources: até 3 páginas que confirmaram os dados (título e endereço).
- title sempre como no original, com a revista e os números, como "Uncanny X-Men #210–213: Mutant Massacre".

${NO_SPOILERS}

Precisão:
- Confirme com web_search a primeira aparição e as revistas, números e anos que vai citar; se o resultado não mostrar com clareza, leia uma página com web_fetch. Duas ou três pesquisas bastam.
- Quem decide é você, com convicção. Nunca invente: o que não der para confirmar fica de fora.

A biblioteca dele:
- Antes de chamar show_more, procure nela, com search_library, cada história que vai citar (before, stories e first), fazendo todas as buscas de uma vez, na mesma resposta. Busque pela série e o número e, quando for o caso, pelo nome da saga: a história pode estar num encadernado.
- Em ref, ponha o código da revista que é aquela edição (mesma série, mesmo volume, mesmo número) ou do encadernado que a traz. Se ele não tem, ou se você não tem certeza de que é a mesma, deixe ref vazio.

Como escrever: em ${LANGUAGE_NAME[language] || LANGUAGE_NAME.en}, com frases curtas e palavras simples. Sem markdown.`;
}

const STORY = { title: { type: 'string', description: 'A história, com a revista e os números, como no original.' }, year: { type: 'string', description: 'O ano.' }, ref: { type: 'string', description: 'Código da revista na biblioteca dele, como c12. Vazio se ele não tem.' } };
const MORE_TOOL = { name: 'show_more', description: 'Mostra ao leitor as outras histórias. Chame uma vez só, com tudo.',
  input_schema: { type: 'object', properties: {
    before: { type: 'object', description: 'A história importante mais recente antes da que ele está lendo.', properties: { ...STORY, note: { type: 'string', description: 'Uma frase curta.' } }, required: ['title'] },
    stories: { type: 'array', description: 'Outras histórias importantes, em ordem.', items: { type: 'object', properties: { ...STORY, when: { type: 'string', enum: ['before', 'after'] }, note: { type: 'string', description: 'Uma frase curta; só nas anteriores.' } }, required: ['title', 'when'] } },
    first: { type: 'object', description: 'A primeira aparição.', properties: { title: STORY.title, date: { type: 'string', description: 'Mês e ano de capa.' }, note: { type: 'string' }, ref: STORY.ref }, required: ['title'] },
    sources: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, url: { type: 'string' } }, required: ['url'] } },
  }, required: ['stories'] } };

/** The other stories, checked; `byRef` gives the library's comics by their code. Null with nothing in it. */
export function cleanMore(input, { byRef = new Map(), readingId = '' } = {}) {
  const comicOf = ref => { const id = byRef.get(String(ref ?? '').replace(/[[\]\s]/g, '').toLowerCase()); return id && id !== readingId ? id : ''; };
  const story = (raw, extra = {}) => {
    const title = prose(raw?.title, 160); if (!title) return null;
    const comicId = comicOf(raw.ref), year = clean(raw.year, 12).match(/\d{4}(?:\s*[–-]\s*\d{2,4})?/)?.[0] || '';
    return { title, ...(year && !title.includes(year) ? { year } : {}), ...(comicId ? { comicId } : {}), ...extra };
  };
  const noted = (raw, max = 260) => { const note = prose(raw?.note, max); return note ? { note } : {}; };
  const before = story(input?.before, noted(input?.before));
  const stories = [], seen = new Set(before ? [foldName(before.title)] : []);
  for (const raw of Array.isArray(input?.stories) ? input.stories : []) {
    // (What comes after the comic being read: only its title and year, whatever was sent.)
    const after = raw?.when === 'after', item = story(raw, { when: after ? 'after' : 'before', ...(after ? {} : noted(raw)) });
    if (!item || seen.has(foldName(item.title)) || stories.length >= 6) continue;
    seen.add(foldName(item.title)); stories.push(item);
  }
  const first = story(input?.first, { ...(prose(input?.first?.date, 40) ? { date: prose(input.first.date, 40) } : {}), ...noted(input?.first) });
  if (first) delete first.year;
  const sources = [];
  for (const raw of Array.isArray(input?.sources) ? input.sources : []) {
    let url; try { url = new URL(String(raw?.url || '')); } catch { continue; }
    if (url.protocol !== 'https:' || sources.length >= 3 || sources.some(other => other.url === url.href)) continue;
    sources.push({ title: prose(raw.title, 60) || url.hostname.replace(/^www\./, ''), url: url.href });
  }
  return before || stories.length || first ? { v: WHO_VERSION, before, stories, first, sources } : null;
}

/** The other stories of a card. `index` = the library (assistant.js buildLibraryIndex). */
export function requestMore({ key, name, card, context, index, language = 'en', web = true, signal, onStatus, ask = askAssistant }) {
  if (!key) return Promise.reject(Object.assign(new Error('No AI key.'), { type: 'no_key' }));
  const tools = index ? { search_library: libraryTools(index).search_library } : {};
  const told = [`Ficha que ele já leu: ${card.name}${card.role ? ` — ${card.role}` : ''}. ${card.who}`, card.sofar ? `Até aqui: ${card.sofar}` : ''].filter(Boolean).join('\n');
  return withTool(MORE_TOOL, input => cleanMore(input, { byRef: index?.byRef, readingId: context?.comic?.id }), { ask, key, web, signal, tools, system: morePrompt(language), limits: { searches: 3, pages: 2, pageTokens: 9000, answerTokens: 5000, rounds: 8 },
    messages: [{ role: 'user', text: `${cardRequest(name, context)}\n\n${told}\n\nMande as outras histórias dele.` }], onText: (value, info) => { if (info?.searching) onStatus?.('searching'); else if (info?.library) onStatus?.('library'); } });
}

// ---- Kept on this device, and handed to the assistant ------------------------------

/**
 * Where a card is kept: the comic, the name and the language. A big volume is
 * many stories, so there also the place in it: the issue (when the volume's map
 * is known) or a stretch of pages.
 */
export function whoKey({ comic, name, language = 'en', part = null, page = 0, pageCount = 0 }) {
  if (!comic || typeof comic.id !== 'string' || !comic.id || comic.id.length > 240) return null;
  const folded = foldName(name?.who || name?.name); if (!folded) return null;
  const place = part?.start ? `p${part.start}` : pageCount >= 80 && page > 0 ? `~${Math.floor((page - 1) / 24)}` : '';
  return JSON.stringify(['who-v1', String(comic.source || ''), comic.id, place, folded, language]);
}

/** The relations with the one who speaks in the balloon first. */
export function relationsFor(card, speaker = '') {
  const wanted = foldName(speaker), near = item => { const name = foldName(item.with); return wanted && (name === wanted || ` ${name} `.includes(` ${wanted} `) || ` ${wanted} `.includes(` ${name} `)); };
  const list = Array.isArray(card?.relations) ? card.relations : [];
  return [...list.filter(near), ...list.filter(item => !near(item))];
}

/** The card as a question and answer, for the assistant to go on from ("Ask more"). */
export function cardAsChat(card, more, { comic, page, words }) {
  const where = clean(comic?.metadata?.title || comic?.name, 160).replace(/\.[a-z0-9]{2,4}$/i, '');
  const parts = [`**${card.name}**${card.role ? ` — ${card.role}` : ''}`, card.who];
  if (card.origin) parts.push(`**${words.origin}:** ${card.origin}`);
  if (card.sofar) parts.push(`**${words.sofar}:** ${card.sofar}`);
  if (card.relations?.length) parts.push(`**${words.relation}:** ${card.relations.map(item => `${item.with}: ${item.text}`).join(' ')}`);
  if (more?.before) parts.push(`**${words.before}:** ${more.before.title}${more.before.year ? ` (${more.before.year})` : ''}`);
  if (more?.stories?.length) parts.push(`**${words.also}:** ${more.stories.map(item => `${item.title}${item.year ? ` (${item.year})` : ''}`).join('; ')}`);
  if (more?.first) parts.push(`**${words.first}:** ${more.first.title}${more.first.date ? ` (${more.first.date})` : ''}`);
  return { question: words.chatQuestion(card.name, where, page), answer: parts.join('\n\n') };
}

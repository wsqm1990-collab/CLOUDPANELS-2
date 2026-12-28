// "Who is this?" (optional, off at first). Press and hold a balloon, and the
// names in it show under its translation; a tap on one opens a short card: who
// or what it is, its origin, and what happened in EARLIER stories that made it
// matter in the one being read. Never what happens in the comic being read, nor
// anything after it. "More" adds the story before, others it appears in and its
// first appearance, with the ones in the library ready to open. The assistant's
// AI (the reader's own key) does it, from what Wikipedia says of the name (read
// here, encyclopedia.js): who it is at once, and how it got to this comic a
// moment later, both shown while they are being written; "More" is checked on the
// web. Each name is asked once per comic and kept on this device.
import { askAssistant, askWithImages } from './assistant.js';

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
    '{"names":[{"line":1,"name":"Chuck","who":"Professor X (Charles Xavier)","kind":"character","wiki":"Professor X"}],"speakers":[{"name":"Cyclops","who":"Cyclops (Scott Summers)","kind":"character","wiki":"Cyclops (Marvel Comics)"}]}',
    'names: the names mentioned in each line.',
    '- name: as it is written in the line, in normal case, without the possessive ’s.',
    '- who: who or what it is, by the name it is best known by in this comic’s universe, with the real name or code name in brackets when the reader can already know it. Nicknames, surnames and first names count ("Chuck", "Summers", "Hank"). When you are not sure, repeat the name as written: never guess.',
    '- The reader is in the middle of this comic: when who someone really is, or another name of theirs, only comes out in this comic or in a later one, who is just the name as written, with no hint, and add "secret":true to it. Only then.',
    `- kind: one of ${WHO_KINDS.join(', ')}.`,
    '- wiki: the title of the English Wikipedia article about it: its own ("Gwen Stacy"), or the list it is in ("List of One Piece characters"). The reader does not see it, so here any name may be used. Empty when you do not know of one.',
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
  const text = String(reply || ''); let data = null;
  // (Sometimes it thinks again and writes the list a second time, or adds a word after it: the last list counts.)
  for (const { index } of [...text.matchAll(/\{\s*"(?:names|speakers)"\s*:/g)].reverse()) {
    const list = text.slice(index);
    for (let end = list.lastIndexOf('}'), tries = 0; end > 0 && tries < 6 && !data; end = list.lastIndexOf('}', end - 1), tries++) { const read = partialJson(list.slice(0, end + 1)); if (Array.isArray(read?.names) || Array.isArray(read?.speakers)) data = read; }
    if (data) break;
  }
  if (!data) throw Object.assign(new Error('The AI did not list the names of this page.'), { type: 'empty_answer' });
  const kindOf = value => (WHO_KINDS.includes(value) ? value : 'other'), wikiOf = item => { const wiki = clean(item.wiki, 120); return { ...(wiki ? { wiki } : {}), ...(item.secret === true ? { secret: true } : {}) }; };
  const perLine = lines.map(() => []);
  for (const item of Array.isArray(data.names) ? data.names.slice(0, 300) : []) {
    const at = Number(item?.line) - 1, name = clean(item?.name, 60), folded = foldName(name);
    if (!Number.isInteger(at) || !lines[at] || !folded || !spoken(lines[at])) continue;
    if (!` ${foldName(lines[at].text)} `.includes(` ${folded} `) && !foldName(lines[at].text).replace(/ /g, '').includes(folded.replace(/ /g, ''))) continue;
    if (perLine[at].length >= 6 || perLine[at].some(other => foldName(other.name) === folded)) continue;
    perLine[at].push({ name, who: clean(item.who, 90) || name, kind: kindOf(item.kind), ...wikiOf(item) });
  }
  const speakers = {};
  for (const item of Array.isArray(data.speakers) ? data.speakers.slice(0, 60) : []) {
    const name = clean(item?.name, 80), folded = foldName(name);
    if (!folded || !lines.some(line => spoken(line) && foldName(line.speaker) === folded) || /^(narrator|narrador|someone|unknown)$/i.test(name)) continue;
    speakers[folded] = { name, who: clean(item.who, 90) || name, kind: kindOf(item.kind), ...wikiOf(item) };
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

/** Everyone and everything named on the page, first those of the balloon touched (who speaks, then who is mentioned). */
export function peopleOn(names, lines, touched = []) {
  const out = [], add = item => { if (item && !out.some(other => foldName(other.who) === foldName(item.who))) out.push({ name: item.name, who: item.who, ...(item.wiki ? { wiki: item.wiki } : {}) }); };
  const speaker = index => names?.speakers?.[foldName(lines?.[index]?.speaker)], all = (lines || []).map((_, index) => index);
  for (const indexes of [touched, all]) { indexes.forEach(index => add(speaker(index))); indexes.forEach(index => (names?.lines?.[index] || []).forEach(add)); }
  return out;
}

// ---- The card --------------------------------------------------------------------

const NO_SPOILERS = `Sem spoiler — a regra mais importante:
- A história que ele está lendo é a desta edição (num volume, a da parte em que ele está). O que saiu antes dela, mesmo na mesma saga, ele já pode saber.
- Não conte o papel dele na história que o leitor está lendo, nem nada do que acontece nela: isso ele descobre lendo. A ficha para no ponto em que essa história começa e nem fala desta edição.
- Não conte nada do que vem depois dela: mortes, voltas, traições, casamentos, mudanças de lado, identidades reveladas.
- Se algo sobre ele só é revelado nesta história ou depois dela (quem ele é de verdade, o que ele esconde, quem está por trás de alguma coisa), não conte e nem dê a entender que existe um segredo.
- O que se sabia dele até ali, conte como fato. Nada de "parecia", "era visto como", "todos achavam que", "supostamente" ou "até então", em idioma nenhum ("seemed", "was believed to be", "supposedly"): essas palavras fazem o leitor desconfiar do que vem.`;

const WHAT_FOR = 'de um nome que o leitor encontrou num balão do quadrinho que está lendo, no app CloudPanels. Ele segurou o dedo no balão porque não conhece, ou não lembra, quem é ou o que é, e está parado no meio da leitura esperando a resposta. Pode ser de qualquer quadrinho do mundo: americano, mangá, franco-belga, brasileiro.';
const FIELDS = {
  start: `- name: o nome pelo qual ele é mais conhecido até aqui, com o nome verdadeiro ou o codinome entre parênteses. Nunca um nome ou uma identidade que só aparece nesta história ou depois dela.
- role: em poucas palavras, o que ele é e de onde, como "Vilão dos X-Men" ou "Cidade do Batman".
- who: um resumo de quem ele é: o que faz, os poderes ou habilidades e de que lado está. De 2 a 4 frases curtas.
- origin: a história de origem dele: de onde veio e como virou quem é. De 1 a 3 frases curtas.
Só o que acontece dentro da história: nada de bastidores (quem o criou, em que revista estreou, por que o autor o fez assim, em quem foi inspirado, o que os leitores acharam).`,
  past: `- sofar: o que aconteceu com ele nas histórias ANTERIORES e fez ele ter importância na história que o leitor está lendo. Primeiro entenda o balão que ele tocou, e conte o que explica por que falam dele, e desse jeito. Só as histórias que se ligam a esta, da mais antiga para a mais nova, até a última antes desta edição; cite pelo nome e pelo ano as que você sabe com certeza, como "em Mutant Massacre (1986)". Termine com a situação dele logo antes desta edição, como um fato: de que lado, onde, vivo, morto ou sumido. De 2 a 5 frases curtas.
- relations: o que ele já viveu, nas histórias anteriores, com quem fala no balão e com os outros personagens desta página: até 3, primeiro quem fala no balão. with = o nome dessa pessoa; text = uma frase curta. Se nunca se encontraram antes, deixe essa pessoa de fora.
Antes de escrever, decida em before: ele já apareceu em histórias anteriores a esta edição? Se não, sofar e relations ficam vazios, sem explicar isso.`,
};
const SAME_NAME = '- Primeiro descubra de quem se trata. O mesmo nome pode ser de personagens diferentes em universos, épocas e versões diferentes: use a revista, o ano, quem fala e as outras falas. A versão certa é a do universo desta revista (a linha principal, Ultimate, Absolute, um Elseworlds…).';
const SURE = `- Revista, número e ano de cada acontecimento: só como estão nos trechos da Wikipédia, ou quando é um marco que qualquer fã sabe de cor. Quando o trecho conta o fato sem dizer em que revista ou ano foi, conte o fato do mesmo jeito, sem revista, sem número e sem ano. Um número ou um ano errado é pior do que nenhum.
- Quem decide é você, com convicção. Nunca invente nomes, números, anos ou parentescos: o que não souber com certeza fica de fora, em vez de aparecer com dúvida. Nunca escreva na ficha que algo ficou de fora, nem por quê.`;
const howToWrite = language => `Como escrever:
- Todos os campos em ${LANGUAGE_NAME[language] || LANGUAGE_NAME.en}, com frases curtas e palavras simples, como um amigo que entende muito de quadrinhos. Sem markdown, sem links e sem falar das fontes.
- Personagens pelos nomes que os leitores desse idioma conhecem; títulos das revistas no original.`;

/** The start of a card, from the article: who it is and where it comes from. */
export function startPrompt(language = 'en') {
  return `Você escreve o começo da ficha curta ${WHAT_FOR}

O que mandar (chame show_who uma vez só, com tudo; não escreva mais nada):
${FIELDS.start}
(O que aconteceu com ele nas histórias anteriores vai em outra parte da ficha, que não é sua.)

${NO_SPOILERS}

Precisão:
${SAME_NAME}
- Escreva a partir do artigo da Wikipédia que vem junto, conferindo nele cada detalhe (um lado, um número ou um nome trocado estraga a ficha). O que não está no artigo só entra se você tem certeza absoluta. Ele conta a vida inteira do personagem, também o que vem depois da história que o leitor está lendo: pare antes dela.
${SURE}
- Equipe, lugar, objeto ou saga: a mesma ficha, adaptada (origin = como surgiu).

${howToWrite(language)}`;
}

/** The other part, written at the same time: how it got to the comic being read. */
export function pastPrompt(language = 'en') {
  return `Você escreve uma parte da ficha curta ${WHAT_FOR}
A sua parte é: como ele chegou até a história que o leitor está lendo. (Quem ele é e a origem vão em outra parte da ficha: não repita.)

O que mandar (chame show_past uma vez só, com tudo; não escreva mais nada):
${FIELDS.past}

${NO_SPOILERS}

Precisão:
${SAME_NAME}
- Pense bem antes de escrever. O que o balão está dizendo dele? Que histórias anteriores explicam isso, e qual foi a última antes desta edição? De que números e anos você tem certeza?
- Junte o que você sabe de quadrinhos com os trechos da Wikipédia que vêm junto. Eles contam também o que vem depois da história que o leitor está lendo: pare antes dela. Se nem eles nem o que você sabe com certeza explicarem o que o balão diz dele, faça uma pesquisa com web_search antes de chamar show_past.
${SURE}
- Não repita nem explique o que está escrito na página: isso ele já leu.
- Equipe, lugar, objeto ou saga: o mesmo, adaptado (sofar = o que já aconteceu ali, com aquilo ou naquela saga; relations = a ligação de quem fala com aquilo).

${howToWrite(language)}`;
}

/** The whole card in one go, for a name Wikipedia has nothing on: looked up on the web first. */
export function cardPrompt(language = 'en') {
  return `Você escreve a ficha curta ${WHAT_FOR}

A ficha (chame show_card uma vez só, com tudo; não escreva mais nada):
${FIELDS.start}
${FIELDS.past}

${NO_SPOILERS}

Precisão:
${SAME_NAME}
- Faça uma pesquisa com web_search antes de chamar show_card, e escreva a partir do que ela mostrar.
${SURE}
- Se ele estreia nesta história ou só existe nela, diga isso em who com firmeza e deixe origin, sofar e relations vazios. Não repita o que está escrito na página: isso ele já leu.
- Equipe, lugar, objeto ou saga: a mesma ficha, adaptada (origin = como surgiu; sofar = o que já aconteceu ali, com aquilo ou naquela saga; relations = a ligação de quem fala com aquilo).

${howToWrite(language)}`;
}

// (Written straight to the screen: their words come as the AI writes them.)
const START = {
  name: { type: 'string', description: 'O nome mais conhecido (nome verdadeiro ou codinome entre parênteses).' },
  role: { type: 'string', description: 'O que ele é e de onde, em poucas palavras.' },
  who: { type: 'string', description: 'Resumo de quem ele é. Até 420 caracteres.' },
  origin: { type: 'string', description: 'A história de origem. Até 360 caracteres. Vazio se estreia nesta história.' },
}, PAST = {
  before: { type: 'boolean', description: 'true se ele já apareceu em histórias anteriores a esta edição (mesmo da mesma saga); false se estreia agora.' },
  sofar: { type: 'string', description: 'O que aconteceu nas histórias anteriores e fez ele importar nesta, com o nome de cada uma. Até 620 caracteres. Nada desta história nem do que vem depois.' },
  relations: { type: 'array', description: 'O que já viveu com quem está nesta página, nas histórias anteriores (até 3).', items: { type: 'object', properties: { with: { type: 'string' }, text: { type: 'string', description: 'Uma frase curta.' } }, required: ['with', 'text'] } },
};
const written = (name, properties, required) => ({ name, description: 'Mostra ao leitor. Chame uma vez só, com tudo.', eager_input_streaming: true, input_schema: { type: 'object', properties, required } });
const START_TOOL = written('show_who', START, ['name', 'who']), PAST_TOOL = written('show_past', PAST, ['before', 'sofar', 'relations']), CARD_TOOL = written('show_card', { ...START, ...PAST }, ['name', 'who', 'before']);

/**
 * An issue number is only shown when what was read has it ("#121", "issue 121"):
 * the AI sometimes completes one it is not sure of. The rest of the sentence stays.
 */
export function sureNumbers(text, sources) {
  const known = String(sources || ''); if (!known) return text;
  const has = number => new RegExp(`(?:#|\\b(?:issues?|nos?\\.?|numbers?|vol(?:ume)?s?\\.?|chapters?|ch\\.?|and|to|[-–&,])\\s*#?)\\s*0*${number}(?!\\d)`, 'i').test(known);
  return text.replace(/\s*#\s?(\d{1,4})((?:\s*(?:[–-]|e|a|and|y)\s*#?\d{1,4})*)(?!\d)/g, (whole, first) => (has(Number(first)) ? whole : ''));
}
const cleanStart = input => { const name = prose(input?.name, 90), who = prose(input?.who, 700); return name && who ? { name, role: prose(input.role, 80), who, origin: prose(input.origin, 600) } : null; };
function cleanPast(input, sources = '') {
  if (!input || typeof input !== 'object' || (input.sofar == null && !Array.isArray(input.relations))) return null;
  // (No earlier stories: nothing to tell, whatever was written.)
  if (input.before === false) return { sofar: '', relations: [] };
  const relations = [];
  for (const item of Array.isArray(input.relations) ? input.relations : []) {
    const whom = prose(item?.with, 60), text = sureNumbers(prose(item?.text, 320), sources);
    if (whom && text && relations.length < 3 && !relations.some(other => foldName(other.with) === foldName(whom))) relations.push({ with: whom, text });
  }
  return { sofar: sureNumbers(prose(input.sofar, 1000), sources), relations };
}
/** A checked card, or null without the essentials. */
export function cleanCard(input) { const start = cleanStart(input); return start && { v: WHO_VERSION, ...start, ...(cleanPast(input) || { sofar: '', relations: [] }) }; }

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
  // (Found when the names were looked for: see namesPrompt.)
  if (name.secret) out.push('Cuidado: quem ele é de verdade é um segredo que só esta história, ou uma depois dela, revela. Escreva como se só existisse o que já se sabia dele com este nome: nada do outro nome, da vida que teve antes, nem de uma ligação com alguém que entregue ou insinue o segredo. O que ele já fez com este nome nas edições anteriores, conte normalmente. A primeira aparição e as histórias também são só as dele com este nome.');
  return out.join('\n');
}

// The AI's own JSON as it comes, with what it sometimes forgets put right: a
// quotation mark inside a text (a title, say) that was not marked as part of it,
// and nothing at all where a list is empty ("relations": }). A text only ends
// before the next name, or the end of its object or list.
function mended(source) {
  const ends = /^\s*(?:$|[}\]]|,\s*(?:$|"[A-Za-z_]*(?:$|"\s*(?:$|:))|\{))/, stack = []; let out = '', inString = false, isName = false, nameNext = false;
  for (let at = 0; at < source.length; at++) {
    const char = source[at];
    if (inString) {
      if (char === '\\') { out += char + (source[at + 1] ?? ''); at++; }
      else if (char === '"') { if (isName || ends.test(source.slice(at + 1, at + 60))) { inString = false; out += char; } else out += '\\"'; }
      else out += char === '\n' ? '\\n' : char < ' ' ? ' ' : char;
      continue;
    }
    if ('}],'.includes(char) && /:\s*$/.test(out)) out += 'null'; else if ('}]'.includes(char)) out = out.replace(/,\s*$/, '');
    if (char === '"') { inString = true; isName = nameNext; }
    else if (char === '{') { stack.push('}'); nameNext = true; } else if (char === '[') { stack.push(']'); nameNext = false; }
    else if (char === '}' || char === ']') { stack.pop(); nameNext = false; }
    else if (char === ',') nameNext = stack.at(-1) === '}'; else if (char === ':') nameNext = false;
    out += char;
  }
  return { out, inString, close: stack.reverse().join('') };
}

/** What can already be read of JSON still being written: its open texts and lists closed. */
export function partialJson(text) {
  const { out, inString, close } = mended(String(text || ''));
  // (At most an unfinished \\u00e7 is cut from a text, or an unfinished name from the end.)
  for (let cut = 0; cut <= (inString ? 6 : 0) && cut <= out.length; cut++) {
    const base = out.slice(0, out.length - cut) + (inString ? '"' : '');
    for (const candidate of [base, `${base}:null`, `${base}null`, base.replace(/,\s*$/, '')]) { try { return JSON.parse(candidate + close); } catch { /* Not yet. */ } }
  }
  return null;
}

/** What to look for in Wikipedia: the articles of who is on the page with it, first who speaks in the balloon; the saga, the series, and the year. */
export function articleWords(name, context = {}) {
  const meta = context.comic?.metadata || {}, self = foldName(name?.who || name?.name), people = (context.people || []).filter(person => person?.who && foldName(person.who) !== self);
  // (Inside a big volume, the series and the year are those of the issue he is in, when they are known.)
  const label = String(context.part?.label || ''), inside = clean(label.replace(/#.*$/, ''), 80);
  return {
    people: people.filter(person => person.wiki).slice(0, 2),
    about: [...people.map(person => person.who), context.collection?.name].map(value => clean(value, 120)).filter(Boolean),
    series: inside || clean(meta.series || meta.title || context.comic?.name, 80).replace(/\.[a-z0-9]{2,4}$/i, ''),
    year: inside ? yearIn(label) : yearIn(meta.year) || yearIn(meta.title) || yearIn(context.comic?.name),
  };
}
const quoted = (heading, text, max = 24000) => (text ? `\n\n${heading}\n<artigo>\n${String(text).slice(0, max)}\n</artigo>` : '');
// (`wiki` = readAbout of encyclopedia.js.)
const peopleText = wiki => (wiki?.people || []).map(person => quoted(`O que o artigo da Wikipédia sobre ${clean(person.name, 90)} diz dele:`, person.text, 6000)).join('');

async function withTool(tool, take, { onPart, takePart, ...request }) {
  let result = null, last = '';
  const partial = json => { last = json; if (result || !onPart || !takePart) return; const part = takePart(partialJson(json)); if (part) onPart(part); };
  // (What came is read as it is, or put right when it was not good JSON.)
  const tools = { ...request.tools, [tool.name]: { definition: tool, partial, final: () => Boolean(result), run(input) { result = take(input) || take(partialJson(last)) || result; return result ? 'Pronto.' : `Faltaram dados: chame ${tool.name} de novo, completo.`; } } };
  await request.ask({ ...request, tools });
  // (A plain text answer instead of the card: asked once more by whoever called.)
  if (!result) throw Object.assign(new Error('The AI sent no card.'), { type: 'empty_answer' });
  return result;
}

/**
 * The card for one name. With what Wikipedia has on it (`wiki`), its two parts are
 * asked for at the same time: who it is, in a moment, and how it got to this comic,
 * thought through. Without, one card, looked up on the web. `onPart(card)` while it
 * is being written (`pending`: the second part has not begun); `onStatus('searching')`
 * while the web is looked up.
 */
export async function requestCard({ key, name, context, wiki = null, language = 'en', web = true, signal, onStatus, onPart, ask = askAssistant }) {
  if (!key) throw Object.assign(new Error('No AI key.'), { type: 'no_key' });
  const told = cardRequest(name, context), searching = (value, info) => { if (info?.searching) onStatus?.('searching'); };
  // (Said again at the end: the instructions and the examples are in Portuguese.)
  const inLanguage = `, em ${LANGUAGE_NAME[language] || LANGUAGE_NAME.en}.`;
  const asking = (system, text, limits) => ({ ask, key, web, tools: {}, system, limits: { pages: 0, answerTokens: 5000, rounds: 5, ...limits }, messages: [{ role: 'user', text }] });
  if (!wiki?.start) return withTool(CARD_TOOL, cleanCard, { ...asking(cardPrompt(language), `${told}${peopleText(wiki)}\n\nEscreva a ficha dele${inLanguage}`, { searches: 1, effort: 'medium' }), signal, onText: searching, onPart, takePart: cleanCard });
  // (One of the two failing stops the other.)
  const both = new AbortController(), stop = () => both.abort(signal?.reason); signal?.addEventListener('abort', stop, { once: true }); if (signal?.aborted) stop();
  const sources = [wiki.known, wiki.start, wiki.past, ...(wiki.people || []).map(person => person.text)].filter(Boolean).join('\n'), checked = input => cleanPast(input, sources);
  const card = { v: WHO_VERSION, sofar: '', relations: [], ...(wiki.url && !name.secret ? { source: wiki.url } : {}) }; let begun = false, moving = false;
  const show = () => { if (begun) onPart?.({ ...card, ...(moving ? {} : { pending: true }) }); };
  try {
    const [start, past] = await Promise.all([
      withTool(START_TOOL, cleanStart, { ...asking(startPrompt(language), `${told}${quoted('Artigo da Wikipédia sobre ele (em inglês, só trechos):', wiki.start)}\n\nEscreva o começo da ficha dele${inLanguage}`, { searches: 0, effort: name.secret ? 'medium' : 'low' }), signal: both.signal,
        onPart: part => { Object.assign(card, part); begun = true; show(); }, takePart: cleanStart }),
      withTool(PAST_TOOL, checked, { ...asking(pastPrompt(language), `${told}${quoted('Trechos do artigo da Wikipédia sobre ele (em inglês):', wiki.past)}${peopleText(wiki)}\n\nEscreva como ele chegou até esta história${inLanguage}`, { searches: 1, effort: 'medium' }), signal: both.signal, onText: searching,
        onPart: part => { if (!part.sofar && !part.relations.length) return; Object.assign(card, part); moving = true; show(); }, takePart: checked }),
    ]);
    return { ...card, ...start, ...past };
  } catch (error) { both.abort(); throw error; }
  finally { signal?.removeEventListener('abort', stop); }
}

// ---- More: the other stories -----------------------------------------------------

export function morePrompt(language = 'en') {
  return `Você completa a ficha de um nome que o leitor encontrou num balão do quadrinho que está lendo, no app CloudPanels: agora com as histórias em que ele aparece. Ele está parado no meio da leitura esperando.

O que mandar (chame show_more uma vez só, com tudo; não escreva mais nada):
- before: a história logo antes da que o leitor está lendo em que ele teve uma participação importante: a mais recente que ajuda a entender por que ele importa agora (se a ficha que ele já leu termina numa história, é essa). note = uma frase curta com o que aconteceu com ele ali.
- stories: de 3 a 6 outras histórias importantes em que ele aparece, da mais antiga para a mais nova, sem repetir a de before, a primeira aparição nem a que ele está lendo. when = before (publicada antes da que ele está lendo) ou after (publicada depois). Nas anteriores, note com uma frase curta. Nas que vêm depois, sem note; deixe de fora as que o título, ou o simples fato de ele estar nelas, já conte o que acontece.
- first: a primeira aparição dele. date = mês e ano de capa; note = só se houve antes uma aparição rápida (cameo), dizendo qual foi.
- sources: até 3 páginas da pesquisa que confirmaram os dados (título e endereço).

Em cada história:
- title: como no original, com a revista e os números, como "Uncanny X-Men #210–213: Mutant Massacre".
- series: só o nome da revista ou da minissérie, como na capa: "Uncanny X-Men".
- number: o primeiro número da história nessa revista: "210". Vazio se não tem número.
- volume: só no mangá e no álbum europeu, o volume em que ela está: "45" (e number vazio).
- year: o ano em que saiu.
- arc: o nome da saga ou do encadernado que a reúne, se houver: "Mutant Massacre".
(Com esses dados, o app acha a história na biblioteca dele.)

${NO_SPOILERS}

Precisão:
- Escreva a partir do artigo da Wikipédia que vem junto (ele conta também o que vem depois da história que o leitor está lendo: cuidado) e confirme com web_search a primeira aparição e as revistas, números e anos que o artigo não disser. Uma pesquisa costuma bastar; faça outra só se faltar algo importante.
- Quem decide é você, com convicção. Nunca invente: o que não der para confirmar fica de fora.

Como escrever: em ${LANGUAGE_NAME[language] || LANGUAGE_NAME.en}, com frases curtas e palavras simples. Sem markdown.`;
}

const STORY = { title: { type: 'string', description: 'A história, com a revista e os números, como no original.' }, series: { type: 'string', description: 'Só o nome da revista.' }, number: { type: 'string', description: 'O primeiro número dela nessa revista.' }, volume: { type: 'string', description: 'Só no mangá e no álbum europeu: o volume em que ela está.' }, year: { type: 'string', description: 'O ano.' }, arc: { type: 'string', description: 'O nome da saga ou do encadernado.' } };
const MORE_TOOL = { name: 'show_more', description: 'Mostra ao leitor as outras histórias. Chame uma vez só, com tudo.', eager_input_streaming: true,
  input_schema: { type: 'object', properties: {
    before: { type: 'object', description: 'A história importante mais recente antes da que ele está lendo.', properties: { ...STORY, note: { type: 'string', description: 'Uma frase curta.' } }, required: ['title'] },
    stories: { type: 'array', description: 'Outras histórias importantes, em ordem.', items: { type: 'object', properties: { ...STORY, when: { type: 'string', enum: ['before', 'after'] }, note: { type: 'string', description: 'Uma frase curta; só nas anteriores.' } }, required: ['title', 'when'] } },
    first: { type: 'object', description: 'A primeira aparição.', properties: { ...STORY, date: { type: 'string', description: 'Mês e ano de capa.' }, note: { type: 'string' } }, required: ['title'] },
    sources: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, url: { type: 'string' } }, required: ['url'] } },
  }, required: ['stories'] } };

/** The other stories, checked. Null with nothing in it. */
export function cleanMore(input) {
  const story = (raw, extra = {}) => {
    const title = prose(raw?.title, 160); if (!title) return null;
    const year = clean(raw.year, 12).match(/\d{4}(?:\s*[–-]\s*\d{2,4})?/)?.[0] || title.match(/\b(?:19|20)\d\d\b/)?.[0] || '';
    const number = clean(raw.number, 12).match(/\d+(?:\.\d+)?/)?.[0] || '', volume = clean(raw.volume, 12).match(/\d+/)?.[0] || '';
    const series = prose(raw.series, 100), arc = prose(raw.arc, 100);
    return { title, ...(year ? { year } : {}), ...(series ? { series } : {}), ...(number ? { number } : {}), ...(volume ? { volume } : {}), ...(arc ? { arc } : {}), ...extra };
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
  const sources = [];
  for (const raw of Array.isArray(input?.sources) ? input.sources : []) {
    let url; try { url = new URL(String(raw?.url || '')); } catch { continue; }
    if (url.protocol !== 'https:' || sources.length >= 3 || sources.some(other => other.url === url.href)) continue;
    sources.push({ title: prose(raw.title, 60) || url.hostname.replace(/^www\./, ''), url: url.href });
  }
  return before || stories.length || first ? { v: WHO_VERSION, before, stories, first, sources } : null;
}
// While it is being written: a story only once it is known whether it comes after (its note would be a spoiler), a source only whole.
const partOfMore = input => (input ? cleanMore({ ...input, stories: (Array.isArray(input.stories) ? input.stories : []).filter(item => item?.when === 'after' || item?.when === 'before'), sources: [] }) : null);

/** The other stories of a card; `onPart(more)` while they are being written. */
export function requestMore({ key, name, card, context, wiki = null, language = 'en', web = true, signal, onStatus, onPart, ask = askAssistant }) {
  if (!key) return Promise.reject(Object.assign(new Error('No AI key.'), { type: 'no_key' }));
  const told = [`Ficha que ele já leu: ${card.name}${card.role ? ` — ${card.role}` : ''}. ${card.who}`, card.sofar ? `Até aqui: ${card.sofar}` : ''].filter(Boolean).join('\n');
  // (The pages looked at may name what the comic keeps secret.)
  const quiet = input => { const more = cleanMore(input); return more && name.secret ? { ...more, sources: [] } : more; };
  return withTool(MORE_TOOL, quiet, { ask, key, web, signal, onPart, takePart: partOfMore, tools: {}, system: morePrompt(language), limits: { searches: 2, pages: 0, answerTokens: 5000, rounds: 5, effort: 'low' },
    messages: [{ role: 'user', text: `${cardRequest(name, context)}\n\n${told}${quoted('Artigo da Wikipédia sobre ele (em inglês, só trechos):', wiki?.start)}\n\nMande as outras histórias dele, em ${LANGUAGE_NAME[language] || LANGUAGE_NAME.en}.` }], onText: (value, info) => { if (info?.searching) onStatus?.('searching'); } });
}

// ---- The other stories in the reader's library (found here, without the AI) --------

// (Series that went by two names; the third value, until when the first was used.)
const OTHER_NAMES = [
  ['x men', 'uncanny x men', 1981], ['hulk', 'incredible hulk'], ['iron man', 'invincible iron man'], ['thor', 'mighty thor'], ['spectacular spider man', 'peter parker spectacular spider man'],
  ['captain america', 'captain america falcon'], ['green lantern', 'green lantern green arrow'], ['daredevil', 'daredevil black widow'], ['secret wars', 'marvel super heroes secret wars', 1985],
];
const VOLUME_KIND = /\b(?:tpbs?|hc|gn|ogn|omnibus|compendium|integral|encadernado|treasury edition|masterworks|(?:epic|ultimate|complete) collection|deluxe edition)\b/;
const VOLUME_WORDS = /\b(?:tpbs?|hc|gn|ogn|omnibus|compendium|integral|encadernado|treasury|masterworks|epic|deluxe|collection|collected|complete|edition|edicao|edicion|digital|remastered)\b/g;
const VOLUME_NUMBER = /\b(?:vol(?:ume)?\.?|v)\s*0*(\d{1,3})\b/i;
const spaced = value => value.replace(/\s+/g, ' ').trim();
const outside = value => String(value ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
const bare = value => spaced(foldName(outside(value)).replace(/\b(?:volume|vol|v)\s?\d+\b/g, ' ').replace(/\b(?:the|and|e)\b/g, ' '));
const yearIn = value => Number(String(value ?? '').match(/\b((?:19|20)\d\d)\b/)?.[1]) || 0;

// The library's comics by their series' name, and its collected editions (made once for each library list).
function shelves(index) {
  if (index.shelves) return index.shelves;
  const series = new Map(), volumes = [];
  for (const entry of index.entries) {
    const title = outside(entry.title), volume = Number(title.match(VOLUME_NUMBER)?.[1]) || 0;
    let name = bare(entry.series); if (entry.issue != null) name = name.replace(new RegExp(`\\s0*${entry.issue}$`), '');
    const item = { entry, name, volume, year: yearIn(entry.year) || yearIn(entry.title) || yearIn(entry.name), folderYear: yearIn(String(entry.folder || '').split(' / ').pop()) };
    if (entry.issue == null || VOLUME_KIND.test(foldName(entry.title)) || (volume && !/\d/.test(title.replace(VOLUME_NUMBER, ' ')))) volumes.push({ ...item, name: spaced(name.replace(VOLUME_WORDS, ' ')), title: spaced(bare(entry.title).replace(VOLUME_WORDS, ' ')) });
    else { if (!series.has(name)) series.set(name, []); series.get(name).push(item); }
  }
  return (index.shelves = { series, volumes });
}
// How well a comic's year fits a story's: 3 the same, 2 a year apart, 1 plausible from the folder's first year, 0 unknown, -1 another run.
function yearFit(item, year, number) {
  if (item.year && year) return item.year === year ? 3 : Math.abs(item.year - year) === 1 ? 2 : -1;
  if (item.folderYear && year) { const since = year - item.folderYear; return since >= number / 12 - 3 && since <= number / 6 + 3 ? 1 : -1; }
  return 0;
}

/**
 * A story in the library: { comicId } when it is surely that one (the same
 * series, number and time; the same volume of a manga; or a collected edition
 * with the story's name), { absent: true } when there is nothing like it, and {}
 * when it is not clear (then nothing is said).
 */
export function findStory(story, index, readingId = '') {
  if (!story || !index?.entries?.length) return {};
  const { series, volumes } = shelves(index), name = bare(story.series || String(story.title).replace(/\s*#.*$/, '')), year = yearIn(story.year);
  const number = story.number ? Number(story.number) : null, volume = story.volume ? Number(story.volume) : 0;
  if (!name) return {};
  let best = null, unsure = false;
  if (volume) {
    const same = volumes.find(item => item.name === name && item.volume === volume && item.entry.id !== readingId) || (series.get(name) || []).find(item => item.entry.issue === volume && item.entry.id !== readingId);
    if (same) return { comicId: same.entry.id };
  }
  const others = OTHER_NAMES.filter(([one, other, until]) => (one === name || other === name) && (!until || (year && year <= until))).map(([one, other]) => (one === name ? other : one));
  if (number != null) for (const key of [name, ...others]) for (const item of series.get(key) || []) {
    if (item.entry.issue !== number || item.entry.id === readingId) continue;
    const fit = yearFit(item, year, number);
    if (fit < 0) continue;
    // (Another name for the series, or no year to tell its runs apart: only when nothing else could be meant.)
    if ((key !== name && fit < 2) || (fit === 0 && number < 100)) { unsure = true; continue; }
    if (!best || fit > best.fit) best = { id: item.entry.id, fit };
  }
  if (best) return { comicId: best.id };
  // A collected edition: the miniseries itself, or the saga's name after the series' ("X-Men - Mutant Massacre"). It is never older than the story.
  const arc = bare(story.arc), whole = !volume && (number == null || number === 1) ? name : '', words = new Set(name.split(' '));
  for (const item of volumes) {
    if (item.entry.id === readingId || (item.year && year && item.year < year - 1)) continue;
    if (whole && item.title === whole && item.volume <= 1) return { comicId: item.entry.id };
    if (arc.length < 4) continue;
    if (item.title === arc || (item.title.endsWith(` ${arc}`) && item.title.slice(0, -arc.length - 1).split(' ').every(word => words.has(word)))) return { comicId: item.entry.id };
    if (` ${item.title} `.includes(` ${arc} `)) unsure = true;
  }
  return unsure || volumes.some(item => item.name === name || item.title.startsWith(`${name} `)) ? {} : { absent: true };
}

/** "Uncanny X-Men #210–213: Mutant Massacre (1986)" */
export const storyTitle = story => `${story.title}${story.year && !story.title.includes(story.year) ? ` (${story.year})` : ''}`;

/** The other stories as they are in the library now (looked up each time it is shown). */
export function placeStories(more, index, readingId = '') {
  const placed = story => (story ? { ...story, ...findStory(story, index, readingId) } : story);
  return more && { ...more, before: placed(more.before), stories: more.stories.map(placed), first: placed(more.first) };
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
  if (more?.before) parts.push(`**${words.before}:** ${storyTitle(more.before)}`);
  const earlier = (more?.stories || []).filter(story => story.when !== 'after');
  if (earlier.length) parts.push(`**${words.also}:** ${earlier.map(storyTitle).join('; ')}`);
  if (more?.first) parts.push(`**${words.first}:** ${more.first.title}${more.first.date ? ` (${more.first.date})` : ''}`);
  return { question: words.chatQuestion(card.name, where, page), answer: parts.join('\n\n') };
}

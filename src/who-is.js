// "Who is this?" (optional, off at first). Press and hold a balloon, and the
// names in it show under its translation; a tap on one opens a short card: who
// or what it is, its origin, and what happened in EARLIER stories that made it
// matter in the one being read. Never what happens in the comic being read, nor
// anything after it. "More" adds the story before, others it appears in and its
// first appearance, with the ones in the library ready to open. The assistant's
// AI (the reader's own key) does it: the card from what Wikipedia says of the
// name (read here, encyclopedia.js), shown while it is being written; "More"
// checked on the web. Each name is asked once per comic and kept on this device.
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
    '- The reader is in the middle of this comic: when who someone really is, or another name of theirs, only comes out in this comic or in a later one, who is just the name as written, with no hint.',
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
  const text = String(reply || ''), start = text.indexOf('{'), end = text.lastIndexOf('}');
  let data = null;
  if (start >= 0 && end > start) { try { data = JSON.parse(text.slice(start, end + 1)); } catch { data = null; } }
  if (!data || typeof data !== 'object' || (!Array.isArray(data.names) && !Array.isArray(data.speakers))) throw Object.assign(new Error('The AI did not list the names of this page.'), { type: 'empty_answer' });
  const kindOf = value => (WHO_KINDS.includes(value) ? value : 'other'), wikiOf = item => { const wiki = clean(item.wiki, 120); return wiki ? { wiki } : {}; };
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

// ---- The card --------------------------------------------------------------------

const NO_SPOILERS = `Sem spoiler — a regra mais importante:
- Não conte o papel dele na história que o leitor está lendo, nem nada do que acontece nela: isso ele descobre lendo. A ficha para no ponto em que essa história começa.
- Não conte nada do que vem depois dela: mortes, voltas, traições, casamentos, mudanças de lado, identidades reveladas.
- Se algo sobre ele só é revelado nesta história ou depois dela (quem ele é de verdade, quem está por trás de alguma coisa), não conte e nem dê a entender que existe um segredo.`;

export function cardPrompt(language = 'en') {
  return `Você escreve a ficha curta de um nome que o leitor encontrou num balão do quadrinho que está lendo, no app CloudPanels. Ele segurou o dedo no balão porque não conhece, ou não lembra, quem é ou o que é, e está parado no meio da leitura esperando a resposta. Pode ser de qualquer quadrinho do mundo: americano, mangá, franco-belga, brasileiro.

A ficha (chame show_card uma vez só, com tudo; não escreva mais nada):
- name: o nome pelo qual ele é mais conhecido até aqui, com o nome verdadeiro ou o codinome entre parênteses. Nunca um nome ou uma identidade que só aparece nesta história ou depois dela.
- role: em poucas palavras, o que ele é e de onde, como "Vilão dos X-Men" ou "Cidade do Batman".
- who: um resumo de quem ele é: o que faz, os poderes ou habilidades e de que lado está. De 2 a 4 frases curtas.
- origin: a história de origem dele: de onde veio e como virou quem é (não quem o criou nem em que revista estreou). De 1 a 3 frases curtas.
- sofar: o que aconteceu com ele nas histórias ANTERIORES e fez ele ter importância na história que o leitor está lendo. Escolha as histórias que se ligam a esta, da mais antiga para a mais nova, até a última que explica a situação dele agora, e cite cada uma pelo nome e pelo ano, como "em Mutant Massacre (1986)" ou "em Uncanny X-Men #141–142 (1981)". De 2 a 5 frases curtas.
- relations: o que ele já viveu, nas histórias anteriores, com quem fala no balão e com os outros personagens desta página: até 3, primeiro quem fala no balão. with = o nome dessa pessoa; text = uma frase curta. Se nunca se encontraram antes, deixe essa pessoa de fora.

${NO_SPOILERS}

Precisão:
- Primeiro descubra de quem se trata. O mesmo nome pode ser de personagens diferentes em universos, épocas e versões diferentes: use a revista, o ano, quem fala e as outras falas. A versão certa é a do universo desta revista (a linha principal, Ultimate, Absolute, um Elseworlds…).
- Escreva a partir do artigo da Wikipédia que vem junto: tire dele a origem, as histórias, os anos e o que ele viveu com cada um. O que não está no artigo só entra se você tem certeza absoluta. Ele conta a vida inteira do personagem, também o que vem depois da história que o leitor está lendo: pare antes dela.
- Se não vier artigo, ou se o que veio não for sobre ele, faça uma pesquisa com web_search antes de chamar show_card.
- O número da edição só entra quando você tem certeza dele; sem certeza, cite a história só pelo nome e pelo ano.
- Quem decide é você, com convicção. Nunca invente nomes, números, anos ou parentescos: o que não souber com certeza fica de fora, em vez de aparecer com dúvida. Nunca escreva na ficha que algo ficou de fora, nem por quê.
- Se ele estreia nesta história ou só existe nela, diga isso em who com firmeza e deixe origin, sofar e relations vazios. Não repita o que está escrito na página: isso ele já leu.
- Equipe, lugar, objeto ou saga: a mesma ficha, adaptada (origin = como surgiu; sofar = o que já aconteceu ali, com aquilo ou naquela saga; relations = a ligação de quem fala com aquilo).

Como escrever:
- Em ${LANGUAGE_NAME[language] || LANGUAGE_NAME.en}, com frases curtas e palavras simples, como um amigo que entende muito de quadrinhos. Sem markdown, sem links e sem falar das fontes.
- Personagens pelos nomes que os leitores desse idioma conhecem; títulos das revistas no original.`;
}

// (Written straight to the screen: its words come as the AI writes them.)
const CARD_TOOL = { name: 'show_card', description: 'Mostra a ficha ao leitor. Chame uma vez só, com tudo.', eager_input_streaming: true,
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

/** What can already be read of JSON still being written: its open texts and lists closed. */
export function partialJson(text) {
  const source = String(text || ''), stack = []; let inString = false, escaped = false;
  for (const char of source) {
    if (inString) { if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === '"') inString = false; }
    else if (char === '"') inString = true;
    else if (char === '{' || char === '[') stack.push(char === '{' ? '}' : ']');
    else if (char === '}' || char === ']') stack.pop();
  }
  const close = stack.reverse().join('');
  // (At most an unfinished \u00e7 is cut from a text, or an unfinished name from the end.)
  for (let cut = 0; cut <= (inString ? 6 : 0) && cut <= source.length; cut++) {
    const base = source.slice(0, source.length - cut) + (inString ? '"' : '');
    for (const candidate of [base, `${base}:null`, `${base}null`, base.replace(/,\s*$/, '')]) { try { return JSON.parse(candidate + close); } catch { /* Not yet. */ } }
  }
  return null;
}

/** What Wikipedia says of the name, for the AI to write from (`article` = { title, text }, of encyclopedia.js). */
const articleText = article => (article?.text ? `\n\nArtigo da Wikipédia (em inglês, só os trechos que interessam): ${clean(article.title, 160)}\n"""\n${String(article.text).slice(0, 24000)}\n"""` : '\n\n(Não veio artigo da Wikipédia sobre ele.)');

/** What to look for in the article: who is on the page and the saga, the series, and the year. */
export function articleWords(name, context = {}) {
  const meta = context.comic?.metadata || {}, self = foldName(name?.who || name?.name), others = (context.others || []).filter(other => other && foldName(other) !== self);
  // (Inside a big volume, the series and the year are those of the issue he is in, when they are known.)
  const label = String(context.part?.label || ''), inside = clean(label.replace(/#.*$/, ''), 80);
  return {
    about: [...others, context.collection?.name].map(value => clean(value, 120)).filter(Boolean),
    series: inside || clean(meta.series || meta.title || context.comic?.name, 80).replace(/\.[a-z0-9]{2,4}$/i, ''),
    year: inside ? yearIn(label) : yearIn(meta.year) || yearIn(meta.title) || yearIn(context.comic?.name),
  };
}

async function withTool(tool, take, { onPart, takePart, ...request }) {
  let result = null;
  const partial = onPart && takePart ? json => { if (result) return; const part = takePart(partialJson(json)); if (part) onPart(part); } : undefined;
  const tools = { ...request.tools, [tool.name]: { definition: tool, partial, final: () => Boolean(result), run(input) { result = take(input) || result; return result ? 'Pronto.' : `Faltaram dados: chame ${tool.name} de novo, completo.`; } } };
  await request.ask({ ...request, tools });
  // (A plain text answer instead of the card: asked once more by whoever called.)
  if (!result) throw Object.assign(new Error('The AI sent no card.'), { type: 'empty_answer' });
  return result;
}

/** The card for one name. `onStatus('searching')` while the web is looked up; `onPart(card)` while it is being written. */
export function requestCard({ key, name, context, article = null, language = 'en', web = true, signal, onStatus, onPart, ask = askAssistant }) {
  if (!key) return Promise.reject(Object.assign(new Error('No AI key.'), { type: 'no_key' }));
  // (Where its facts come from goes with it.)
  const sourced = card => card && { ...card, ...(article?.url ? { source: article.url } : {}) };
  return withTool(CARD_TOOL, input => sourced(cleanCard(input)), { ask, key, web, signal, onPart, takePart: cleanCard, tools: {}, system: cardPrompt(language), limits: { searches: 1, pages: 0, answerTokens: 5000, rounds: 5, effort: 'low' },
    messages: [{ role: 'user', text: `${cardRequest(name, context)}${articleText(article)}\n\nEscreva a ficha dele.` }], onText: (value, info) => { if (info?.searching) onStatus?.('searching'); } });
}

// ---- More: the other stories -----------------------------------------------------

export function morePrompt(language = 'en') {
  return `Você completa a ficha de um nome que o leitor encontrou num balão do quadrinho que está lendo, no app CloudPanels: agora com as histórias em que ele aparece. Ele está parado no meio da leitura esperando.

O que mandar (chame show_more uma vez só, com tudo; não escreva mais nada):
- before: a história logo antes da que o leitor está lendo em que ele teve uma participação importante: a mais recente que ajuda a entender por que ele importa agora. note = uma frase curta com o que aconteceu com ele ali.
- stories: de 3 a 6 outras histórias importantes em que ele aparece, da mais antiga para a mais nova, sem repetir a de before, a primeira aparição nem a que ele está lendo. when = before (publicada antes da que ele está lendo) ou after (publicada depois). Nas anteriores, note com uma frase curta. Nas que vêm depois, sem note; deixe de fora as que o próprio título já conte o que acontece.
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
export function requestMore({ key, name, card, context, article = null, language = 'en', web = true, signal, onStatus, onPart, ask = askAssistant }) {
  if (!key) return Promise.reject(Object.assign(new Error('No AI key.'), { type: 'no_key' }));
  const told = [`Ficha que ele já leu: ${card.name}${card.role ? ` — ${card.role}` : ''}. ${card.who}`, card.sofar ? `Até aqui: ${card.sofar}` : ''].filter(Boolean).join('\n');
  return withTool(MORE_TOOL, cleanMore, { ask, key, web, signal, onPart, takePart: partOfMore, tools: {}, system: morePrompt(language), limits: { searches: 2, pages: 0, answerTokens: 5000, rounds: 5, effort: 'low' },
    messages: [{ role: 'user', text: `${cardRequest(name, context)}\n\n${told}${articleText(article)}\n\nMande as outras histórias dele.` }], onText: (value, info) => { if (info?.searching) onStatus?.('searching'); } });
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
  if (more?.stories?.length) parts.push(`**${words.also}:** ${more.stories.map(storyTitle).join('; ')}`);
  if (more?.first) parts.push(`**${words.first}:** ${more.first.title}${more.first.date ? ` (${more.first.date})` : ''}`);
  return { question: words.chatQuestion(card.name, where, page), answer: parts.join('\n\n') };
}

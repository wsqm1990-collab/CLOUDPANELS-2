// Wikipedia for "Who is this?". The app reads the article itself, through
// Wikipedia's public address for programs (free, no key, open to any page), and
// gives the AI only the stretches that matter for the comic being read: facts to
// write from, at a small part of the price and the wait of a web search. Only
// the article's name (or the words looked for) is sent, nothing about the reader.
const LANGUAGES = ['en', 'pt', 'es', 'fr', 'it', 'de', 'ja'];
const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const address = (language, query) => `https://${LANGUAGES.includes(language) ? language : 'en'}.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...query })}`;

async function ask(url, { signal, fetchImpl }) {
  const response = await fetchImpl(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  return response.json();
}

/** An article by its title (or the section a shortcut leads to), as plain text with its headings. Null when there is none. */
export async function readArticle(title, { language = 'en', signal, fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  const wanted = String(title ?? '').replace(/[\u0000-\u001f#<>[\]|{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!wanted) return null;
  const data = await ask(address(language, { redirects: '1', prop: 'extracts|pageprops', ppprop: 'disambiguation', explaintext: '1', exsectionformat: 'wiki', titles: wanted }), { signal, fetchImpl });
  const page = data?.query?.pages?.[0], text = String(page?.extract || '').trim();
  if (!page || page.missing || !text || page.pageprops?.disambiguation != null) return null;
  const section = (data.query.redirects || []).map(item => item.tofragment).filter(Boolean).at(-1) || '';
  return { title: page.title, section: section.replace(/_/g, ' '), text, url: `https://${LANGUAGES.includes(language) ? language : 'en'}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}` };
}

// "Professor X (Charles Xavier)" -> both names; "Moira MacTaggert" -> one.
const namesIn = value => String(value ?? '').split(/[()/,]| aka /i).map(fold).filter(name => name.length > 2);

const isList = title => /^(?:list of|lista d|liste d)/i.test(title);
const plainTitle = title => fold(String(title).replace(/\s*\([^)]*\)\s*$/, ''));
const wordsIn = (part, whole) => { const all = new Set(whole.split(' ')); return part.split(' ').every(word => all.has(word)); };

/** The article about `name`, found by searching when its title is not known. */
export async function findArticle(name, hint = '', { language = 'en', signal, fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  const names = namesIn(name); if (!names.length) return null;
  const data = await ask(address(language, { list: 'search', srlimit: '6', srnamespace: '0', srprop: '', srsearch: `${String(name).replace(/[()"]/g, ' ')} ${hint} comics`.replace(/\s+/g, ' ').trim().slice(0, 280) }), { signal, fetchImpl });
  // (Not the films, series and games with the same name.)
  const titles = (data?.query?.search || []).map(item => String(item?.title || '')).filter(title => title && !/\((?:[^)]*\b)?(?:film|tv series|television|video game|soundtrack|album|song|episode|season \d+)\b[^)]*\)$/i.test(title));
  // Its own article, or else a list of characters where it may be. (Never just anything that came up.)
  const same = title => names.includes(plainTitle(title)), close = title => !title.includes(':') && names.some(one => wordsIn(plainTitle(title), one) || wordsIn(one, plainTitle(title)));
  const first = title => names.some(one => one.split(' ')[0] === plainTitle(title).split(' ')[0]);
  const own = [...titles.filter(same), ...titles.filter(title => !same(title) && close(title) && first(title)), ...titles.filter(title => !same(title) && close(title) && !first(title))].slice(0, 2);
  const lists = titles.filter(title => isList(title) && /character|personage|personnage|figur/i.test(title)).slice(0, 1);
  for (const title of [...own, ...lists]) {
    const article = await readArticle(title, { language, signal, fetchImpl });
    if (article && (own.includes(title) || names.some(one => ` ${fold(article.text)} `.includes(` ${one} `)))) return article;
  }
  return null;
}

const SKIPPED = /^(?:references?|external links?|further reading|see also|(?:foot)?notes?|citations?|bibliography|collected editions?|(?:in )?other media|adaptations?|television|films?|video games?|merchandise|.*reception|awards?.*|accolades|cultural (?:impact|influence)|legacy|sources|novels|toys|referencias|ligacoes externas|enlaces externos|ver tambem|em outras midias|em outros meios|en otros medios|notes et references|liens externes)$/;
const isLife = heading => /biograph|histor|origin|background|backstory|synopsis|plot|biografia|enredo|trama|overview/.test(heading) && !/publication|production|creation|development|publicac|criacao|creacion/.test(heading);

/** The article as paragraphs, each under its heading; the parts that are not about the story left out. */
function paragraphs(text) {
  const out = []; let heading = '', path = [], skipping = 0;
  for (const raw of String(text ?? '').split(/\n+/)) {
    const line = raw.trim(); if (!line) continue;
    const mark = line.match(/^(={2,6})\s*(.*?)\s*\1$/);
    if (mark) {
      const level = mark[1].length; heading = mark[2]; path = [...path.filter(item => item.level < level), { level, name: fold(heading) }];
      if (skipping && level <= skipping) skipping = 0;
      if (!skipping && SKIPPED.test(fold(heading))) skipping = level;
      continue;
    }
    if (!skipping) out.push({ at: out.length, heading, path: path.map(item => item.name), text: line });
  }
  return out;
}

/**
 * What to read of an article for one comic. `part`: 'start' (the opening, how the
 * life story begins, the powers) or 'past' (the paragraphs that speak of what is at
 * hand — `about`: the people on the page and the saga, `series` — or of the years
 * just before it). Never what is only about later years, nor other versions of the
 * character unless the comic is theirs. In the article's order, "[…]" where
 * something was left out.
 */
export function stretches(article, { part = 'past', about = [], name = '', series = '', year = 0, limit = 9000 } = {}) {
  const found = sort(article, { about, name, series, year }); if (!found.length) return '';
  const open = found.filter(entry => !entry.out), life = open.filter(entry => entry.life), keep = new Set(); let used = 0;
  const take = entry => { if (!entry || keep.has(entry) || used + entry.item.text.length > limit) return; keep.add(entry); used += entry.item.text.length + 1; };
  if (open.reduce((sum, entry) => sum + entry.item.text.length + 1, 0) <= limit) open.forEach(take);
  else {
    const opening = open.filter(entry => !entry.item.path.length);
    if (part === 'start') {
      [...opening.slice(0, 2), ...life.slice(0, 4), open.find(entry => entry.item.path.some(heading => /powers|abilities|skills|poderes|habilidades/.test(heading)))].forEach(take);
      // (One section of a list has none of these: its beginning.)
      for (const entry of open) { if (used > 1500) break; take(entry); }
    }
    else {
      const score = entry => entry.hits * 2 + entry.near + (entry.life ? 1.5 : 0);
      for (const entry of open.filter(one => one.hits || one.near).sort((a, b) => score(b) - score(a) || b.order - a.order)) take(entry);
      // Room left: the life story as it goes, then the rest.
      [...life, ...open].forEach(take);
    }
  }
  return laidOut(found.filter(entry => keep.has(entry)));
}

/** What an article (someone else's) says of `name`: the paragraphs that speak of them, the latest first when there are too many. */
export function mentions(article, { name = '', series = '', year = 0, limit = 4000 } = {}) {
  const wanted = namesIn(name); let used = 0; if (!wanted.length) return '';
  const speaking = sort(article, { series, year }).filter(entry => !entry.out && wanted.some(one => ` ${fold(entry.item.text)} `.includes(` ${one} `)));
  const near = [...speaking].sort((a, b) => b.near - a.near || Number(b.life) - Number(a.life) || b.order - a.order);
  const keep = new Set(near.filter(entry => (used + entry.item.text.length <= limit ? (used += entry.item.text.length + 1) : 0)));
  return laidOut(speaking.filter(entry => keep.has(entry)));
}

// Each paragraph with what it is good for, for this comic.
function sort(article, { about = [], name = '', series = '', year = 0 }) {
  let list = paragraphs(article?.text); if (!list.length) return [];
  const own = new Set([fold(article.section), ...namesIn(name)].filter(Boolean));
  // One section of a list ("List of One Piece characters" -> "Shanks").
  const sections = list.filter(item => item.path.some(heading => own.has(heading)));
  if (sections.length && (article.section || !own.has(plainTitle(article.title)))) list = sections;
  else if (!article.section && name) {
    // An article about something else: only what speaks of the name. (In a list of characters, only what is about it: never someone else's part.)
    const names = namesIn(name), says = item => names.some(one => ` ${fold(item.text)} `.includes(` ${one} `));
    if (isList(article.title)) list = list.filter(item => names.some(one => `${fold(item.text)} `.startsWith(`${one} `)));
    else if (!names.some(one => wordsIn(plainTitle(article.title), one) || wordsIn(one, plainTitle(article.title)))) { const about = list.filter((item, at) => says(item) || (at && says(list[at - 1]))); if (about.length) list = about; }
  }
  // (Paragraphs, or whole parts such as "2010s", only about years after the comic.)
  const yearsOf = item => [...item.path.flatMap(heading => (heading.match(/\b(?:19|20)\d0s\b/g) || []).map(decade => parseInt(decade, 10))), ...(item.text.match(/\b(?:19|20)\d\d\b/g) || []).map(Number)];
  const words = [...new Set([...about, series].flatMap(namesIn))].filter(word => !own.has(word)), theirs = fold(series);
  return list.map((item, order) => {
    const years = year ? yearsOf(item) : [], body = ` ${fold(item.text)} `;
    const elsewhere = item.path.some(heading => /other versions?|alternate|alternative|outras versoes|otras versiones/.test(heading)) && !(theirs && `${item.path.join(' ')} ${body}`.includes(theirs));
    return { item, order, life: item.path.some(isLife), out: elsewhere || (years.length > 0 && years.every(value => value > year + 1)), near: Math.min(3, years.filter(value => value <= year && value >= year - 5).length), hits: words.filter(word => body.includes(` ${word} `)).length };
  });
}
function laidOut(entries) {
  const out = []; let last = -1, heading = null;
  for (const { item } of entries) {
    if (last >= 0 && item.at !== last + 1) out.push('[…]');
    if (item.heading !== heading) { heading = item.heading; if (heading) out.push(`== ${heading} ==`); }
    out.push(item.text); last = item.at;
  }
  return out.join('\n');
}

/**
 * What Wikipedia has for one name's card, cut for the comic being read:
 * { title, url, start, past, known, people: [{ name, text }] } — how the story of
 * the name begins, the part that leads to this comic, the whole article (to check
 * facts against), and what the articles of `people` (who is speaking to or of
 * them) say of the name. Null when
 * there is nothing, or it does not come in time: the card is then written without
 * it. `kept` keeps the articles of this session.
 */
export async function readAbout({ name, people = [], about = [], series = '', year = 0, kept = new Map(), signal, ms = 7000, fetchImpl = globalThis.fetch?.bind(globalThis) }) {
  const who = String(name?.who || name?.name || '').trim(); if (!fold(who)) return null;
  const controller = new AbortController(), stop = () => controller.abort(), timer = setTimeout(stop, ms), options = { signal: controller.signal, fetchImpl };
  signal?.addEventListener('abort', stop, { once: true });
  // (Each article once; one that is not there, or that did not come, is not looked for again right away.)
  const fetched = async (item, search) => {
    const wanted = String(item?.wiki || '').trim(), key = fold(wanted || item?.who || item?.name); if (!key) return null;
    if (!kept.has(key)) { kept.set(key, (async () => (wanted && await readArticle(wanted, options)) || (search ? await findArticle(item.who || item.name, series, options) : null))()); if (kept.size > 30) kept.delete(kept.keys().next().value); }
    try { return await kept.get(key); } catch { kept.delete(key); return null; }
  };
  try {
    const [article, ...others] = await Promise.all([fetched(name, true), ...people.slice(0, 2).map(person => fetched(person, false))]);
    if (signal?.aborted) throw signal.reason || new DOMException('Stopped.', 'AbortError');
    const cut = (part, limit) => (article ? stretches(article, { part, about, name: who, series, year, limit }) : '');
    const said = others.map((other, at) => ({ name: String(people[at].who || people[at].name), text: other && other.title !== article?.title ? mentions(other, { name: article ? `${who}/${plainTitle(article.title)}` : who, series, year }) : '' })).filter(item => item.text);
    const start = cut('start', 5000);
    return start || said.length ? { title: article?.title || '', url: article?.url || '', start, past: cut('past', 9000), known: article?.text || '', people: said } : null;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

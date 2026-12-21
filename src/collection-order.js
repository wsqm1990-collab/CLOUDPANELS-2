// Reading-order collections. A collection can keep its own order (the comics
// assistant makes these), with the issues that are not in the library marked
// where they belong. Each collection has its own order: the library, the
// folders and the other collections are not touched by it.

export const MAX_ORDER = 400;
export const MAX_MISSING = 300;

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const fold = value => clean(value, 400).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * The order of a collection: its comics and its missing issues, numbered
 * from 1. Comics that left the library are skipped (a missing issue placed
 * before one of them keeps its place).
 */
export function collectionItems(collection, comicsById) {
  const ids = Array.isArray(collection?.comicIds) ? collection.comicIds : [], present = new Set(ids);
  const before = new Map(), atEnd = [];
  for (const entry of Array.isArray(collection?.missing) ? collection.missing : []) {
    if (!entry?.title) continue;
    if (entry.before && present.has(entry.before)) { if (!before.has(entry.before)) before.set(entry.before, []); before.get(entry.before).push(entry); }
    else atEnd.push(entry);
  }
  // (The AI decides every place itself: no item is shown as doubtful, not even
  // in collections made when it still marked some "to check".)
  const notes = collection?.notes && typeof collection.notes === 'object' ? collection.notes : {};
  const tip = id => { if (!notes[id]?.text) return {}; const { doubtful, ...note } = notes[id]; return { note }; };
  // (Complements of a proposed order carry extra: true.)
  const extras = new Set(Array.isArray(collection?.extras) ? collection.extras : []), extra = yes => yes ? { extra: true } : {};
  const items = []; let position = 0;
  for (const id of ids) {
    for (const entry of before.get(id) || []) items.push({ type: 'missing', title: entry.title, position: ++position, ...extra(entry.extra === true) });
    const comic = comicsById.get(id);
    if (comic) items.push({ type: 'comic', comic, position: ++position, ...tip(id), ...extra(extras.has(id)) });
  }
  for (const entry of atEnd) items.push({ type: 'missing', title: entry.title, position: ++position, ...extra(entry.extra === true) });
  return items;
}

/** The comic after `currentId` in the collection's order (one that can be opened), or null at its end. */
export function nextInCollection(collection, currentId, comicsById, canOpen = () => true) {
  const ids = Array.isArray(collection?.comicIds) ? collection.comicIds : [];
  const index = ids.indexOf(currentId);
  if (index < 0) return null;
  for (let next = index + 1; next < ids.length; next++) {
    const comic = comicsById.get(ids[next]);
    if (comic && canOpen(comic)) return comic;
  }
  return null;
}

/**
 * The comic after `currentId` in a collection made by hand, in the order its
 * screen lists them (`listed` puts its comics in that order), or null at its end.
 */
export function nextInListedCollection(collection, currentId, comics, listed, canOpen = () => true) {
  const ids = new Set(Array.isArray(collection?.comicIds) ? collection.comicIds : []);
  if (!ids.has(currentId)) return null;
  const order = listed((Array.isArray(comics) ? comics : []).filter(comic => ids.has(comic?.id)));
  const index = order.findIndex(comic => comic.id === currentId);
  if (index < 0) return null;
  for (let next = index + 1; next < order.length; next++) if (canOpen(order[next])) return order[next];
  return null;
}

// Which collection each comic is read through, kept on the device: the
// comic's id → the collection's id ('' = its folder). The latest are kept.
export const MAX_THROUGH = 400;
const throughId = value => typeof value === 'string' && value.length <= 180;

/** The kept list, back from storage (anything unexpected is left out). */
export function throughFromText(text) {
  const kept = new Map();
  let value = null;
  try { value = JSON.parse(text || 'null'); } catch { /* Nothing kept. */ }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return kept;
  for (const [comicId, collectionId] of Object.entries(value).slice(-MAX_THROUGH)) if (comicId && throughId(comicId) && throughId(collectionId)) kept.set(comicId, collectionId);
  return kept;
}

/** Keeps how a comic is read (no collection given: forgets it). The newest go last; the oldest leave first. */
export function keepThrough(kept, comicId, collectionId) {
  if (!comicId || !throughId(comicId)) return kept;
  kept.delete(comicId);
  if (throughId(collectionId)) kept.set(comicId, collectionId);
  while (kept.size > MAX_THROUGH) kept.delete(kept.keys().next().value);
  return kept;
}

/**
 * The collection a comic is read through ('' = its folder, as always).
 * Opened from a collection's screen: that one. Otherwise the way it was last
 * opened on this device, while that collection still has it. A comic this
 * device knows nothing about (begun on another device, or before this was
 * kept) goes on in a reading order only when it is clearly being read through
 * it: it is being read and it is where that order has got to (everything
 * before it there is read), in exactly one reading order.
 */
export function readingThrough(comicId, { shown = '', kept = new Map(), collections = [], progress = {} } = {}) {
  const list = Array.isArray(collections) ? collections : [];
  const holds = collection => Array.isArray(collection?.comicIds) && collection.comicIds.includes(comicId);
  const has = id => Boolean(id) && list.some(collection => collection?.id === id && holds(collection));
  if (has(shown)) return shown;
  if (kept.has(comicId)) return has(kept.get(comicId)) ? kept.get(comicId) : '';
  if (progress?.[comicId]?.status !== 'reading') return '';
  const reached = collection => collection.comicIds.find(id => progress[id]?.status !== 'finished') === comicId;
  const orders = list.filter(collection => collection?.ordered === true && holds(collection) && reached(collection));
  return orders.length === 1 ? orders[0].id : '';
}

/**
 * Where to go on in a collection: its first comic not read yet, with its
 * number in the order; `started` when any of it has been read (or is being read).
 * Null when everything in it has been read.
 */
export function continueInCollection(collection, comicsById, progress = {}) {
  const comics = collectionItems(collection, comicsById).filter(item => item.type === 'comic');
  const next = comics.find(item => progress[item.comic.id]?.status !== 'finished');
  if (!next) return null;
  const started = comics.some(item => ['finished', 'reading'].includes(progress[item.comic.id]?.status));
  return { comic: next.comic, position: next.position, started };
}

/**
 * Missing issues keep their place when comics leave the collection: one placed
 * before a comic that is no longer there moves to the comic that came after it.
 */
export function reanchorMissing(missing, oldIds, newIds) {
  const kept = new Set(newIds), old = Array.isArray(oldIds) ? oldIds : [];
  return (Array.isArray(missing) ? missing : []).map(entry => {
    if (!entry.before || kept.has(entry.before)) return entry;
    const from = old.indexOf(entry.before);
    if (from >= 0) for (let next = from + 1; next < old.length; next++) if (kept.has(old[next])) return { ...entry, before: old[next] };
    return { ...entry, before: '' };
  });
}

/** A collection by name (accents and capitals do not matter): the same name, or the only one containing it. */
export function findCollection(collections, name) {
  const wanted = fold(name);
  if (!wanted) return null;
  const list = Array.isArray(collections) ? collections : [];
  const same = list.find(collection => fold(collection.name) === wanted);
  if (same) return same;
  const partial = list.filter(collection => fold(collection.name).includes(wanted));
  return partial.length === 1 ? partial[0] : null;
}

// ---- Reading tips ("what to read") -----------------------------------------
// Under a big volume of a reading order (an omnibus, a TPB, a hardcover):
// which chapters or issues of it belong to this order, or to read all of it.
// { text, chapter?, page? (where it starts, 1 = the first page, only when the
// file itself says where its chapters start), doubtful? (not confirmed) }.
export const MAX_NOTE = 300;
export function cleanNote(value) {
  if (!value || typeof value !== 'object') return null;
  const text = clean(value.text, MAX_NOTE);
  if (!text) return null;
  const note = { text }, chapter = clean(value.chapter, 60), page = Number(value.page), endPage = Number(value.endPage);
  if (chapter) note.chapter = chapter;
  if (Number.isInteger(page) && page >= 1 && page <= 100000) note.page = page;
  // The last page of the part to read (only with its first page, and not before it).
  if (note.page && Number.isInteger(endPage) && endPage >= note.page && endPage <= 100000) note.endPage = endPage;
  // Separate stretches to read (as #141–142, then #145), each with its first and
  // last page, in page order; the first one is also the tip's page and endPage.
  if (Array.isArray(value.parts)) {
    const parts = [];
    for (const part of value.parts.slice(0, 12)) {
      const first = Number(part?.page), last = Number(part?.endPage), label = clean(part?.chapter, 60);
      if (!Number.isInteger(first) || first < 1 || first > 100000 || !Number.isInteger(last) || last < first || last > 100000) continue;
      if (parts.some(other => other.page === first)) continue;
      parts.push(label ? { page: first, endPage: last, chapter: label } : { page: first, endPage: last });
    }
    parts.sort((a, b) => a.page - b.page);
    if (parts.length) {
      note.page = parts[0].page; note.endPage = parts[0].endPage;
      if (parts[0].chapter) note.chapter = parts[0].chapter;
      if (parts.length > 1) note.parts = parts;
    }
  }
  if (value.doubtful === true) note.doubtful = true;
  return note;
}
// A comic that may be a big volume (worth a reading tip): a collected-edition
// word in its name, a big file, or many pages (when known). Volume numbers
// alone ("v2", "Vol. 3") are not enough: single issues carry them too.
const BIG_NAME = /(?:^|[^a-z0-9])(?:omnibus|tpb|trade[\s_-]*paperback|hc|hardcover|capa[\s_-]*dura|deluxe|absolute|encadernad[oa]s?|cole[cç][aã]o[\s_-]*hist[oó]rica|biblioteca[\s_-]*hist[oó]rica|compendium|comp[eê]ndio|epic[\s_-]*collection|masterworks|essential|showcase[\s_-]*presents|library[\s_-]*edition|definitive|edi[cç][aã]o[\s_-]*definitiva|complete[\s_-]*collection|cole[cç][aã]o[\s_-]*completa|integral|antologia|anthology)(?:$|[^a-z0-9])/i;
export function looksBig(comic, pageCount = 0) {
  if (Number(pageCount) >= 60) return true;
  if (Number(comic?.size) >= 120 * 1024 * 1024) return true;
  return BIG_NAME.test(`${comic?.name || ''} ${comic?.metadata?.title || ''}`);
}
/** A reading order made before tips existed (never looked at for them). */
export const needsTips = collection => Boolean(collection?.ordered && !collection.tipsAt && !Object.keys(collection.notes || {}).length);

/** A collection's tips, only for comics it holds ({ [comicId]: note }). */
export function cleanNotes(value, comicIds = []) {
  const held = new Set(comicIds), out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [id, entry] of Object.entries(value)) { const note = held.has(id) ? cleanNote(entry) : null; if (note) out[id] = note; }
  return out;
}

/**
 * A collection the assistant proposes, checked against the library.
 * input: { name, order: [{ ref: 'c12', kind?, note?, chapter?, page? } | { missing: 'Title #1', kind? }],
 *   replace?: 'existing name', sources?: [{ title, url }] } (kind: 'extra' marks a complement; note:
 *   what to read in a big volume). The AI decides every item: nothing is marked doubtful.
 * Returns { proposal } or { error } (a message the assistant can act on, in Portuguese like its tools).
 */
export function proposeCollection(input, { byRef, comicsById, collections = [] }) {
  const name = clean(input?.name, 160);
  if (!name) return { error: 'Falta o nome da coleção (name).' };
  const order = Array.isArray(input?.order) ? input.order : [];
  if (!order.length) return { error: 'Falta a ordem (order): uma lista de itens {"ref":"c12"} (revista da biblioteca) ou {"missing":"Título #1"} (edição que falta).' };
  if (order.length > MAX_ORDER) return { error: `A ordem tem ${order.length} itens; o limite é ${MAX_ORDER}. Divida em mais de uma coleção (por exemplo, parte 1 e parte 2).` };
  const replaceName = clean(input?.replace, 160);
  let target = null;
  if (replaceName) {
    target = findCollection(collections, replaceName);
    if (!target) return { error: `Não existe coleção chamada "${replaceName}". Veja os nomes com my_collections, ou crie uma nova sem replace.` };
  } else {
    const same = (Array.isArray(collections) ? collections : []).find(collection => fold(collection.name) === fold(name));
    if (same) return { error: `Já existe a coleção "${same.name}" (${same.comicIds.length} revistas). Para mudá-la, chame de novo com replace: "${same.name}" e a ordem nova completa; para criar outra, use um nome diferente.` };
  }
  const comicIds = [], missing = [], unknown = [], repeated = [], doubtful = [], extras = [], seen = new Set(), notes = {};
  let waiting = [];
  // Complements (prelude, epilogue, tie-in): he chooses on the card whether they go in.
  const extra = item => item && typeof item === 'object' && /^(extra|complement|optional)$/i.test(String(item.kind || ''));
  for (const item of order) {
    const ref = typeof item === 'string' ? item : item?.ref;
    if (ref) {
      const code = String(ref).replace(/[[\]\s]/g, '');
      const id = byRef.get(code);
      if (!id || !comicsById.has(id)) { unknown.push(code); continue; }
      if (seen.has(id)) { repeated.push(code); continue; }
      seen.add(id); comicIds.push(id);
      if (extra(item)) extras.push(id);
      const note = typeof item === 'object' ? cleanNote({ text: item.note, chapter: item.chapter, page: item.page, endPage: item.endPage, parts: item.parts }) : null;
      if (note) notes[id] = note;
      for (const entry of waiting) missing.push({ ...entry, before: id });
      waiting = [];
    } else if (typeof item?.missing === 'string' && clean(item.missing, 200)) {
      if (missing.length + waiting.length < MAX_MISSING) waiting.push({ title: clean(item.missing, 200), ...(extra(item) ? { extra: true } : {}) });
    }
  }
  for (const entry of waiting) missing.push({ title: entry.title, before: '', ...(entry.doubtful ? { doubtful: true } : {}), ...(entry.extra ? { extra: true } : {}) });
  // Keep the key order of the stored entries (title, before, doubtful, extra).
  for (let i = 0; i < missing.length; i++) { const { title, before, doubtful: maybe, extra: optional } = missing[i]; missing[i] = { title, before, ...(maybe ? { doubtful: true } : {}), ...(optional ? { extra: true } : {}) }; }
  if (unknown.length) return { error: `Estes códigos não são de revistas da biblioteca: ${unknown.slice(0, 20).join(', ')}. Use só os códigos [[cN]] que as ferramentas mostram; edições que ele não tem vão como {"missing":"Título #N"}.` };
  if (!comicIds.length) return { error: 'A ordem não tem nenhuma revista da biblioteca. Uma coleção precisa de pelo menos uma.' };
  return { proposal: { name, comicIds, missing, replaceId: target?.id || '', replaceName: target?.name || '', repeated, sources: proposalSources(input?.sources), doubtful, notes, ...(extras.length ? { extras } : {}) } };
}

/**
 * The proposal without its complements, for "Only essentials": a missing
 * issue placed before a complement moves to the next comic that stays.
 */
export function essentialsOnly(proposal) {
  const extras = new Set(Array.isArray(proposal?.extras) ? proposal.extras : []);
  const all = Array.isArray(proposal?.comicIds) ? proposal.comicIds : [];
  const comicIds = all.filter(id => !extras.has(id));
  const nextKept = id => { for (let at = all.indexOf(id) + 1; at < all.length; at++) if (!extras.has(all[at])) return all[at]; return ''; };
  const missing = (Array.isArray(proposal?.missing) ? proposal.missing : []).filter(entry => !entry?.extra)
    .map(entry => extras.has(entry.before) ? { ...entry, before: nextKept(entry.before) } : entry);
  const kept = new Set(comicIds), notes = {};
  for (const [id, note] of Object.entries(proposal?.notes || {})) if (kept.has(id)) notes[id] = note;
  return { ...proposal, comicIds, missing, doubtful: (proposal?.doubtful || []).filter(id => kept.has(id)), notes, extras: [] };
}
/** The pages a reading order was checked in: up to 8 web addresses (http or https). */
export function proposalSources(value) {
  const out = [], seen = new Set();
  for (const entry of Array.isArray(value) ? value : []) {
    const url = typeof entry === 'string' ? entry.trim() : typeof entry?.url === 'string' ? entry.url.trim() : '';
    if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 500 || seen.has(url)) continue;
    seen.add(url);
    out.push({ title: clean(typeof entry === 'object' ? entry.title : '', 160) || url.replace(/^https?:\/\//i, '').slice(0, 160), url });
    if (out.length >= 8) break;
  }
  return out;
}

/** A proposal kept with the chat (checked again when it comes back from storage). */
export function cleanProposal(value) {
  if (!value || typeof value !== 'object') return null;
  const name = clean(value.name, 160);
  const comicIds = Array.isArray(value.comicIds) ? [...new Set(value.comicIds.filter(id => typeof id === 'string' && id && id.length <= 180))].slice(0, MAX_ORDER) : [];
  if (!name || !comicIds.length) return null;
  const missing = (Array.isArray(value.missing) ? value.missing : []).filter(entry => entry && clean(entry.title, 200))
    .slice(0, MAX_MISSING).map(entry => ({ title: clean(entry.title, 200), before: typeof entry.before === 'string' && entry.before.length <= 180 ? entry.before : '', ...(entry.doubtful === true ? { doubtful: true } : {}), ...(entry.extra === true ? { extra: true } : {}) }));
  const state = ['pending', 'created', 'updated', 'cancelled'].includes(value.state) ? value.state : 'pending';
  const held = new Set(comicIds), doubtful = [...new Set((Array.isArray(value.doubtful) ? value.doubtful : []).filter(id => held.has(id)))];
  const extras = [...new Set((Array.isArray(value.extras) ? value.extras : []).filter(id => held.has(id)))];
  return { name, comicIds, missing, replaceId: typeof value.replaceId === 'string' ? value.replaceId.slice(0, 180) : '', replaceName: clean(value.replaceName, 160),
    state, collectionId: typeof value.collectionId === 'string' ? value.collectionId.slice(0, 180) : '', sources: proposalSources(value.sources), doubtful, notes: cleanNotes(value.notes, comicIds),
    ...(extras.length ? { extras } : {}), ...(value.onlyEssentials === true ? { onlyEssentials: true } : {}) };
}

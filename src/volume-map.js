// Where each issue starts and ends inside a big volume (an omnibus, a TPB),
// for exact reading tips. First what the file itself says (bookmarks, one
// folder per chapter, page names); otherwise the volume is read page by page:
// the app draws small numbered pictures of every page, twenty to a sheet, and
// the AI points out the pages where an issue (or extra material) begins, then
// looks closer at those pages to read which issue it is. Each file is read
// once; its map stays on this device.
import { chapterStarts } from './chapters.js';

export const VOLUME_MAP_VERSION = 1;
export const MAX_VOLUME_PAGES = 2000;
// A sheet: 5 × 4 pages, each with its number under it.
export const SHEET = Object.freeze({ columns: 5, rows: 4, width: 1100, height: 1100 });
export const PER_SHEET = SHEET.columns * SHEET.rows;
export const SHEETS_PER_REQUEST = 15;
export const CLOSE_UPS_PER_REQUEST = 10;
const MAX_PARTS = 400;
const KINDS = new Set(['issue', 'extra', 'front']);
const clean = (value, max = 80) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const abortError = () => new DOMException('Volume reading cancelled.', 'AbortError');
const check = signal => { if (signal?.aborted) throw abortError(); };

/**
 * Runs work(signal) for at most `ms` (a page that does not arrive must not stop
 * the whole reading); stopping `outer` stops it too.
 */
export async function withTimeLimit(work, outer, ms) {
  if (outer?.aborted) throw outer.reason || abortError();
  const controller = new AbortController(), stop = () => controller.abort(outer?.aborted ? outer.reason : new DOMException('The page took too long.', 'TimeoutError'));
  outer?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, ms);
  try {
    return await Promise.race([work(controller.signal), new Promise((resolve, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason || abortError()), { once: true }))]);
  } finally { clearTimeout(timer); outer?.removeEventListener('abort', stop); }
}

/**
 * Reads the pages of one sheet a few at a time (the cloud answers faster that
 * way), keeping them in page order. A page that cannot be read becomes an empty
 * cell and the reading goes on; many in a row (counted across sheets in
 * `failures`) mean the connection is gone, and the reading stops.
 */
export async function readPagesInLanes(pages, read, { lanes = 3, signal, onPage, failures = { inARow: 0 }, maxInARow = 8, brokenMessage = 'Too many pages could not be read.' } = {}) {
  const cells = new Array(pages.length); let next = 0, broken = null;
  const lane = async () => {
    while (next < pages.length && !broken) {
      check(signal);
      const at = next++, page = pages[at]; let image = null;
      try { image = await read(page); failures.inARow = 0; }
      catch (error) {
        if (signal?.aborted) throw error;
        if (++failures.inARow >= maxInARow) { broken ||= new Error(brokenMessage); throw broken; }
      }
      if (broken) return;
      cells[at] = { page, image }; onPage?.(page);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, pages.length)) }, lane));
  return cells;
}

/** The first JSON object in a text (the AI's answer), or null. */
export function jsonIn(text) {
  const value = String(text || '');
  for (let start = value.indexOf('{'); start >= 0; start = value.indexOf('{', start + 1)) {
    for (let end = value.lastIndexOf('}'); end > start; end = value.lastIndexOf('}', end - 1)) {
      try { return JSON.parse(value.slice(start, end + 1)); } catch { /* A shorter span. */ }
    }
  }
  return null;
}

/** Starts the AI found on some sheets: [{ page, kind, label }], only pages from..to. */
export function parseStarts(text, { from = 1, to = Infinity } = {}) {
  const found = jsonIn(text), seen = new Set(), out = [];
  for (const entry of Array.isArray(found?.starts) ? found.starts : []) {
    const page = Number(entry?.page);
    if (!Number.isInteger(page) || page < from || page > to || seen.has(page)) continue;
    seen.add(page);
    const kind = KINDS.has(entry?.kind) ? entry.kind : 'issue', label = clean(entry?.label);
    out.push({ page, kind, ...(label && !/^(null|none|\?+)$/i.test(label) ? { label } : {}) });
  }
  return out.sort((a, b) => a.page - b.page);
}

/** What the AI read on the close-ups: Map(page → { label, kind }) (kind 'none': not a start after all). */
export function parseCloseUps(text) {
  const found = jsonIn(text), out = new Map();
  for (const entry of Array.isArray(found?.pages) ? found.pages : []) {
    const page = Number(entry?.page);
    if (!Number.isInteger(page) || page < 1) continue;
    const kind = KINDS.has(entry?.kind) || entry?.kind === 'none' ? entry.kind : null, label = clean(entry?.label);
    out.set(page, { ...(kind ? { kind } : {}), ...(label && !/^(null|none|\?+)$/i.test(label) ? { label } : {}) });
  }
  return out;
}

/** Parts from the pages where each begins: [{ start, end, kind, label? }], the first always at page 1. */
export function partsFromStarts(starts, pageCount) {
  const count = Math.max(0, Math.floor(Number(pageCount) || 0));
  const byPage = new Map();
  for (const start of Array.isArray(starts) ? starts : []) {
    const page = Number(start?.page);
    if (!Number.isInteger(page) || page < 1 || page > count || byPage.has(page)) continue;
    byPage.set(page, { kind: KINDS.has(start?.kind) ? start.kind : 'issue', label: clean(start?.label) });
  }
  if (count && !byPage.has(1)) byPage.set(1, { kind: 'front', label: '' });
  const pages = [...byPage.keys()].sort((a, b) => a - b).slice(0, MAX_PARTS);
  return pages.map((page, at) => {
    const { kind, label } = byPage.get(page);
    return { start: page, end: at + 1 < pages.length ? pages[at + 1] - 1 : count, kind, ...(label ? { label } : {}) };
  });
}

/** A volume map, as kept on the device. method: 'file' (the file says) or 'pages' (read page by page). */
export function volumeMap(parts, pageCount, method) {
  return { version: VOLUME_MAP_VERSION, pages: pageCount, method, parts, at: new Date().toISOString() };
}

/** The map as the AI reads it. */
export function volumeMapText(map, title = '') {
  if (!map?.parts?.length) return `${title || 'Volume'}: não foi possível mapear.`;
  const how = map.method === 'file' ? 'o próprio arquivo marca onde começa cada capítulo' : 'lido página por página';
  const kind = part => part.kind === 'front' ? 'abertura do volume' : part.kind === 'extra' ? 'material extra' : 'edição';
  const lines = map.parts.map(part => `- págs. ${part.start}–${part.end}: ${part.label ? `${part.label} (${kind(part)})` : kind(part)}`);
  return `${title ? title + ' — ' : ''}${map.pages} páginas, ${how}. Partes, na ordem:\n${lines.join('\n')}`;
}

/** The pages of each sheet: [[1..20], [21..40], …]. */
export function sheetPages(pageCount, perSheet = PER_SHEET) {
  const out = [];
  for (let first = 1; first <= pageCount; first += perSheet) out.push(Array.from({ length: Math.min(perSheet, pageCount - first + 1) }, (_, i) => first + i));
  return out;
}

export const VOLUME_SYSTEM = 'Você examina as páginas de um volume encadernado de quadrinhos (omnibus, TPB, encadernado, álbum integral) para dizer exatamente onde começa cada parte dele. Responda só com o JSON pedido, sem nenhum texto em volta.';

export function startsPrompt({ title, pageCount, from, to, details = '' }) {
  return [`Volume: ${title || 'sem título'} — ${pageCount} páginas no arquivo.${details ? `\nFicha do arquivo: ${details}` : ''}`,
    `As imagens são folhas com miniaturas das páginas ${from} a ${to}, em ordem de leitura: da esquerda para a direita e de cima para baixo, uma folha depois da outra. O número na faixa escura embaixo de cada miniatura é o número da página no arquivo: use exatamente esse número.`,
    'Ache cada página em que começa uma parte nova:',
    '- "issue": o começo de uma edição ou capítulo de história. Num encadernado, cada edição costuma começar com a capa dela reproduzida (logotipo, número, preço ou código de barras) ou com uma página de abertura com título e créditos. Quando vier a capa e depois a página de abertura, o começo é a capa.',
    '- "extra": o começo de material que não é história: introdução ou posfácio em texto, galeria de capas, esboços, entrevistas, cartas, anúncios, biografias.',
    '- "front": a abertura do volume (capa do volume, folha de rosto, créditos, sumário).',
    'Uma página que só continua a história da anterior não é começo de nada. Cada edição começa uma vez só: não marque páginas do meio dela.',
    'Em label, escreva o que dá para ler na página (série e número da edição, ou o título do capítulo); null se não der para ler.',
    'Responda só com: {"starts":[{"page":N,"kind":"issue","label":"Série #N"}]}'].join('\n');
}

export function closeUpPrompt({ title, pageCount, pages, frontPages = [] }) {
  return [`Volume: ${title || 'sem título'} — ${pageCount} páginas no arquivo.`,
    `As imagens são páginas do volume em tamanho maior, cada uma depois do texto "Página N". As páginas ${pages.join(', ')} foram apontadas como começos de edição nas miniaturas.`,
    frontPages.length ? `As páginas ${frontPages.join(', ')} são a abertura do volume: se houver um sumário ali, use-o para saber qual edição começa em cada lugar.` : '',
    'Para cada página apontada como começo, diga qual edição começa ali: série e número (por exemplo "Uncanny X-Men #141"), ou o título do capítulo. Decida você, com o que a página mostra e o que você sabe deste volume. Se a página na verdade não começa uma edição, diga o que ela é: "extra" (material que não é história), "front" (abertura do volume) ou "none" (continuação de uma história).',
    'Responda só com: {"pages":[{"page":N,"kind":"issue","label":"Série #N"}]}'].filter(Boolean).join('\n');
}

/**
 * Maps a volume. What it needs from the app:
 * - pageCount, pageNames (paths inside the file, in reading order), bookmarks (ComicInfo);
 * - sheet(pages, { signal }) → a JPEG Blob of those pages' numbered thumbnails;
 * - closeUp(page, { signal }) → a JPEG Blob of that page, bigger;
 * - ask({ text, images: [Blob | { text }], signal }) → the AI's answer (text);
 * - progress({ step: 'pages' | 'looking', done, total }).
 */
export async function mapVolume({ title = '', pageCount, pageNames = [], bookmarks = [], details = '', sheet, closeUp, ask, progress = () => {}, signal } = {}) {
  check(signal);
  const count = Math.floor(Number(pageCount) || 0);
  if (count < 2) throw new Error('Este arquivo tem uma página só.');
  if (count > MAX_VOLUME_PAGES) throw new Error(`Este arquivo tem ${count} páginas, mais do que o limite de ${MAX_VOLUME_PAGES} para ler.`);
  // 1. The file says where its chapters start: nothing to look at.
  const marked = chapterStarts(pageNames, bookmarks);
  if (marked.length >= 2) return volumeMap(partsFromStarts(marked.map(chapter => ({ page: chapter.page, kind: 'issue', label: chapter.label })), count), count, 'file');
  // 2. Every page, twenty to a numbered sheet.
  const groups = sheetPages(count), sheets = [];
  for (const pages of groups) {
    check(signal);
    sheets.push({ pages, blob: await sheet(pages, { signal }) });
    progress({ step: 'pages', done: pages.at(-1), total: count });
  }
  // 3. The AI points out where each part begins, a few sheets at a time.
  const starts = [];
  for (let at = 0; at < sheets.length; at += SHEETS_PER_REQUEST) {
    check(signal);
    const batch = sheets.slice(at, at + SHEETS_PER_REQUEST), from = batch[0].pages[0], to = batch.at(-1).pages.at(-1);
    progress({ step: 'looking', done: from - 1, total: count });
    const answer = await ask({ text: startsPrompt({ title, pageCount: count, from, to, details }), images: batch.map(item => item.blob), signal });
    starts.push(...parseStarts(answer, { from, to }));
  }
  // 4. A closer look at each issue's first page (and the opening, for a table of contents).
  const issues = starts.filter(start => start.kind === 'issue');
  const firstIssue = issues[0]?.page || 1;
  const frontPages = Array.from({ length: Math.min(4, Math.max(0, firstIssue - 1)) }, (_, i) => i + 1);
  for (let at = 0; at < issues.length; at += CLOSE_UPS_PER_REQUEST) {
    check(signal);
    const batch = issues.slice(at, at + CLOSE_UPS_PER_REQUEST), front = at === 0 ? frontPages : [];
    progress({ step: 'looking', done: batch[0].page, total: count });
    const images = [];
    for (const page of [...front, ...batch.map(start => start.page)]) { images.push({ text: `Página ${page}` }, await closeUp(page, { signal })); }
    const read = parseCloseUps(await ask({ text: closeUpPrompt({ title, pageCount: count, pages: batch.map(start => start.page), frontPages: front }), images, signal }));
    for (const start of batch) {
      const seen = read.get(start.page);
      if (!seen) continue;
      if (seen.kind === 'none') start.drop = true;
      else if (seen.kind) start.kind = seen.kind;
      if (seen.label) start.label = seen.label;
    }
  }
  progress({ step: 'looking', done: count, total: count });
  return volumeMap(partsFromStarts(starts.filter(start => !start.drop), count), count, 'pages');
}

// ---- On the device ---------------------------------------------------------------

/** The maps of the volumes read on this device, by file identity (newest kept). */
export class VolumeMaps {
  constructor({ storage = globalThis.localStorage, key = 'cloudpanels.volume-maps.v1', max = 300 } = {}) { this.storage = storage; this.key = key; this.max = max; }
  _all() { try { const value = JSON.parse(this.storage?.getItem(this.key) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; } }
  get(fileKey) {
    const map = fileKey ? this._all()[fileKey] : null;
    return map?.version === VOLUME_MAP_VERSION && Array.isArray(map.parts) && map.parts.length ? map : null;
  }
  set(fileKey, map) {
    if (!fileKey || !map?.parts?.length) return;
    const all = this._all(); all[fileKey] = map;
    const keys = Object.keys(all).sort((a, b) => String(all[b]?.at || '').localeCompare(String(all[a]?.at || '')));
    for (const extra of keys.slice(this.max)) delete all[extra];
    try { this.storage?.setItem(this.key, JSON.stringify(all)); } catch { /* Kept for this session only. */ }
  }
}

// ---- Pictures (in the browser) ---------------------------------------------------

/** Draws a drawable (bitmap, image, canvas) or Blob into a canvas no bigger than maxWidth × maxHeight. */
async function drawable(source) {
  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    if (typeof createImageBitmap === 'function') { try { const bitmap = await createImageBitmap(source); return { image: bitmap, release: () => bitmap.close?.() }; } catch { /* Below. */ } }
    const url = URL.createObjectURL(source);
    try {
      const image = await new Promise((resolve, reject) => { const picture = new Image(); picture.onload = () => resolve(picture); picture.onerror = () => reject(new Error('Could not decode the page.')); picture.src = url; });
      return { image, release: () => {} };
    } finally { URL.revokeObjectURL(url); }
  }
  return { image: source, release: () => {} };
}
const sizeOf = image => ({ width: image?.naturalWidth || image?.width || 0, height: image?.naturalHeight || image?.height || 0 });
const toJpeg = (canvas, quality) => new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));

/**
 * One sheet: cells [{ page, image }] (image: a Blob, bitmap or image; null when the page could not be read),
 * left to right and top to bottom, each with its page number in a dark band under it.
 */
export async function drawSheet(cells, { columns = SHEET.columns, rows = SHEET.rows, width = SHEET.width, height = SHEET.height, quality = .8 } = {}) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff'; context.fillRect(0, 0, width, height);
  const cellWidth = width / columns, cellHeight = height / rows, band = 32, pad = 6;
  try {
    for (const [at, cell] of cells.slice(0, columns * rows).entries()) {
      const x = (at % columns) * cellWidth, y = Math.floor(at / columns) * cellHeight;
      const areaWidth = cellWidth - pad * 2, areaHeight = cellHeight - band - pad * 2;
      let picture = null;
      try { picture = cell.image ? await drawable(cell.image) : null; } catch { picture = null; }
      const size = sizeOf(picture?.image);
      if (picture && size.width && size.height) {
        const scale = Math.min(areaWidth / size.width, areaHeight / size.height);
        const w = size.width * scale, h = size.height * scale, left = x + pad + (areaWidth - w) / 2, top = y + pad + (areaHeight - h);
        context.imageSmoothingQuality = 'high';
        context.drawImage(picture.image, left, top, w, h);
        context.strokeStyle = '#8a8a8a'; context.lineWidth = 1; context.strokeRect(left + .5, top + .5, w - 1, h - 1);
      } else {
        context.fillStyle = '#e6e6e6'; context.fillRect(x + pad, y + pad, areaWidth, areaHeight);
        context.fillStyle = '#777'; context.font = 'bold 28px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle';
        context.fillText('?', x + cellWidth / 2, y + pad + areaHeight / 2);
      }
      picture?.release();
      context.fillStyle = '#111'; context.fillRect(x + pad, y + cellHeight - pad - band, areaWidth, band);
      context.fillStyle = '#fff'; context.font = 'bold 24px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle';
      context.fillText(String(cell.page), x + cellWidth / 2, y + cellHeight - pad - band / 2 + 1);
    }
    return await toJpeg(canvas, quality);
  } finally { canvas.width = 0; canvas.height = 0; }
}

/** A page bigger than on the sheets (for reading which issue starts there): a JPEG Blob. */
export async function drawCloseUp(source, { maxWidth = 640, maxHeight = 960, quality = .82 } = {}) {
  const picture = await drawable(source);
  const canvas = document.createElement('canvas');
  try {
    const size = sizeOf(picture.image);
    if (!size.width || !size.height) throw new Error('Could not decode the page.');
    const scale = Math.min(1, maxWidth / size.width, maxHeight / size.height);
    canvas.width = Math.max(1, Math.round(size.width * scale)); canvas.height = Math.max(1, Math.round(size.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture.image, 0, 0, canvas.width, canvas.height);
    return await toJpeg(canvas, quality);
  } finally { picture.release(); canvas.width = 0; canvas.height = 0; }
}

// Where the chapters of a big volume (an omnibus, a TPB) start, when the file
// itself says so: bookmarks in its ComicInfo file, one folder per chapter, or
// page names that carry the chapter (“Uncanny X-Men 141 - 01.jpg”,
// “c008_p186.jpg”). Most scans say nothing: then there is no list, and no
// page is ever guessed.

const MAX_CHAPTERS = 300;
const clean = value => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const stem = name => String(name || '').split('/').pop().replace(/\.[a-z0-9]{2,5}$/i, '');
// A page name without its page number: what stays names the chapter.
const prefixOf = name => stem(name).replace(/[\s._-]*(?:p(?:g|age)?)?[\s._-]*\d+[a-z]?$/i, '').replace(/[\s._-]+$/, '').trim();
const readable = label => clean(label.replace(/[_]+/g, ' ').replace(/\s*-\s*$/, ''));

/**
 * The chapters' first pages (1 = the first page), with a label each, in order:
 * [{ page, label }]. Empty when the file does not say where chapters start.
 * pageNames: the pages in reading order (their paths inside the file).
 * bookmarks: ComicInfo bookmarks, [{ page (0 = the first), label }].
 */
export function chapterStarts(pageNames = [], bookmarks = []) {
  const names = Array.isArray(pageNames) ? pageNames.map(name => String(name ?? '')) : [];
  const count = names.length;
  if (count < 4) return [];
  // 1. Bookmarks written by a catalogue program.
  const marked = [], seen = new Set();
  for (const mark of Array.isArray(bookmarks) ? bookmarks : []) {
    const page = Number(mark?.page), label = clean(mark?.label);
    if (!Number.isInteger(page) || page < 0 || page >= count || !label || seen.has(page)) continue;
    seen.add(page); marked.push({ page: page + 1, label });
  }
  if (marked.length >= 2) return marked.sort((a, b) => a.page - b.page).slice(0, MAX_CHAPTERS);
  // 2. One folder per chapter (the folder all pages share is not a chapter).
  const folders = names.map(name => name.split('/').slice(0, -1));
  let common = 0;
  while (folders.every(parts => parts.length > common && parts[common] === folders[0][common])) common++;
  const grouped = groups(folders.map(parts => parts.slice(common).join('/')));
  if (grouped && grouped.every(group => group.key)) return grouped.map(group => ({ page: group.start + 1, label: readable(group.key.split('/').pop()) }));
  // 3. Page names that carry the chapter.
  const named = groups(names.map(name => prefixOf(name).toLowerCase()));
  if (named && named.filter(group => group.size >= 3).length >= 2 && named.every(group => group.key))
    return named.map(group => ({ page: group.start + 1, label: readable(prefixOf(names[group.start])) }));
  return [];
}

// Runs of pages with the same key, when they look like chapters: at least two,
// each key in one run only, about three pages or more each.
function groups(keys) {
  const runs = [];
  keys.forEach((key, at) => { const last = runs.at(-1); if (last && last.key === key) last.size++; else runs.push({ key, start: at, size: 1 }); });
  if (runs.length < 2 || runs.length > MAX_CHAPTERS || runs.length > keys.length / 3) return null;
  if (new Set(runs.map(run => run.key)).size !== runs.length) return null;
  return runs;
}


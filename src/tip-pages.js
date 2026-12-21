// The pages a collection's reading tip asks to read in a big volume, as
// stretches ({ page, endPage, chapter }, pages counted from 1), and where a
// page stands among them. The reader uses this for its marks: a badge with the
// place in the stretch, the stretches in the page strip, and a short notice
// when a stretch ends. Nothing here touches the pages themselves.

/** A tip's stretches, in page order. A stretch without its last page is only a start. */
export function tipStretches(note) {
  if (!note || typeof note !== 'object') return [];
  const raw = Array.isArray(note.parts) && note.parts.length ? note.parts : note.page ? [{ page: note.page, endPage: note.endPage, chapter: note.chapter }] : [];
  const out = [];
  for (const part of raw) {
    const page = Number(part?.page), end = Number(part?.endPage);
    if (!Number.isInteger(page) || page < 1) continue;
    out.push({ page, endPage: Number.isInteger(end) && end >= page ? end : null, chapter: typeof part?.chapter === 'string' ? part.chapter.trim().slice(0, 60) : '' });
  }
  out.sort((a, b) => a.page - b.page);
  return out.filter((part, index) => index === 0 || part.page !== out[index - 1].page);
}

/**
 * Where a page (counted from 1) stands: inside a stretch (with its place in it),
 * at the start of one whose end is not known, before one, or after the last.
 * Null when there is nothing to say (no stretches, or past a start whose end is not known).
 */
export function tipPosition(stretches, page) {
  if (!Array.isArray(stretches) || !stretches.length || !Number.isInteger(page) || page < 1) return null;
  for (const [index, part] of stretches.entries()) {
    if (part.endPage && page >= part.page && page <= part.endPage) return { kind: 'inside', index, part, at: page - part.page + 1, of: part.endPage - part.page + 1 };
    if (!part.endPage && page === part.page) return { kind: 'start', index, part };
    if (page < part.page) return { kind: 'before', index, part };
  }
  const last = stretches.at(-1);
  return last.endPage ? { kind: 'after', index: stretches.length - 1, part: last } : null;
}

/**
 * The stretch that a page turn has just left by its end (going forward, one or
 * two pages at a time), or null. Big jumps (the page strip, the slider) say nothing.
 */
export function stretchLeft(stretches, from, to) {
  if (!Array.isArray(stretches) || !Number.isInteger(from) || !Number.isInteger(to) || to <= from || to - from > 2) return null;
  for (const [index, part] of stretches.entries()) {
    if (part.endPage && from >= part.page && from <= part.endPage && to > part.endPage) return { index, part, next: stretches.slice(index + 1).find(other => other.page > part.endPage) || null };
  }
  return null;
}

/** A short name for a stretch's first page in the page strip: "#142", or the start of the chapter's name. */
export function shortChapter(chapter) {
  const text = String(chapter || '').trim();
  if (!text) return '';
  const issue = text.match(/#\s*\d+[A-Za-z]?/);
  if (issue) return issue[0].replace(/\s+/g, '');
  if (/^\d{1,4}$/.test(text)) return text;
  return text.length > 12 ? `${text.slice(0, 11)}…` : text;
}

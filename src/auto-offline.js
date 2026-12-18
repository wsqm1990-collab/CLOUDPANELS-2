// Automatic offline (off unless chosen in Settings): the comic being read and
// the next ones are kept on the device, downloaded in the background; the
// finished ones it saved are let go; all within the room he chose. Only the
// copies it made itself are ever removed: the ones he saved stay as they are.

/** The comic read most recently (by the time its place was saved), or null. */
export function lastRead(comics, progress = {}) {
  let best = null, at = '';
  for (const comic of comics || []) {
    const time = progress[comic?.id]?.updatedAt;
    if (typeof time === 'string' && time > at) { at = time; best = comic; }
  }
  return best;
}

/**
 * What to keep, most wanted first: the comic being read (also the open one
 * when it is finished: it is still on the screen; a finished one that is not
 * open is not kept), then the next `count` in the order it is read in.
 * `nextAfter(comic)` gives the one after a comic (or null).
 */
export function keepList(current, nextAfter, progress = {}, { open = false, count = 2 } = {}) {
  const list = [], seen = new Set();
  if (!current?.id) return list;
  seen.add(current.id);
  if (open || progress[current.id]?.status !== 'finished') list.push(current);
  let comic = current;
  for (let step = 0; step < count; step++) {
    try { comic = nextAfter(comic); } catch { comic = null; }
    if (!comic?.id || seen.has(comic.id)) break;
    seen.add(comic.id); list.push(comic);
  }
  return list;
}

/**
 * What to download and what to remove.
 * keep: comics, most wanted first. saved: Map id -> { size, savedAt } of every
 * copy on the device (his and its own). auto: the ids of the copies it made.
 * exists(id): still in the library. limit: bytes its own copies may take.
 * Returns { download: [comic], remove: [id] }.
 */
export function autoOfflinePlan({ keep = [], saved = new Map(), auto = new Set(), progress = {}, exists = () => true, limit = 0 } = {}) {
  const wanted = new Map(keep.map((comic, at) => [comic.id, at]));
  const remove = [], removed = new Set();
  const drop = id => { if (!removed.has(id)) { removed.add(id); remove.push(id); } };
  const mine = [...auto].filter(id => saved.has(id));
  // Its copies of comics that left the library, or that were finished (and are not wanted now).
  for (const id of mine) if (!wanted.has(id) && (!exists(id) || progress[id]?.status === 'finished')) drop(id);
  const size = id => Number(saved.get(id)?.size) || 0;
  let used = mine.filter(id => !removed.has(id)).reduce((sum, id) => sum + size(id), 0);
  // The ones not wanted now give way first, the oldest first.
  const spare = mine.filter(id => !removed.has(id) && !wanted.has(id)).sort((a, b) => (Number(saved.get(a)?.savedAt) || 0) - (Number(saved.get(b)?.savedAt) || 0));
  const giveWay = need => { while (used + need > limit && spare.length) { const id = spare.shift(); drop(id); used -= size(id); } };
  giveWay(0);
  // Still too much (the room was made smaller): the least wanted of its own copies go.
  const kept = mine.filter(id => !removed.has(id) && wanted.has(id)).sort((a, b) => wanted.get(b) - wanted.get(a));
  while (used > limit && kept.length) { const id = kept.shift(); drop(id); used -= size(id); }
  const download = [];
  for (const comic of keep) {
    if (saved.has(comic.id) && !removed.has(comic.id)) continue;
    const need = Number(comic.size) || 0;
    if (!(need > 0) || need > limit) continue;
    giveWay(need);
    if (used + need > limit) continue;
    download.push(comic); used += need;
  }
  return { download, remove };
}

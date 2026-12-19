import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionItems, cleanNote, nextInCollection, continueInCollection, reanchorMissing, findCollection, proposeCollection, cleanProposal, essentialsOnly, MAX_ORDER,
  nextInListedCollection, readingThrough, throughFromText, keepThrough, MAX_THROUGH } from '../src/collection-order.js';
import { sortComics } from '../src/app-helpers.js';
import { LibraryStore } from '../src/store.js';

const memory = () => { const data = new Map(); return { getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, v), data }; };
const comic = (id, title = id, path = 'Marvel/Civil War') => ({ id, name: `${title}.cbz`, size: 1000, path, source: 'mega', format: 'cbz', metadata: { title } });
const byId = list => new Map(list.map(c => [c.id, c]));

test('a collection in its own order: comics and missing issues numbered where they belong', () => {
  const comics = byId([comic('a'), comic('b'), comic('c')]);
  const collection = { comicIds: ['a', 'gone', 'b', 'c'], missing: [{ title: 'Front Line #1', before: 'b' }, { title: 'Epilogue', before: '' }, { title: 'Before the gone one', before: 'gone' }] };
  const items = collectionItems(collection, comics);
  assert.deepEqual(items.map(item => item.type === 'comic' ? `${item.position}:${item.comic.id}` : `${item.position}:? ${item.title}`),
    ['1:a', '2:? Before the gone one', '3:? Front Line #1', '4:b', '5:c', '6:? Epilogue']);
  assert.deepEqual(collectionItems({ comicIds: ['c', 'a'] }, comics).map(item => item.comic.id), ['c', 'a'], 'no missing list: its comics in its order');
  assert.deepEqual(collectionItems(null, comics), []);
});

test('the next comic comes from the collection, skipping what cannot be opened; none at its end', () => {
  const comics = byId([comic('a'), comic('b'), { ...comic('c'), format: 'epub' }, comic('d')]);
  const collection = { comicIds: ['d', 'a', 'gone', 'c', 'b'] };
  const canOpen = c => c.format === 'cbz';
  assert.equal(nextInCollection(collection, 'd', comics, canOpen).id, 'a');
  assert.equal(nextInCollection(collection, 'a', comics, canOpen).id, 'b', 'past a comic that left and one that cannot be opened');
  assert.equal(nextInCollection(collection, 'b', comics, canOpen), null, 'the end of the collection');
  assert.equal(nextInCollection(collection, 'x', comics, canOpen), null, 'not in it');
});

test('a collection made by hand goes on in the order its screen lists it', () => {
  const comics = [comic('c3', 'Hush 3', 'DC/Batman'), comic('x', 'Hush 2', 'DC/Other'), comic('c1', 'Hush 1', 'DC/Batman'), comic('c10', 'Hush 10', 'DC/Batman'), { ...comic('e', 'Hush 4'), format: 'epub' }, comic('out', 'Hush 2b')];
  const collection = { comicIds: ['c10', 'c1', 'x', 'c3', 'e'] }; // picked in another order
  const byTitle = list => sortComics(list, {}, 'title'), canOpen = c => c.format === 'cbz';
  const order = [];
  for (let at = 'c1'; at; at = nextInListedCollection(collection, at, comics, byTitle, canOpen)?.id) order.push(at);
  assert.deepEqual(order, ['c1', 'x', 'c3', 'c10'], 'by title, numbers in order, across folders, past what cannot be opened, nothing from outside it');
  assert.equal(nextInListedCollection(collection, 'out', comics, byTitle), null, 'a comic not in it');
  assert.equal(nextInListedCollection(null, 'c1', comics, byTitle), null);
});

test('which collection a comic is read through: where it is opened, else how it was last opened here', () => {
  const collections = [{ id: 'order', ordered: true, comicIds: ['a', 'b', 'c'] }, { id: 'hand', comicIds: ['b', 'd'] }, { id: 'order2', ordered: true, comicIds: ['d', 'e'] }, { id: 'order3', ordered: true, comicIds: ['x', 'e'] }];
  const kept = new Map([['b', 'hand'], ['c', ''], ['f', 'gone']]);
  const reading = { status: 'reading' }, finished = { status: 'finished' };
  const through = (id, extra = {}) => readingThrough(id, { kept, collections, ...extra });
  assert.equal(through('b', { shown: 'order' }), 'order', 'opened from a collection: that one');
  assert.equal(through('b', { shown: 'hand' }), 'hand');
  assert.equal(through('b'), 'hand', 'opened elsewhere: the way it was last opened');
  assert.equal(through('c', { progress: { a: finished, b: finished, c: reading } }), '', 'last opened from its folder: its folder');
  assert.equal(through('f', { progress: { f: reading } }), '', 'that collection is gone: its folder');
  assert.equal(through('a', { shown: 'hand' }), '', 'a screen that does not have it does not count');
  // Nothing kept on this device (begun on another one, or before this version).
  const fresh = (id, progress) => readingThrough(id, { collections, progress });
  assert.equal(fresh('a', { a: reading }), 'order', 'being read where its reading order has got to: that one');
  assert.equal(fresh('b', { a: finished, b: reading }), 'order');
  assert.equal(fresh('c', { a: finished, c: reading }), '', 'one before it there is not read: its folder');
  assert.equal(fresh('a', {}), '', 'not begun: its folder');
  assert.equal(fresh('a', { a: finished }), '', 'read already: its folder');
  assert.equal(fresh('d', { d: reading }), 'order2', 'only reading orders count (not collections made by hand)');
  assert.equal(fresh('e', { d: finished, e: reading }), 'order2', 'where one order has got to, not the other');
  assert.equal(fresh('e', { d: finished, x: finished, e: reading }), '', 'where two orders have got to: its folder');
  assert.equal(readingThrough('a', { shown: 'order' }), '', 'no collections: its folder');
  assert.equal(readingThrough('a', { shown: 'order', collections }), 'order', 'nothing else given');
});

test('how comics were opened is kept on the device, the latest first to stay', () => {
  const kept = throughFromText(JSON.stringify({ a: 'order', b: '', c: 7, d: null, [`${'x'.repeat(181)}`]: 'order', e: 'y'.repeat(181) }));
  assert.deepEqual([...kept], [['a', 'order'], ['b', '']], 'only well-formed entries come back');
  for (const bad of ['', 'nonsense', '[1,2]', 'null', '"text"']) assert.equal(throughFromText(bad).size, 0);
  keepThrough(kept, 'a', 'hand'); keepThrough(kept, 'c', 'order');
  assert.deepEqual([...kept], [['b', ''], ['a', 'hand'], ['c', 'order']], 'kept again: moved to the end');
  keepThrough(kept, 'b'); assert.equal(kept.has('b'), false, 'no collection: forgotten');
  keepThrough(kept, '', 'order'); assert.equal(kept.has(''), false);
  for (let n = 0; n < MAX_THROUGH + 5; n++) keepThrough(kept, `comic-${n}`, 'order');
  assert.equal(kept.size, MAX_THROUGH); assert.equal(kept.has('a'), false, 'the oldest leave first'); assert.equal(kept.get(`comic-${MAX_THROUGH + 4}`), 'order');
  const again = throughFromText(JSON.stringify(Object.fromEntries(kept)));
  assert.deepEqual([...again], [...kept], 'saved and read back the same');
});

test('going on in a collection: its first comic not read yet', () => {
  const comics = byId([comic('a'), comic('b'), comic('c')]);
  const collection = { comicIds: ['c', 'a', 'b'], missing: [{ title: 'Gap', before: 'a' }] };
  assert.deepEqual(pick(continueInCollection(collection, comics, {})), { id: 'c', position: 1, started: false });
  assert.deepEqual(pick(continueInCollection(collection, comics, { c: { status: 'finished' } })), { id: 'a', position: 3, started: true }, 'numbered with the missing issue counted');
  assert.deepEqual(pick(continueInCollection(collection, comics, { c: { status: 'reading' } })), { id: 'c', position: 1, started: true });
  assert.deepEqual(pick(continueInCollection(collection, comics, { b: { status: 'finished' } })), { id: 'c', position: 1, started: true }, 'something further on read: going on, from the first not read');
  assert.equal(continueInCollection(collection, comics, { a: { status: 'finished' }, b: { status: 'finished' }, c: { status: 'finished' } }), null);
  function pick(value) { return value && { id: value.comic.id, position: value.position, started: value.started }; }
});

test('missing issues keep their place when comics leave', () => {
  const missing = [{ title: 'X', before: 'b' }, { title: 'Y', before: 'c' }, { title: 'Z', before: '' }, { title: 'W', before: 'unknown' }];
  assert.deepEqual(reanchorMissing(missing, ['a', 'b', 'c'], ['a', 'c']).map(m => m.before), ['c', 'c', '', '']);
  assert.deepEqual(reanchorMissing(missing, ['a', 'b', 'c'], ['a']).map(m => m.before), ['', '', '', '']);
  assert.deepEqual(reanchorMissing(undefined, [], []), []);
});

test('collections are found by name, whatever the accents and capitals', () => {
  const list = [{ id: '1', name: 'Guerra Civil' }, { id: '2', name: 'Guerra Civil II' }, { id: '3', name: 'Ação Total' }];
  assert.equal(findCollection(list, 'guerra civil').id, '1', 'the same name first');
  assert.equal(findCollection(list, 'ACAO').id, '3', 'the only one containing it');
  assert.equal(findCollection(list, 'Guerra'), null, 'two contain it: none');
  assert.equal(findCollection(list, ''), null);
});

test('a proposed collection is checked against the library', () => {
  const comics = byId([comic('id-a'), comic('id-b'), comic('id-c')]);
  const byRef = new Map([['c1', 'id-a'], ['c2', 'id-b'], ['c3', 'id-c'], ['c9', 'id-gone']]);
  const collections = [{ id: 'col-1', name: 'Guerra Civil', comicIds: ['id-a'] }];
  const ok = proposeCollection({ name: '  Civil War — reading order ', order: [{ missing: 'Prologue' }, { ref: 'c2' }, { ref: '[[c1]]' }, { missing: 'Front Line #1' }, { ref: 'c3' }, { ref: 'c2' }, { missing: 'Epilogue' }] }, { byRef, comicsById: comics, collections });
  assert.deepEqual(ok.proposal, { name: 'Civil War — reading order', comicIds: ['id-b', 'id-a', 'id-c'],
    missing: [{ title: 'Prologue', before: 'id-b' }, { title: 'Front Line #1', before: 'id-c' }, { title: 'Epilogue', before: '' }], replaceId: '', replaceName: '', repeated: ['c2'], sources: [], doubtful: [], notes: {} });
  assert.match(proposeCollection({ name: 'X', order: [{ ref: 'c1' }, { ref: 'c77' }, { ref: 'c9' }] }, { byRef, comicsById: comics, collections }).error, /c77, c9/, 'codes not in the library');
  assert.match(proposeCollection({ name: 'guerra civil', order: [{ ref: 'c1' }] }, { byRef, comicsById: comics, collections }).error, /replace: "Guerra Civil"/, 'the same name: asked to say it replaces');
  const replace = proposeCollection({ name: 'Guerra Civil', replace: 'GUERRA CIVIL', order: [{ ref: 'c3' }, { ref: 'c1' }] }, { byRef, comicsById: comics, collections });
  assert.equal(replace.proposal.replaceId, 'col-1'); assert.equal(replace.proposal.replaceName, 'Guerra Civil'); assert.deepEqual(replace.proposal.comicIds, ['id-c', 'id-a']);
  assert.match(proposeCollection({ name: 'Y', replace: 'Nope', order: [{ ref: 'c1' }] }, { byRef, comicsById: comics, collections }).error, /Não existe/);
  assert.match(proposeCollection({ name: '', order: [{ ref: 'c1' }] }, { byRef, comicsById: comics }).error, /nome/);
  assert.match(proposeCollection({ name: 'Z', order: [] }, { byRef, comicsById: comics }).error, /ordem/);
  assert.match(proposeCollection({ name: 'Z', order: [{ missing: 'Only missing' }] }, { byRef, comicsById: comics }).error, /pelo menos uma/);
  assert.match(proposeCollection({ name: 'Z', order: Array.from({ length: MAX_ORDER + 1 }, () => ({ ref: 'c1' })) }, { byRef, comicsById: comics }).error, /limite/);
});

test('a proposal kept with the chat is checked again when it comes back', () => {
  assert.deepEqual(cleanProposal({ name: 'A', comicIds: ['x', 'x', 7, 'y'], missing: [{ title: 'M', before: 'y' }, { title: '' }], state: 'created', collectionId: 'col', replaceId: '', extra: 'dropped' }),
    { name: 'A', comicIds: ['x', 'y'], missing: [{ title: 'M', before: 'y' }], replaceId: '', replaceName: '', state: 'created', collectionId: 'col', sources: [], doubtful: [], notes: {} });
  // Sources and doubts come back too (only real web addresses, only comics it holds).
  const back = cleanProposal({ name: 'B', comicIds: ['x', 'y'], missing: [{ title: 'M', before: 'y', doubtful: true }], doubtful: ['y', 'z'],
    sources: [{ title: 'CMRO', url: 'https://cmro.travis-starnes.com/reading_order.php?ro=1' }, { title: 'Bad', url: 'javascript:alert(1)' }, { url: 'http://comicbookherald.com/x' }] });
  assert.deepEqual(back.doubtful, ['y']);
  assert.deepEqual(back.missing, [{ title: 'M', before: 'y', doubtful: true }]);
  assert.deepEqual(back.sources, [{ title: 'CMRO', url: 'https://cmro.travis-starnes.com/reading_order.php?ro=1' }, { title: 'comicbookherald.com/x', url: 'http://comicbookherald.com/x' }]);
  assert.equal(cleanProposal({ name: 'A', comicIds: [] }), null);
  assert.equal(cleanProposal({ name: '', comicIds: ['x'] }), null);
  assert.equal(cleanProposal({ name: 'A', comicIds: ['x'], state: 'weird' }).state, 'pending');
});

test('reading-order collections are kept, backed up, and keep their order and gaps as comics come and go', () => {
  const storage = memory(), s = new LibraryStore({ storage });
  s.upsertComics([comic('a'), comic('b'), comic('c'), comic('d')]);
  const manual = s.createCollection('By hand'); s.setCollectionComics(manual.id, ['d', 'a']);
  const made = s.saveOrderedCollection({ name: 'Civil War', comicIds: ['c', 'unknown', 'a', 'b'], missing: [{ title: 'Front Line #1', before: 'a' }, { title: 'Before unknown', before: 'unknown' }, { title: 'End', before: '' }, { title: '' }] });
  assert.equal(made.ordered, true); assert.deepEqual(made.comicIds, ['c', 'a', 'b']);
  assert.deepEqual(made.missing, [{ title: 'Front Line #1', before: 'a' }, { title: 'Before unknown', before: 'a' }, { title: 'End', before: '' }]);
  assert.equal(s.state.collections.find(c => c.id === manual.id).ordered, undefined, 'collections made by hand stay as they were');
  // Kept as it is, and in a backup.
  const again = new LibraryStore({ storage }); again.load();
  assert.deepEqual(again.state.collections.find(c => c.id === made.id), made);
  const restored = new LibraryStore({ storage: memory() }); restored.importBackup(s.exportBackup());
  assert.deepEqual(restored.state.collections.find(c => c.id === made.id), made);
  // A comic leaves the library: what came before it moves on to the next comic.
  s.removeComic('a');
  assert.deepEqual(s.state.collections.find(c => c.id === made.id).missing.map(m => m.before), ['b', 'b', '']);
  // Edited by hand: the order is kept, new ones go at the end.
  s.setCollectionComics(made.id, ['c', 'b', 'd']);
  assert.deepEqual(s.state.collections.find(c => c.id === made.id).comicIds, ['c', 'b', 'd']);
  s.setCollectionComics(made.id, ['c', 'd']);
  assert.deepEqual(s.state.collections.find(c => c.id === made.id).missing.map(m => m.before), ['d', 'd', '']);
  // Replaced by a new order (the assistant's update), same collection.
  const updated = s.saveOrderedCollection({ id: made.id, name: 'Civil War (full)', comicIds: ['d', 'c'], missing: [] });
  assert.equal(updated.id, made.id); assert.equal(updated.name, 'Civil War (full)'); assert.deepEqual(updated.comicIds, ['d', 'c']); assert.deepEqual(updated.missing, []);
  assert.equal(s.state.collections.length, 2);
  assert.throws(() => s.saveOrderedCollection({ name: 'Empty', comicIds: ['nope'] }), /library/);
  assert.throws(() => s.saveOrderedCollection({ name: '', comicIds: ['c'] }), /Name/);
  // A file that moved in MEGA (a new identity) keeps its place and its gaps.
  s.saveOrderedCollection({ id: made.id, name: 'Civil War', comicIds: ['c', 'd'], missing: [{ title: 'Gap', before: 'd' }] });
  s.reconcileLibrary([{ prefix: 'Marvel', comics: [comic('b'), comic('c'), { ...comic('d'), id: 'd2', path: 'Marvel/Moved' }] }]);
  const moved = s.state.collections.find(c => c.id === made.id);
  assert.deepEqual(moved.comicIds, ['c', 'd2']); assert.deepEqual(moved.missing, [{ title: 'Gap', before: 'd2' }]);
  assert.deepEqual(s.state.collections.find(c => c.id === manual.id).comicIds, ['d2']);
});

test('a checked reading order keeps its sources; the AI decides every item, and old "to check" marks are never shown', () => {
  const comics = byId([comic('id-a'), comic('id-b'), comic('id-c')]);
  const byRef = new Map([['c1', 'id-a'], ['c2', 'id-b'], ['c3', 'id-c']]);
  const { proposal } = proposeCollection({ name: 'Secret Wars', sources: [{ title: 'Comic Book Herald', url: 'https://www.comicbookherald.com/secret-wars' }, 'https://metron.cloud/series/1/', 'ftp://nope', 'https://metron.cloud/series/1/'],
    order: [{ ref: 'c1' }, { missing: 'Secret Wars #0', sure: false }, { ref: 'c2', sure: false }, { ref: 'c3', sure: true }, { missing: 'Epilogue', sure: false }] }, { byRef, comicsById: comics });
  assert.deepEqual(proposal.doubtful, [], 'a "sure" the AI may still send is ignored');
  assert.deepEqual(proposal.missing, [{ title: 'Secret Wars #0', before: 'id-b' }, { title: 'Epilogue', before: '' }]);
  assert.deepEqual(proposal.sources.map(s => s.url), ['https://www.comicbookherald.com/secret-wars', 'https://metron.cloud/series/1/']);
  assert.equal(proposal.sources[1].title, 'metron.cloud/series/1/', 'an address without a title shows the address');
  const storage = memory(), s = new LibraryStore({ storage });
  s.upsertComics([comic('id-a'), comic('id-b'), comic('id-c')]);
  // (As an older version saved it, with items marked "to check": the data is kept, never shown.)
  const made = s.saveOrderedCollection({ name: proposal.name, comicIds: proposal.comicIds, missing: [{ ...proposal.missing[0], doubtful: true }, proposal.missing[1]], sources: proposal.sources, doubtful: ['id-b', 'not-here'] });
  assert.deepEqual(made.doubtful, ['id-b']); assert.equal(made.sources.length, 2);
  assert.deepEqual(made.missing[0], { title: 'Secret Wars #0', before: 'id-b', doubtful: true });
  assert.ok(collectionItems(made, comics).every(item => !('doubtful' in item)), 'nothing is shown as doubtful');
  const again = new LibraryStore({ storage }); again.load();
  assert.deepEqual(again.state.collections.find(c => c.id === made.id), made, 'kept on the device');
  const restored = new LibraryStore({ storage: memory() }); restored.importBackup(s.exportBackup());
  assert.deepEqual(restored.state.collections.find(c => c.id === made.id), made, 'kept in a backup');
  // The doubtful comic moves in MEGA (a new identity): still doubtful.
  s.reconcileLibrary([{ prefix: 'Marvel', comics: [comic('id-a'), { ...comic('id-b'), id: 'id-b2', path: 'Marvel/Moved' }, comic('id-c')] }]);
  assert.deepEqual(s.state.collections.find(c => c.id === made.id).doubtful, ['id-b2']);
  // It leaves the collection: no doubt left behind. A new order without checks has none.
  s.setCollectionComics(made.id, ['id-a', 'id-c']);
  assert.equal(s.state.collections.find(c => c.id === made.id).doubtful, undefined);
  const plain = s.saveOrderedCollection({ id: made.id, name: 'Secret Wars', comicIds: ['id-a'], missing: [] });
  assert.equal(plain.sources, undefined); assert.equal(plain.doubtful, undefined);
});

test('reading tips for big volumes: proposal, library, a moved file, a backup, a confirmation', () => {
  const comics = byId([comic('id-a'), comic('id-b'), comic('id-c')]);
  const byRef = new Map([['c1', 'id-a'], ['c2', 'id-b'], ['c3', 'id-c']]);
  const { proposal } = proposeCollection({ name: 'Days of Future Past', order: [
    { ref: 'c1', note: '  Só os capítulos 8 a 12 (Uncanny X-Men #141 a #145).\n O resto são outras histórias. ', chapter: '8', page: 186 },
    { ref: 'c2', note: 'Leia inteira.', page: 0, noteSure: false },
    { ref: 'c3', note: '   ', chapter: '2', page: 30 },
    { missing: 'Uncanny X-Men #146', note: 'ignored for missing issues' }] }, { byRef, comicsById: comics });
  assert.deepEqual(proposal.notes, {
    'id-a': { text: 'Só os capítulos 8 a 12 (Uncanny X-Men #141 a #145). O resto são outras histórias.', chapter: '8', page: 186 },
    'id-b': { text: 'Leia inteira.' } }, 'a page must be 1 or more; an empty tip is no tip; the AI decides the tip (no noteSure)');
  assert.equal(cleanNote({ text: 'x'.repeat(400) }).text.length, 300);
  assert.equal(cleanNote({ text: 'ok', page: 3.5 }).page, undefined);
  const storage = memory(), s = new LibraryStore({ storage });
  s.upsertComics([comic('id-a'), comic('id-b'), comic('id-c')]);
  // (A tip an older version marked "to check" keeps its data, never shown.)
  const older = { ...proposal.notes, 'id-b': { text: 'Leia inteira.', doubtful: true } };
  const made = s.saveOrderedCollection({ name: proposal.name, comicIds: proposal.comicIds, missing: proposal.missing, notes: { ...older, 'not-here': { text: 'x' } } });
  assert.deepEqual(made.notes, older, 'only for comics it holds');
  assert.deepEqual(collectionItems(made, comics)[1].note, { text: 'Leia inteira.' }, 'shown without a doubt');
  assert.deepEqual(collectionItems(made, new Map([['id-a', comic('id-a')], ['id-b', comic('id-b')], ['id-c', comic('id-c')]])).map(item => item.note?.page ?? item.note?.text ?? null), [186, 'Leia inteira.', null, null]);
  const restored = new LibraryStore({ storage: memory() }); restored.importBackup(s.exportBackup());
  assert.deepEqual(restored.state.collections.find(c => c.id === made.id).notes, older, 'kept in a backup');
  // The tip follows a file moved in MEGA.
  s.reconcileLibrary([{ prefix: 'Marvel', comics: [{ ...comic('id-a'), id: 'id-a2', path: 'Marvel/Moved' }, comic('id-b'), comic('id-c')] }]);
  assert.deepEqual(Object.keys(s.state.collections.find(c => c.id === made.id).notes).sort(), ['id-a2', 'id-b']);
  // He confirms the doubtful tip; the comic leaving the collection takes its tip.
  assert.equal(s.confirmInCollection(made.id, { noteFor: 'id-b' }), true);
  assert.deepEqual(s.state.collections.find(c => c.id === made.id).notes['id-b'], { text: 'Leia inteira.' });
  assert.equal(s.confirmInCollection(made.id, { noteFor: 'id-b' }), false, 'nothing left to confirm');
  s.setCollectionComics(made.id, ['id-b', 'id-c']);
  assert.deepEqual(Object.keys(s.state.collections.find(c => c.id === made.id).notes), ['id-b']);
  s.setCollectionComics(made.id, ['id-c']);
  assert.equal(s.state.collections.find(c => c.id === made.id).notes, undefined, 'no tips left: none kept');
});

test('a backup with a broken reading-order collection is cleaned, not lost', () => {
  const s = new LibraryStore({ storage: memory() }); s.upsertComics([comic('a'), comic('b')]);
  const data = JSON.parse(s.exportBackup());
  data.collections = [{ id: 'collection:x', name: 'Order', comicIds: ['gone', 'b', 'a'], ordered: true, missing: [{ title: 'Gap', before: 'gone' }, { title: 'Bad', before: 'http://x' }, 'junk', { title: 42 }] },
    { id: 'collection:y', name: 'Plain', comicIds: ['a'], ordered: 'yes', missing: [{ title: 'Ignored', before: 'a' }] }];
  s.importBackup(JSON.stringify(data));
  const order = s.state.collections.find(c => c.id === 'collection:x'), plain = s.state.collections.find(c => c.id === 'collection:y');
  assert.deepEqual(order.comicIds, ['b', 'a']); assert.deepEqual(order.missing, [{ title: 'Gap', before: 'b' }, { title: 'Bad', before: '' }]);
  assert.equal(plain.ordered, undefined); assert.equal(plain.missing, undefined);
});

test('tips written later for a reading order: kept with when they were looked at, in backups; new orders come looked at', () => {
  const storage = memory(), s = new LibraryStore({ storage });
  s.upsertComics([comic('id-a'), comic('id-b')]);
  const old = s.saveOrderedCollection({ name: 'Old saga', comicIds: ['id-a', 'id-b'] });
  assert.equal(old.tipsAt, undefined, 'made before tips: not looked at');
  const before = [...old.comicIds];
  const tipped = s.setCollectionTips(old.id, { 'id-a': { text: 'Leia inteira.' }, 'gone': { text: 'x' } });
  assert.deepEqual(tipped.notes, { 'id-a': { text: 'Leia inteira.' } }); assert.ok(Date.parse(tipped.tipsAt) > 0);
  assert.deepEqual(tipped.comicIds, before, 'the order is untouched');
  const restored = new LibraryStore({ storage: memory() }); restored.importBackup(s.exportBackup());
  assert.equal(restored.state.collections.find(c => c.id === old.id).tipsAt, tipped.tipsAt);
  // Nothing big: looked at, no tips.
  const plain = s.setCollectionTips(s.saveOrderedCollection({ name: 'Plain', comicIds: ['id-b'] }).id, {});
  assert.equal(plain.notes, undefined); assert.ok(plain.tipsAt);
  // A new proposal is made with tips in mind; saving it again keeps the mark.
  const fresh = s.saveOrderedCollection({ name: 'New', comicIds: ['id-a'], tipsChecked: true });
  assert.ok(fresh.tipsAt);
  assert.equal(s.saveOrderedCollection({ id: fresh.id, name: 'New', comicIds: ['id-a', 'id-b'] }).tipsAt, fresh.tipsAt);
  assert.throws(() => s.setCollectionTips('nope', {}));
});

test('complements of a proposed order are marked, and "Only essentials" leaves them out with the missing issues kept in place', () => {
  const comics = byId([comic('a'), comic('b'), comic('c'), comic('d')]);
  const byRef = new Map([['c1', 'a'], ['c2', 'b'], ['c3', 'c'], ['c4', 'd']]);
  const { proposal } = proposeCollection({ name: 'Event', order: [{ ref: 'c1', kind: 'extra', note: 'Leia inteira.' }, { ref: 'c2' }, { missing: 'Event #3' }, { ref: 'c3', kind: 'extra', sure: false },
    { missing: 'Tie-in #1', kind: 'extra' }, { ref: 'c4', kind: 'essential' }] }, { byRef, comicsById: comics });
  assert.deepEqual(proposal.extras, ['a', 'c']);
  assert.deepEqual(proposal.missing, [{ title: 'Event #3', before: 'c' }, { title: 'Tie-in #1', before: 'd', extra: true }]);
  const items = collectionItems(proposal, comics);
  assert.deepEqual(items.map(i => `${i.type === 'comic' ? i.comic.id : i.title}${i.extra ? ' (extra)' : ''}`), ['a (extra)', 'b', 'Event #3', 'c (extra)', 'Tie-in #1 (extra)', 'd']);
  const only = essentialsOnly(proposal);
  assert.deepEqual(only.comicIds, ['b', 'd']);
  assert.deepEqual(only.missing, [{ title: 'Event #3', before: 'd' }], 'the issue placed before a complement goes before the next comic that stays');
  assert.deepEqual(only.doubtful, []); assert.deepEqual(only.notes, {});
  assert.deepEqual(collectionItems(only, comics).map(i => i.type === 'comic' ? i.comic.id : i.title), ['b', 'Event #3', 'd'], 'the same order without the complements');
  // Kept with the chat.
  const kept = cleanProposal({ ...proposal, onlyEssentials: true, extras: ['a', 'c', 'not-in-it'] });
  assert.deepEqual(kept.extras, ['a', 'c']); assert.equal(kept.onlyEssentials, true); assert.equal(kept.missing[1].extra, true);
  // Without complements nothing changes.
  const plain = proposeCollection({ name: 'Plain', order: [{ ref: 'c1' }, { ref: 'c2' }] }, { byRef, comicsById: comics }).proposal;
  assert.equal('extras' in plain, false); assert.equal('extras' in cleanProposal(plain), false);
});

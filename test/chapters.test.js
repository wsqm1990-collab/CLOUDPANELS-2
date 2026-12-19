import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterStarts } from '../src/chapters.js';

const pages = (prefix, from, to, extension = 'jpg') => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i).padStart(2, '0')}.${extension}`);

test('chapters from folders inside the file: one folder per chapter', () => {
  const names = [...pages('X-Men Omnibus v2/Uncanny X-Men 141/', 1, 24), ...pages('X-Men Omnibus v2/Uncanny X-Men 142/', 1, 22), ...pages('X-Men Omnibus v2/Uncanny X-Men 143/', 1, 23)];
  assert.deepEqual(chapterStarts(names), [{ page: 1, label: 'Uncanny X-Men 141' }, { page: 25, label: 'Uncanny X-Men 142' }, { page: 47, label: 'Uncanny X-Men 143' }]);
  // One shared folder only: no chapters.
  assert.deepEqual(chapterStarts(pages('X-Men Omnibus v2/', 1, 60)), []);
});

test('chapters from page names that carry the issue or chapter', () => {
  const names = [...pages('Uncanny X-Men 141 - ', 1, 24), ...pages('Uncanny X-Men 142 - ', 1, 22)];
  assert.deepEqual(chapterStarts(names), [{ page: 1, label: 'Uncanny X-Men 141' }, { page: 25, label: 'Uncanny X-Men 142' }]);
  const manga = [...Array.from({ length: 18 }, (_, i) => `c007_p${String(i + 1).padStart(3, '0')}.png`), ...Array.from({ length: 20 }, (_, i) => `c008_p${String(i + 1).padStart(3, '0')}.png`)];
  assert.deepEqual(chapterStarts(manga), [{ page: 1, label: 'c007' }, { page: 19, label: 'c008' }]);
});

test('no chapters are made up: plain numbers, one name for all, a cover and credits page', () => {
  assert.deepEqual(chapterStarts(pages('', 1, 400)), []);
  assert.deepEqual(chapterStarts(pages('X-Men Omnibus v02-', 1, 400)), []);
  assert.deepEqual(chapterStarts(['cover.jpg', ...pages('', 1, 30), 'credits.jpg']), []);
  assert.deepEqual(chapterStarts(['a.jpg', 'b.jpg']), [], 'too few pages');
  // The same name again later is not a chapter of its own.
  assert.deepEqual(chapterStarts([...pages('A - ', 1, 5), ...pages('B - ', 1, 5), ...pages('A - ', 6, 9)]), []);
});

test('ComicInfo bookmarks come first, in page order, numbered from 1', () => {
  const names = pages('', 1, 100);
  assert.deepEqual(chapterStarts(names, [{ page: 40, label: 'Uncanny X-Men #142' }, { page: 0, label: 'Uncanny X-Men #141' }, { page: 40, label: 'again' }, { page: 500, label: 'out' }, { page: 7, label: '' }]),
    [{ page: 1, label: 'Uncanny X-Men #141' }, { page: 41, label: 'Uncanny X-Men #142' }]);
  assert.deepEqual(chapterStarts(names, [{ page: 3, label: 'only one' }]), [], 'one bookmark is not a list of chapters');
});

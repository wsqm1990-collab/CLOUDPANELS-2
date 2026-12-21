import test from 'node:test';
import assert from 'node:assert/strict';
import { tipStretches, tipPosition, stretchLeft, shortChapter } from '../src/tip-pages.js';
import { cleanNote } from '../src/collection-order.js';

test('a tip\'s stretches: its separate parts, or its one part, in page order', () => {
  assert.deepEqual(tipStretches(null), []);
  assert.deepEqual(tipStretches({ text: 'Read it all.' }), [], 'a tip without pages marks nothing');
  assert.deepEqual(tipStretches({ text: 'x', page: 26, endPage: 43, chapter: 'Uncanny X-Men #142' }), [{ page: 26, endPage: 43, chapter: 'Uncanny X-Men #142' }]);
  assert.deepEqual(tipStretches({ text: 'x', page: 5 }), [{ page: 5, endPage: null, chapter: '' }], 'only a start when its end is not known');
  assert.deepEqual(tipStretches({ text: 'x', page: 5, endPage: 43, parts: [{ page: 120, endPage: 140, chapter: '#145' }, { page: 5, endPage: 43, chapter: '#141' }, { page: 'x' }, { page: 120, endPage: 150 }] }),
    [{ page: 5, endPage: 43, chapter: '#141' }, { page: 120, endPage: 140, chapter: '#145' }]);
});

test('where a page stands: inside a part (its place in it), before one, after the last', () => {
  const parts = tipStretches({ text: 'x', parts: [{ page: 26, endPage: 43 }, { page: 120, endPage: 140 }] });
  assert.deepEqual(tipPosition(parts, 3), { kind: 'before', index: 0, part: parts[0] });
  assert.deepEqual(tipPosition(parts, 26), { kind: 'inside', index: 0, part: parts[0], at: 1, of: 18 });
  assert.deepEqual(tipPosition(parts, 34), { kind: 'inside', index: 0, part: parts[0], at: 9, of: 18 });
  assert.deepEqual(tipPosition(parts, 43), { kind: 'inside', index: 0, part: parts[0], at: 18, of: 18 });
  assert.deepEqual(tipPosition(parts, 44), { kind: 'before', index: 1, part: parts[1] }, 'between parts: the next one');
  assert.deepEqual(tipPosition(parts, 141), { kind: 'after', index: 1, part: parts[1] });
  const start = tipStretches({ text: 'x', page: 5 });
  assert.equal(tipPosition(start, 5).kind, 'start');
  assert.equal(tipPosition(start, 9), null, 'past a start whose end is not known: nothing to say');
  assert.equal(tipPosition([], 5), null);
});

test('a part ends on a page turn forward past its last page (one or two pages), not on a jump', () => {
  const parts = tipStretches({ text: 'x', parts: [{ page: 26, endPage: 43 }, { page: 120, endPage: 140 }] });
  assert.deepEqual(stretchLeft(parts, 43, 44), { index: 0, part: parts[0], next: parts[1] });
  assert.deepEqual(stretchLeft(parts, 42, 44), { index: 0, part: parts[0], next: parts[1] }, 'two pages at once (a spread)');
  assert.deepEqual(stretchLeft(parts, 140, 141), { index: 1, part: parts[1], next: null }, 'the last part: the tip is over');
  assert.equal(stretchLeft(parts, 44, 43), null, 'going back says nothing');
  assert.equal(stretchLeft(parts, 30, 60), null, 'a jump says nothing');
  assert.equal(stretchLeft(parts, 30, 31), null);
  assert.equal(stretchLeft(tipStretches({ text: 'x', page: 5 }), 5, 6), null, 'no end known: nothing');
});

test('the name on a part\'s first page in the page strip is short', () => {
  assert.equal(shortChapter('Uncanny X-Men #142'), '#142');
  assert.equal(shortChapter('Superman # 75'), '#75');
  assert.equal(shortChapter('8'), '8');
  assert.equal(shortChapter('The Death of Superman'), 'The Death o…');
  assert.equal(shortChapter(''), '');
});

test('a tip keeps its separate parts; the first is also its page, end and chapter', () => {
  const note = cleanNote({ text: 'Leia as págs. 26 a 43 (#142) e 120 a 140 (#145).', parts: [{ page: 120, endPage: 140, chapter: 'Uncanny X-Men #145' }, { page: 26, endPage: 43, chapter: 'Uncanny X-Men #142' }, { page: 50, endPage: 40 }, { page: 26, endPage: 30 }] });
  assert.deepEqual(note, { text: 'Leia as págs. 26 a 43 (#142) e 120 a 140 (#145).', chapter: 'Uncanny X-Men #142', page: 26, endPage: 43,
    parts: [{ page: 26, endPage: 43, chapter: 'Uncanny X-Men #142' }, { page: 120, endPage: 140, chapter: 'Uncanny X-Men #145' }] });
  assert.deepEqual(cleanNote({ text: 'x', page: 5, endPage: 9, parts: [{ page: 5, endPage: 9 }] }), { text: 'x', page: 5, endPage: 9 }, 'one part is just the page and end');
  assert.deepEqual(cleanNote({ text: 'x', page: 5, endPage: 9, parts: 'nope' }), { text: 'x', page: 5, endPage: 9 });
});

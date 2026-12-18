import test from 'node:test';
import assert from 'node:assert/strict';
import { lastRead, keepList, autoOfflinePlan } from '../src/auto-offline.js';

const MB = 1024 * 1024;
const comic = (id, size = 50 * MB) => ({ id, name: id + '.cbz', size, source: 'mega', format: 'cbz' });
const series = ['n1', 'n2', 'n3', 'n4', 'n5'].map(id => comic(id));
const nextAfter = current => series[series.findIndex(c => c.id === current.id) + 1] || null;

test('what is kept: the comic being read and the next two, in its order', () => {
  const progress = { n2: { status: 'reading', updatedAt: '2026-12-18T10:00:00Z' }, n1: { status: 'finished', updatedAt: '2026-12-17T10:00:00Z' } };
  assert.equal(lastRead(series, progress).id, 'n2');
  assert.equal(lastRead(series, {}), null);
  assert.deepEqual(keepList(series[1], nextAfter, progress).map(c => c.id), ['n2', 'n3', 'n4']);
  // Finished and closed: only the next ones. Open on the screen: it stays too.
  assert.deepEqual(keepList(series[0], nextAfter, progress).map(c => c.id), ['n2', 'n3']);
  assert.deepEqual(keepList(series[0], nextAfter, progress, { open: true }).map(c => c.id), ['n1', 'n2', 'n3']);
  // The end of the order, an order going round, a failing order: no more than there is.
  assert.deepEqual(keepList(series[4], nextAfter, {}).map(c => c.id), ['n5']);
  assert.deepEqual(keepList(series[0], () => series[0], {}).map(c => c.id), ['n1']);
  assert.deepEqual(keepList(series[0], () => { throw new Error('no'); }, {}).map(c => c.id), ['n1']);
  assert.deepEqual(keepList(null, nextAfter, {}), []);
  assert.deepEqual(keepList(series[0], nextAfter, {}, { count: 4 }).map(c => c.id), ['n1', 'n2', 'n3', 'n4', 'n5']);
});

test('the plan downloads what is wanted within the room, and never touches the comics he saved', () => {
  const keep = [series[1], series[2], series[3]];
  // Nothing on the device yet, room for two of them.
  assert.deepEqual(autoOfflinePlan({ keep, limit: 120 * MB }).download.map(c => c.id), ['n2', 'n3']);
  // His own copy of n3 stays and does not count against the room; n2 and n4 come.
  const saved = new Map([['n3', { size: 50 * MB, savedAt: 1 }], ['old', { size: 400 * MB, savedAt: 2 }]]);
  const plan = autoOfflinePlan({ keep, saved, auto: new Set(), limit: 120 * MB });
  assert.deepEqual(plan.download.map(c => c.id), ['n2', 'n4']); assert.deepEqual(plan.remove, []);
  // A comic bigger than the whole room is left to be read online; the next ones still come.
  assert.deepEqual(autoOfflinePlan({ keep: [comic('huge', 900 * MB), series[2]], limit: 500 * MB }).download.map(c => c.id), ['n3']);
});

test('its own copies: finished ones go, gone ones go, old ones give way to the next comics', () => {
  const saved = new Map([['n1', { size: 50 * MB, savedAt: 1 }], ['gone', { size: 50 * MB, savedAt: 2 }], ['x1', { size: 50 * MB, savedAt: 3 }], ['x2', { size: 50 * MB, savedAt: 4 }], ['mine', { size: 50 * MB, savedAt: 0 }]]);
  const auto = new Set(['n1', 'gone', 'x1', 'x2', 'not-on-device']);
  const progress = { n1: { status: 'finished' }, mine: { status: 'finished' } };
  const plan = autoOfflinePlan({ keep: [series[1], series[2], series[3]], saved, auto, progress, exists: id => id !== 'gone', limit: 150 * MB });
  assert.deepEqual(plan.remove, ['n1', 'gone', 'x1', 'x2'], 'finished, gone, then the oldest to make room');
  assert.deepEqual(plan.download.map(c => c.id), ['n2', 'n3', 'n4']);
  assert.ok(!plan.remove.includes('mine'), 'a comic he saved himself is never removed, even finished');
  // With room enough, an unfinished copy not wanted now stays (he may come back to it).
  const roomy = autoOfflinePlan({ keep: [series[1]], saved, auto, progress, exists: id => id !== 'gone', limit: 1000 * MB });
  assert.deepEqual(roomy.remove, ['n1', 'gone']); assert.deepEqual(roomy.download.map(c => c.id), ['n2']);
});

test('a smaller room lets the least wanted copies go; a wanted copy already there is not downloaded again', () => {
  const saved = new Map([['n2', { size: 50 * MB, savedAt: 5 }], ['n3', { size: 50 * MB, savedAt: 6 }], ['n4', { size: 50 * MB, savedAt: 7 }]]);
  const auto = new Set(['n2', 'n3', 'n4']);
  const plan = autoOfflinePlan({ keep: [series[1], series[2], series[3]], saved, auto, limit: 100 * MB });
  assert.deepEqual(plan.remove, ['n4']); assert.deepEqual(plan.download, []);
  assert.deepEqual(autoOfflinePlan({ keep: [series[1]], saved, auto, limit: 0 }).remove.sort(), ['n2', 'n3', 'n4'], 'no room: all of its copies go');
});

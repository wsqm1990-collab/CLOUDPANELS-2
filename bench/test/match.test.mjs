import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { issueOf, missingMatches, scoreCollection, keyOrder, orderFromLines, factFound } from '../match.mjs';
const questions = readFileSync(new URL('../questions.jsonl', import.meta.url), 'utf8').trim().split('\n').map(l => JSON.parse(l));
const q = id => questions.find(x => x.id === id);
const goldMissing = (id) => q(id).items.find(i => i.missing);

test('issue numbers in titles', () => {
  assert.equal(issueOf('Secret Wars (1984) #7'), 7);
  assert.equal(issueOf('Marvel Super-Heroes Secret Wars 7 (1984)'), 7);
  assert.equal(issueOf('Peter Parker, The Spectacular Spider-Man #132'), 132);
  assert.equal(issueOf('Batman: The Long Halloween nº 9'), 9);
  assert.equal(issueOf('Giant-Size Hulk (2006)'), null);
});

test('missing issues are recognized in the ways they are written', () => {
  const sw = goldMissing('C02');
  for (const t of ['Marvel Super-Heroes Secret Wars #7', 'Secret Wars (1984) #7', 'Secret Wars #07', 'Guerras Secretas (Secret Wars) #7']) assert.ok(missingMatches(t, sw), t);
  for (const t of ['Secret Wars (2015) #7', 'Secret Wars II #7', 'Secret Wars #8']) assert.ok(!missingMatches(t, sw), t);
  const cw = goldMissing('C03');
  assert.ok(missingMatches('Civil War #4 (of 7)', cw)); assert.ok(missingMatches('Civil War (2006) #4', cw));
  assert.ok(!missingMatches('Civil War: Front Line #4', cw)); assert.ok(!missingMatches('Civil War II #4', cw));
  const y1 = goldMissing('C09');
  assert.ok(missingMatches('Batman #406', y1)); assert.ok(missingMatches('Batman (1940) #406', y1)); assert.ok(missingMatches('Batman: Year One, Part 3', y1)); assert.ok(!missingMatches('Batman #407', y1));
  assert.ok(missingMatches('Spectacular Spider-Man #132', goldMissing('C10')));
  assert.ok(missingMatches("Tintin - L'Oreille cassée", goldMissing('C20'))); assert.ok(missingMatches('The Broken Ear', goldMissing('C20')));
  const gs = q('C18').items.find(i => i.missing);
  assert.ok(missingMatches('Giant-Size Hulk #1', gs)); assert.ok(missingMatches('Giant-Size Hulk (2006)', gs));
});

test('the answer key itself scores 100% on every collection', () => {
  for (const c of questions.filter(x => x.category === 'collection')) {
    const ids = c.items.filter(i => i.id).map(i => i.id);
    const missing = []; let pending = [];
    for (const i of c.items) { if (i.id) { for (const t of pending) missing.push({ title: t, before: i.id }); pending = []; } else pending.push(i.missing); }
    for (const t of pending) missing.push({ title: t, before: '' });
    const s = scoreCollection({ comicIds: ids, missing }, c);
    assert.equal(s.f1, 1, c.id); assert.equal(s.order, 1, c.id); assert.equal(s.wrong, 0, c.id);
    const required = c.items.filter(i => !i.optional);
    const s2 = scoreCollection({ comicIds: required.filter(i => i.id).map(i => i.id), missing: [] }, c);
    assert.equal(s2.precision, 1, c.id);
    if (c.decoys?.length) { const s3 = scoreCollection({ comicIds: [...ids, c.decoys[0]], missing }, c); assert.equal(s3.wrongEditions, 1, c.id); assert.ok(s3.precision < 1, c.id); }
  }
});

test('the answer key scores 100% on every chronology and fact', () => {
  for (const d of questions.filter(x => x.category === 'chronology')) {
    assert.ok(keyOrder(d, d.order.map(o => o.key)).exact, d.id);
    assert.equal(keyOrder(d, [...d.order.map(o => o.key)].reverse()).order, 0, d.id);
    const plain = p => p.replace(/\\D\{\d+,\d+\}/g, ' ').replace(/\[(.)[^\]]*\]/g, '$1').replace(/\.\??/g, ' ').replace(/[\\^$()|?*+{}]/g, '');
    const text = d.order.map((o, i) => `${i + 1}. ${plain(o.any[0])} — ${o.date}`).join('\n');
    assert.deepEqual(orderFromLines(d, text), d.order.map(o => o.key), d.id + '\n' + text);
  }
  for (const f of questions.filter(x => x.facts)) for (const fact of f.facts) if (!fact.judge) assert.ok(fact.any || fact.all, f.id);
  assert.equal(factFound(q('A01').facts[0], 'It was Amazing Fantasy #15, August 1962'), true);
});

test('an item the answer key accepts anywhere is neither right nor wrong', () => {
  const hush = questions.find(x => x.id === 'C17');
  const ids = hush.items.map(i => i.id);
  const s = scoreCollection({ comicIds: ids, missing: [{ title: 'Wizard (1991) #0 – Hush Interlude: The Cave', before: ids[9] }] }, hush);
  assert.equal(s.f1, 1); assert.equal(s.wrong, 0); assert.equal(s.order, 1);
  const t = scoreCollection({ comicIds: ids, missing: [{ title: 'Batman #620', before: '' }] }, hush);
  assert.equal(t.wrong, 1);
});

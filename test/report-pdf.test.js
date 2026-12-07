import test from 'node:test';
import assert from 'node:assert/strict';
import { reportPdf, reportLines, wrapLines, printable, PDF_COLUMNS, PDF_ROWS } from '../src/report-pdf.js';

const latin1 = bytes => Buffer.from(bytes).toString('latin1');

// The objects a PDF's table says it holds, each checked to start where the table says.
function checkedObjects(bytes) {
  const text = latin1(bytes);
  assert.ok(text.startsWith('%PDF-1.7\n'), 'a PDF header');
  assert.ok(text.endsWith('%%EOF\n'), 'a PDF ending');
  const start = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.equal(text.slice(start, start + 5), 'xref\n', 'startxref points at the table');
  const [, first, count] = text.slice(start).match(/^xref\n(\d+) (\d+)\n/);
  assert.equal(Number(first), 0);
  const rows = text.slice(start).split('\n').slice(2, 2 + Number(count));
  rows.slice(1).forEach((row, index) => {
    assert.match(row, /^\d{10} 00000 n $/);
    const offset = Number(row.slice(0, 10));
    assert.equal(text.slice(offset, offset + `${index + 1} 0 obj\n`.length), `${index + 1} 0 obj\n`, `object ${index + 1} is where the table says`);
  });
  // Every stream is as long as it says.
  for (const match of text.matchAll(/\/Length (\d+)[^\n]*\nstream\n/g)) {
    const from = match.index + match[0].length, length = Number(match[1]);
    assert.equal(text.slice(from + length, from + length + 10), '\nendstream', 'a stream ends where its length says');
  }
  return text;
}

test('a short report: one page, readable text, the exact report attached', () => {
  const report = JSON.stringify({ app: 'CloudPanels', note: 'ação — “ok” → done (1) \\ end', emoji: '😀' });
  const bytes = reportPdf({ title: 'CloudPanels — report', lines: ['# Heading', 'Página 1 (de 2) \\ fim', 'tab\there'], attachment: report, created: new Date('2026-12-07T23:30:00Z') });
  const text = checkedObjects(bytes);
  assert.match(text, /\/Type \/Pages \/Kids \[\d+ 0 R\] \/Count 1/);
  assert.match(text, /\/BaseFont \/Courier-Bold/);
  assert.match(text, /\(Heading\) Tj/, 'the heading, without its marker');
  assert.match(text, /\(P\\341gina 1 \\\(de 2\\\) \\\\ fim\) Tj/, 'accents as font bytes, ( ) \\ escaped');
  assert.match(text, /\(tab    here\) Tj/);
  assert.match(text, /\/Title \(CloudPanels \\227 report\)/);
  assert.match(text, /\/CreationDate \(D:20261207233000Z\)/);
  assert.match(text, /\/EmbeddedFiles << \/Names \[\(report\.json\) \d+ 0 R\] >>/);
  assert.match(text, /\(1 \/ 1\) Tj/, 'page numbers');
  // The attachment keeps the report byte for byte (UTF-8, emoji and all).
  const head = text.match(/\/Type \/EmbeddedFile [^\n]*\/Length (\d+) >>\nstream\n/);
  const from = head.index + head[0].length, exact = Buffer.from(report, 'utf8');
  assert.equal(Number(head[1]), exact.length);
  assert.deepEqual(Buffer.from(bytes.slice(from, from + exact.length)), exact);
  // Outside the attachment the file is plain ASCII (after the binary marker line).
  const before = Buffer.from(bytes.slice(15, from)), after = Buffer.from(bytes.slice(from + exact.length));
  for (const part of [before, after]) assert.ok(part.every(byte => byte === 10 || (byte >= 32 && byte < 127)));
});

test('a long report: wrapped to the page, over as many pages as it needs', () => {
  const long = 'x'.repeat(PDF_COLUMNS * 2 + 5), words = Array.from({ length: 60 }, (_, n) => `word${n}`).join(' ');
  const rows = wrapLines(['  ' + long, words, '', '# A heading that is long ' + 'y'.repeat(PDF_COLUMNS)]);
  assert.ok(rows.every(row => row.text.length <= PDF_COLUMNS), 'no line past the edge');
  assert.equal(rows[0].text.length, PDF_COLUMNS); assert.match(rows[1].text, /^ {4}x+$/, 'a broken line goes on indented');
  const wordRows = rows.filter(row => /word/.test(row.text));
  assert.ok(wordRows.length >= 2 && wordRows.every(row => /^(word\d+ ?)+$/.test(row.text.trim())), 'broken between words');
  assert.ok(rows.filter(row => row.bold).length >= 2, 'every piece of a heading is bold');
  assert.ok(rows.some(row => row.text === ''), 'empty lines stay');
  const lines = Array.from({ length: PDF_ROWS * 2 + 3 }, (_, n) => `line ${n}`);
  const text = checkedObjects(reportPdf({ lines }));
  assert.match(text, /\/Count 3/);
  assert.match(text, /\(3 \/ 3\) Tj/);
  assert.match(text, new RegExp(`\\(line ${PDF_ROWS * 2 + 2}\\) Tj`));
  // Nothing to print still makes a (blank) page, and no attachment means none listed.
  const empty = checkedObjects(reportPdf());
  assert.match(empty, /\/Count 1/); assert.doesNotMatch(empty, /EmbeddedFile/);
});

test('what the font cannot print is spelled or marked', () => {
  assert.equal(printable('ação ½ €…—'), 'ação ½ €…—');
  assert.equal(printable('a → b ≥ c d'), 'a -> b >= c d');
  assert.equal(printable('日本 😀\u0001x'), '?? ?x');
  assert.equal(printable(null), '');
});

test('the report as lines: what it is, the problems (newest first), then all of it', () => {
  const report = { app: 'CloudPanels', version: 'IPAD · 0.9.57', entries: [
    { at: '2026-12-07T23:05:31.000Z', where: 'ended-unexpectedly', message: 'The app ended without going to the background first.', extra: '{"reader":{"page":12}}', version: 'IPAD · 0.9.57' },
    { at: '2026-12-07T22:00:00.000Z', where: 'cloud-sync', code: 'BUSY', message: 'busy', stack: 'push | pull' }],
  speed: { uptime: 600000, library: { comics: 1234, sync: true, mega: false } } };
  const lines = reportLines(report, { made: new Date('2026-12-07T23:30:00Z'), device: 'iPad' });
  assert.equal(lines[0], '# CloudPanels - diagnostic report');
  assert.match(lines[1], /^Version: IPAD · 0\.9\.57 - iPad - made 2026-12-07 \d\d:30:00$/);
  assert.match(lines[2], /1234 comics - sync account on - MEGA not connected - app open for 10 min/);
  const problems = lines.indexOf('# Problems recorded, newest first: 2');
  assert.ok(problems > 0);
  assert.match(lines[problems + 1], /ended-unexpectedly {2}\(IPAD · 0\.9\.57\)$/);
  assert.equal(lines[problems + 2], '   The app ended without going to the background first.');
  assert.equal(lines[problems + 3], '   {"reader":{"page":12}}');
  assert.match(lines[problems + 4], /cloud-sync {2}\[BUSY\]/);
  assert.ok(lines.includes('   at push | pull'));
  const whole = lines.indexOf('# The whole report');
  assert.deepEqual(JSON.parse(lines.slice(whole + 1).join('\n')), report, 'all of it, as it is');
  assert.ok(reportLines(null).includes('None.'));
});

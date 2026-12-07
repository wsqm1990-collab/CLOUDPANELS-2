// The diagnostics report as a PDF anyone can open and send: A4 pages of plain
// text to read, and the report's exact text attached inside (report.json), so
// nothing is lost to line wrapping. Small and self-contained (no library).

const PAGE_WIDTH = 595.28, PAGE_HEIGHT = 841.89, MARGIN_X = 36, MARGIN_Y = 40;
const SIZE = 8.5, LEADING = 10.6;
/** Characters on a line (Courier: every character is 0.6 of the size wide). */
export const PDF_COLUMNS = Math.floor((PAGE_WIDTH - 2 * MARGIN_X) / (SIZE * 0.6));
/** Lines on a page. */
export const PDF_ROWS = Math.floor((PAGE_HEIGHT - 2 * MARGIN_Y - 14) / LEADING);

// The standard fonts are encoded as Windows-1252: Latin-1 as it is, and these
// few others in the gap below it. Anything else becomes "?" ("→" becomes "->").
const CP1252 = new Map(Object.entries({ '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f }));
const SPELLED = new Map(Object.entries({ '→': '->', '←': '<-', '⇒': '=>', '≥': '>=', '≤': '<=', '✓': 'v', '✗': 'x', ' ': ' ', ' ': ' ', ' ': ' ' }));

/** The text as it can be printed: one character per byte of the font. */
export function printable(text) {
  let out = '';
  for (const character of String(text ?? '')) {
    const code = character.codePointAt(0);
    if (character === '\t') out += '    ';
    else if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff) || CP1252.has(character)) out += character;
    else if (SPELLED.has(character)) out += SPELLED.get(character);
    else if (code >= 0x20) out += '?';
  }
  return out;
}

const byteOf = character => CP1252.get(character) ?? character.charCodeAt(0);
// A PDF string: the font's bytes, with ( ) \ escaped and anything outside plain
// ASCII written as an octal escape (the file itself stays plain ASCII).
function pdfString(text) {
  let out = '(';
  for (const character of text) {
    const byte = byteOf(character);
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) out += '\\' + character;
    else if (byte < 0x20 || byte > 0x7e) out += '\\' + byte.toString(8).padStart(3, '0');
    else out += character;
  }
  return out + ')';
}

/**
 * Lines broken to fit the page: at a space near the end of the line when there
 * is one, otherwise exactly at the edge. A line starting with "# " is a heading
 * (printed in bold), and so is every piece of it.
 */
export function wrapLines(lines, columns = PDF_COLUMNS) {
  const rows = [];
  for (const line of lines) {
    for (const part of String(line ?? '').split('\n')) {
      const heading = part.startsWith('# ');
      let rest = printable(heading ? part.slice(2) : part);
      const indent = heading ? '' : (rest.match(/^ */)[0].length < columns / 3 ? rest.match(/^ */)[0] + '  ' : '');
      let first = true;
      do {
        const width = first ? columns : columns - indent.length;
        let piece = rest.slice(0, width);
        if (rest.length > width) {
          const space = piece.lastIndexOf(' ');
          if (space > width * 0.6) piece = piece.slice(0, space + 1);
        }
        rows.push({ text: (first ? '' : indent) + piece.replace(/ +$/, ''), bold: heading });
        rest = rest.slice(piece.length); first = false;
      } while (rest.length);
    }
  }
  return rows;
}

const encoder = new TextEncoder();
const date = moment => {
  const at = moment instanceof Date && !Number.isNaN(moment.getTime()) ? moment : new Date(0);
  return `D:${at.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;
};

/**
 * The PDF's bytes. `lines`: the text to print (see wrapLines). `attachment`:
 * text kept exactly, as an attached file named `attachmentName`.
 */
export function reportPdf({ title = 'CloudPanels', lines = [], attachment = '', attachmentName = 'report.json', created = new Date() } = {}) {
  const rows = wrapLines(lines);
  const pages = [];
  for (let start = 0; start < rows.length || pages.length === 0; start += PDF_ROWS) pages.push(rows.slice(start, start + PDF_ROWS));
  const attached = attachment ? encoder.encode(String(attachment)) : null;

  // Objects in order: 1 catalog, 2 pages, 3-4 fonts, 5 information, 6-7 the
  // attachment (when there is one), then for each page its page and its text.
  const objects = [];
  const add = body => { objects.push(body); return objects.length; };
  const catalog = add(null), tree = add(null);
  const regular = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');
  const info = add(`<< /Title ${pdfString(printable(title))} /Producer (CloudPanels) /CreationDate (${date(created)}) >>`);
  let names = '';
  if (attached) {
    const file = add({ head: `<< /Type /EmbeddedFile /Subtype /application#2Fjson /Params << /Size ${attached.length} /ModDate (${date(created)}) >> /Length ${attached.length} >>`, data: attached });
    const name = pdfString(printable(attachmentName));
    const spec = add(`<< /Type /Filespec /F ${name} /UF ${name} /Desc (The exact report) /EF << /F ${file} 0 R >> >>`);
    names = ` /Names << /EmbeddedFiles << /Names [${name} ${spec} 0 R] >> >>`;
  }
  const kids = [];
  pages.forEach((page, index) => {
    let text = `BT\n/F1 ${SIZE} Tf\n${LEADING} TL\n${MARGIN_X} ${(PAGE_HEIGHT - MARGIN_Y - SIZE).toFixed(2)} Td\n`;
    let boldNow = false;
    for (const row of page) {
      if (row.bold !== boldNow) { text += `/F${row.bold ? 2 : 1} ${SIZE} Tf\n`; boldNow = row.bold; }
      text += `${pdfString(row.text)} Tj T*\n`;
    }
    text += `ET\nBT\n/F1 7 Tf\n${(PAGE_WIDTH - MARGIN_X - 60).toFixed(2)} ${(MARGIN_Y - 16).toFixed(2)} Td\n${pdfString(`${index + 1} / ${pages.length}`)} Tj\nET\n`;
    const content = add({ head: `<< /Length ${text.length} >>`, data: encoder.encode(text) });
    kids.push(add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> >> /Contents ${content} 0 R >>`));
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R${names} >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map(kid => `${kid} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  // The file: header, objects (their places noted), the table of places, trailer.
  const chunks = [], offsets = [];
  let length = 0;
  const write = part => { const bytes = typeof part === 'string' ? encoder.encode(part) : part; chunks.push(bytes); length += bytes.length; };
  write('%PDF-1.7\n'); write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  objects.forEach((body, index) => {
    offsets.push(length);
    write(`${index + 1} 0 obj\n`);
    if (typeof body === 'string') write(`${body}\n`);
    else { write(`${body.head}\nstream\n`); write(body.data); write('\nendstream\n'); }
    write('endobj\n');
  });
  const table = length;
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) write(`${String(offset).padStart(10, '0')} 00000 n \n`);
  write(`trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
  return out;
}

const pad = value => String(value).padStart(2, '0');
const when = value => {
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? String(value ?? '') : `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
};
const shown = value => typeof value === 'string' ? value : JSON.stringify(value);

/**
 * The report (as the app makes it for Settings → Diagnostics) as lines to
 * read: what it is, the problems recorded (newest first), then all of it.
 */
export function reportLines(report, { made = new Date(), device = '' } = {}) {
  const value = report && typeof report === 'object' ? report : {};
  const entries = Array.isArray(value.entries) ? value.entries : [];
  const library = value.speed?.library || {};
  const lines = [
    '# CloudPanels - diagnostic report',
    `Version: ${value.version || '?'}${device ? ` - ${device}` : ''} - made ${when(made)}`,
    `Library: ${library.comics ?? '?'} comics - sync account ${library.sync ? 'on' : 'off'} - MEGA ${library.mega ? 'connected' : 'not connected'} - app open for ${Math.round((value.speed?.uptime || 0) / 60000)} min`,
    'Only error messages, timings and counts: no passwords, keys, comic names or comic files.',
    'The exact report is attached inside this PDF as report.json.',
    '',
    `# Problems recorded, newest first: ${entries.length}`,
  ];
  if (!entries.length) lines.push('None.');
  for (const entry of entries) {
    lines.push(`${when(entry?.at)}  ${entry?.where || '?'}${entry?.code ? `  [${entry.code}]` : ''}${entry?.version ? `  (${entry.version})` : ''}`);
    if (entry?.message) lines.push(`   ${shown(entry.message)}`);
    if (entry?.extra) lines.push(`   ${shown(entry.extra)}`);
    if (entry?.stack) lines.push(`   at ${shown(entry.stack)}`);
  }
  lines.push('', '# The whole report');
  lines.push(...JSON.stringify(value, null, 1).split('\n'));
  return lines;
}

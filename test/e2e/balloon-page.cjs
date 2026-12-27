// A comic with drawn balloons for the browser tests (translator, Who is this?):
// one page, hatched like a drawing, with three white balloons with lettering.
const zlib = require('zlib');

// ---- A page with balloons: 1040 x 1600, hatched like a drawing, three white balloons with lettering.
const WIDTH = 1040, HEIGHT = 1600;
const GLYPHS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], G: ['01111', '10000', '10000', '10011', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'], I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'], N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'], Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
};
// Balloons: centre and radii in pixels, and their lettering.
const BALLOONS = [
  { cx: 780, cy: 220, rx: 200, ry: 70, words: ['WHERE ARE', 'THEY GOING?'] },
  { cx: 780, cy: 390, rx: 200, ry: 70, words: ['SOMETHING', 'IS WRONG'] },
  { cx: 300, cy: 900, rx: 220, ry: 80, words: ['IT IS MAGIC'] },
];
function drawPage() {
  const data = Buffer.alloc(WIDTH * HEIGHT * 4);
  const set = (x, y, [r, g, b]) => { if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return; const o = (y * WIDTH + x) * 4; data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255; };
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) set(x, y, (x + y) % 9 < 2 || (x * 7 + y * 13) % 97 === 0 ? [25, 25, 25] : [128, 128, 128]);
  for (const { cx, cy, rx, ry, words } of BALLOONS) {
    for (let y = Math.floor(cy - ry - 3); y <= cy + ry + 3; y++) for (let x = Math.floor(cx - rx - 3); x <= cx + rx + 3; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d <= 1) set(x, y, [255, 255, 255]); else if (d <= 1.12) set(x, y, [0, 0, 0]);
    }
    words.forEach((line, row) => {
      let x = Math.round(cx - line.length * 7); const y = cy - (words.length * 22) / 2 + row * 22;
      for (const char of line) {
        const glyph = GLYPHS[char];
        if (glyph) glyph.forEach((bits, gy) => [...bits].forEach((bit, gx) => { if (bit === '1') for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) set(x + gx * 2 + dx, y + gy * 2 + dy, [10, 10, 10]); }));
        x += 14;
      }
    });
  }
  return data;
}
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = bytes => { let c = 0xffffffff; for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(rgba) {
  const raw = Buffer.alloc((WIDTH * 4 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) rgba.copy(raw, y * (WIDTH * 4 + 1) + 1, y * WIDTH * 4, (y + 1) * WIDTH * 4);
  const chunk = (type, body) => { const length = Buffer.alloc(4), crc = Buffer.alloc(4), typed = Buffer.concat([Buffer.from(type, 'latin1'), body]); length.writeUInt32BE(body.length); crc.writeUInt32BE(crc32(typed)); return Buffer.concat([length, typed, crc]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// A CBZ (a zip with its pages stored as they are).
function cbz(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const [name, body] of files) {
    const crc = crc32(body), named = Buffer.from(name, 'latin1');
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(body.length, 22); local.writeUInt16LE(named.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(body.length, 24); central.writeUInt16LE(named.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, named, body); centrals.push(central, named); offset += 30 + named.length + body.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

module.exports = { WIDTH, HEIGHT, BALLOONS, drawPage, png, cbz };

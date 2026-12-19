// Small files for the browser tests, made here: a PNG page and a CBZ (stored,
// with an optional ComicInfo.xml), so no real comic is ever needed.
const zlib = require('zlib');

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = bytes => { let c = 0xffffffff; for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** A page: a plain picture with stripes in the given colour (width × height). */
function png(width = 600, height = 900, [r, g, b] = [90, 120, 160]) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = y * (width * 4 + 1) + 1 + x * 4, stripe = (x + y) % 40 < 3;
    raw[o] = stripe ? 20 : r; raw[o + 1] = stripe ? 20 : g; raw[o + 2] = stripe ? 20 : b; raw[o + 3] = 255;
  }
  const chunk = (type, body) => { const length = Buffer.alloc(4), crc = Buffer.alloc(4), typed = Buffer.concat([Buffer.from(type, 'latin1'), body]); length.writeUInt32BE(body.length); crc.writeUInt32BE(crc32(typed)); return Buffer.concat([length, typed, crc]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A stored ZIP from [[name, bytes], …]. */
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

/**
 * A comic of `pages` pages, with a ComicInfo.xml when `info` is given ({ Series, Volume, Number, Year, Publisher, Title }).
 * chapters: [[folder name, pages], …] puts the pages in one folder per chapter (a big volume).
 * bookmarks: [[page (0 = the first), label], …] chapter bookmarks in the ComicInfo.xml.
 */
function comicFile({ pages = 3, info = null, colour, chapters = null, bookmarks = null } = {}) {
  const page = png(600, 900, colour);
  const files = chapters ? chapters.flatMap(([folder, count]) => Array.from({ length: count }, (_, i) => [`${folder}/${String(i + 1).padStart(3, '0')}.png`, page]))
    : Array.from({ length: pages }, (_, i) => [`${String(i + 1).padStart(3, '0')}.png`, page]);
  const marks = bookmarks ? `<Pages>${bookmarks.map(([image, label]) => `<Page Image="${image}" Bookmark="${label}"/>`).join('')}</Pages>` : '';
  if (info) files.push(['ComicInfo.xml', Buffer.from(`<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo>${Object.entries(info).map(([tag, value]) => `<${tag}>${value}</${tag}>`).join('')}${marks}</ComicInfo>`, 'utf8')]);
  return cbz(files);
}

module.exports = { crc32, png, cbz, comicFile };

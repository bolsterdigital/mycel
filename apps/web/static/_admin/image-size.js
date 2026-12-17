// The width and height a JPEG, PNG, WebP or AVIF file states in its header, read without decoding
// a pixel. The browser's scale-down (`shrink-image.js`) asks this first: a photo within
// the limit goes up byte for byte without being decoded, and a photo over it that the browser then
// cannot decode is refused with the limit, because its size is known. `null` when the header is
// not one of these or is cut off; the server, which reads every header, then decides.
// Rejected: decoding every chosen image to learn its size (a 4000 x 3000 photo costs 48 MB and a
// re-encode it does not need), and refusing every file the browser cannot decode (a small image
// the server reads fine would be turned away by the browser's limits).

/** Enough for a JPEG's EXIF, ICC and XMP segments before its frame header; more is unusual. */
export const HEAD_BYTES = 1024 * 1024;

const ascii = (bytes, at, text) => [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));
const u16be = (b, at) => (b[at] << 8) | b[at + 1];
const u32be = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const u16le = (b, at) => b[at] | (b[at + 1] << 8);
const u24le = (b, at) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
const size = (width, height) => (width > 0 && height > 0 ? { width, height } : null);

function jpeg(b) {
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    // Fill bytes before a marker, and markers without a length (RSTn, TEM).
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += 2;
      continue;
    }
    // Every start-of-frame (baseline, progressive, lossless, arithmetic), not DHT, JPG or DAC.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return size(u16be(b, at + 7), u16be(b, at + 5));
    if (marker === 0xd9 || marker === 0xda) return null;
    at += 2 + u16be(b, at + 2);
  }
  return null;
}

function png(b) {
  if (b.length < 24 || !ascii(b, 12, 'IHDR')) return null;
  return size(u32be(b, 16), u32be(b, 20));
}

function webp(b) {
  if (b.length < 30) return null;
  if (ascii(b, 12, 'VP8X')) return size(1 + u24le(b, 24), 1 + u24le(b, 27));
  if (ascii(b, 12, 'VP8L') && b[20] === 0x2f) {
    const width = 1 + (((b[22] & 0x3f) << 8) | b[21]);
    const height = 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6));
    return size(width, height);
  }
  if (ascii(b, 12, 'VP8 ')) return size(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
  return null;
}

/**
 * An AVIF's `ispe` boxes: one per image item, the primary image's the largest (a grid's tiles and
 * a thumbnail are smaller). Scanning for the box type beats walking `meta/iprp/ipco`, which this
 * needs no more of.
 */
function avif(b) {
  let best = null;
  for (let at = 4; at + 16 <= b.length; at++) {
    if (b[at] !== 0x69 || !ascii(b, at, 'ispe')) continue;
    const found = size(u32be(b, at + 8), u32be(b, at + 12));
    if (found && (!best || found.width * found.height > best.width * best.height)) best = found;
  }
  return best;
}

/** The size in the header of `bytes`, the start of an image file, or null. */
export function sizeOf(bytes) {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpeg(bytes);
  if (ascii(bytes, 0, '\x89PNG\r\n\x1a\n')) return png(bytes);
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) return webp(bytes);
  if (ascii(bytes, 4, 'ftyp')) return avif(bytes);
  return null;
}

/** The size a chosen file states, read from its first megabyte. */
export async function imageSize(file) {
  try {
    return sizeOf(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
  } catch {
    return null;
  }
}

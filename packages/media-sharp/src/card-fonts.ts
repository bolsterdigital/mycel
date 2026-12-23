// The fonts of the generated images: one static file per catalogue key at its regular weight
// (docs/reference/fonts.md § The share card), read once per process. satori takes the bytes; the
// chart image needs outlines and widths per character, which `cardLetters` reads with fontkitten
// (MIT, one small dependency, reads WOFF2; datavis draws its own PNGs with it, so the same words
// break at the same place). Exit: the interface it fills has three members (`FrameFont`).
//
// The catalogue files are Latin subsets without ş, ł, č or →, and a chart is full of names. Such a
// character comes from `fonts/fallback`, Inter with the extended Latin, Greek, Cyrillic and common
// signs, scaled to the font it stands in. What that lacks too becomes the font's own empty box:
// never `<text>`, which would be drawn in whatever font the host has, or in none in the container.
//
// Rejected: `@shuding/opentype.js`, already here under satori (a beta fork, no WOFF2, no types);
// harfbuzzjs (also there: shaping in WebAssembly for text that needs none, and no WOFF2); fontkit
// (six dependencies for the same three members); and satori for the whole chart (it lays out boxes,
// the chart core has already placed every line).

import { readFileSync } from 'node:fs';
import { create, type Font } from 'fontkitten';
import type { FrameFont } from '@mycel/chart';
import type { FontKey } from '@mycel/core';

const files = new Map<string, Buffer>();
/** The bytes of a catalogue font's card file, or of the fallback. */
export function cardFont(key: FontKey | 'fallback'): Buffer {
  let found = files.get(key);
  if (!found) {
    found = readFileSync(new URL(`../fonts/${key}/card.woff2`, import.meta.url));
    files.set(key, found);
  }
  return found;
}

const parsed = new Map<string, Font>();
function parse(key: FontKey | 'fallback'): Font {
  let found = parsed.get(key);
  if (!found) {
    const font = create(cardFont(key));
    if (!('glyphForCodePoint' in font)) throw new Error(`${key}: a collection, not a font`);
    found = font;
    parsed.set(key, found);
  }
  return found;
}

/** Characters that shape or join their neighbours and draw nothing themselves. */
const INVISIBLE = /[\p{Cc}\p{Cf}\u{FE00}-\u{FE0F}]/gu;

/** A catalogue font as the chart core measures and draws it, with the fallback behind it. */
export function cardLetters(key: FontKey): FrameFont {
  const own = parse(key);
  const fallback = parse('fallback');
  const scale = own.unitsPerEm / fallback.unitsPerEm;
  return {
    unitsPerEm: own.unitsPerEm,
    glyphsForString: (text) =>
      // Composed, so an e followed by an accent finds the é both fonts have.
      Array.from(text.normalize('NFC').replace(INVISIBLE, ''), (character) => {
        const code = /\s/.test(character) ? 0x20 : character.codePointAt(0)!;
        if (own.hasGlyphForCodePoint(code)) return own.glyphForCodePoint(code);
        const glyph = fallback.glyphForCodePoint(code);
        return {
          // The box is a drawing here, not a sign that the line needs another font.
          id: glyph.id || -1,
          advanceWidth: glyph.advanceWidth * scale,
          path: {
            transform: (a, b, c, d, e, f) =>
              glyph.path.transform(a * scale, b * scale, c * scale, d * scale, e, f),
          },
        };
      }),
  };
}

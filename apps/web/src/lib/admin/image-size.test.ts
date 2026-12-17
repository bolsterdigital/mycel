// The header reader of the browser's scale-down against files a real encoder wrote: a
// photo within the limit must never be decoded, and one over it must be recognised whatever its
// format, so a wrong size here either sends a 50 MP photo whole or scales one that needed nothing.
import { describe, expect, it } from 'vitest';
import sharp, { type Sharp } from 'sharp';
import { sizeOf } from '../../../static/_admin/image-size.js';

const pixels = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } });

describe('sizeOf', () => {
  it.each([
    ['jpeg', (s: Sharp) => s.jpeg()],
    ['progressive jpeg', (s: Sharp) => s.jpeg({ progressive: true })],
    ['png', (s: Sharp) => s.png()],
    ['lossy webp', (s: Sharp) => s.webp()],
    ['lossless webp', (s: Sharp) => s.webp({ lossless: true })],
    ['avif', (s: Sharp) => s.avif({ effort: 0 })],
  ])('reads the size of a %s', async (_, encode) => {
    const bytes = new Uint8Array(await encode(pixels(5001, 37)).toBuffer());
    expect(sizeOf(bytes)).toEqual({ width: 5001, height: 37 });
  });

  it('reads a WebP with alpha (VP8X)', async () => {
    const bytes = await sharp({
      create: { width: 4097, height: 3, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } },
    })
      .webp()
      .toBuffer();
    expect(sizeOf(new Uint8Array(bytes))).toEqual({ width: 4097, height: 3 });
  });

  it('finds the frame of a JPEG behind its EXIF and ICC segments', async () => {
    const bytes = await pixels(4100, 20)
      .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'x'.repeat(30_000) } } })
      .withIccProfile('p3')
      .jpeg()
      .toBuffer();
    expect(sizeOf(new Uint8Array(bytes))).toEqual({ width: 4100, height: 20 });
  });

  it('knows nothing of a GIF, a PDF or a header cut off', async () => {
    const gif = new Uint8Array(await pixels(10, 10).gif().toBuffer());
    const png = new Uint8Array(await pixels(10, 10).png().toBuffer());
    expect(sizeOf(gif)).toBeNull();
    expect(sizeOf(new TextEncoder().encode('%PDF-1.7\n%%EOF'))).toBeNull();
    expect(sizeOf(png.slice(0, 20))).toBeNull();
  });
});

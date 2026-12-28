// The ImageProcessor contract against a real sharp, from committed fixtures
// (`fixtures/make-fixtures.mjs` says how they were made). What matters most: a rendered file
// carries no EXIF at all (a GPS position must not survive an upload), the orientation is applied
// before that, a decompression bomb is refused without being decoded, and an opened image is at
// most `maxEdge` on its longest side and renders what the source would have rendered.

import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MAX_PIXELS, MAX_STORED_EDGE, type ImageFormat, type RenderOptions } from '@mycel/core';
import { createSharpProcessor } from './index.js';

const fixture = (name: string) =>
  readFile(new URL(`../fixtures/${name}`, import.meta.url)).then((b) => new Uint8Array(b));

/** The tags of IFD0 and of the GPS IFD in a JPEG's EXIF segment; null when there is none. */
function exifTags(jpeg: Uint8Array): { ifd0: number[]; gps: number[] } | null {
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
  for (let at = 2; at + 4 < jpeg.length;) {
    const marker = view.getUint16(at);
    const length = view.getUint16(at + 2);
    if (marker === 0xffe1 && String.fromCharCode(...jpeg.subarray(at + 4, at + 8)) === 'Exif') {
      const tiff = at + 10;
      const le = view.getUint16(tiff) === 0x4949;
      const u16 = (o: number) => view.getUint16(tiff + o, le);
      const u32 = (o: number) => view.getUint32(tiff + o, le);
      const tags = (ifd: number) =>
        Array.from({ length: u16(ifd) }, (_, i) => u16(ifd + 2 + i * 12));
      const ifd0 = tags(u32(4));
      const gpsEntry = ifd0.indexOf(0x8825);
      const gps = gpsEntry < 0 ? [] : tags(u32(u32(4) + 2 + gpsEntry * 12 + 8));
      return { ifd0, gps };
    }
    if (marker === 0xffda) break;
    at += 2 + length;
  }
  return null;
}

describe('sharp ImageProcessor', () => {
  const processor = createSharpProcessor();
  /** Open as the core does, then render once. */
  const render = async (
    source: Uint8Array,
    { width, format }: Omit<RenderOptions, 'stripMetadata'>,
    from = processor,
    opened: ImageFormat = 'jpeg'
  ) =>
    (await from.open(source, { format: opened, maxEdge: MAX_STORED_EDGE })).render({
      width,
      format,
      stripMetadata: true,
    });

  it('the fixture really carries an orientation, a camera make and a GPS position', async () => {
    const tags = exifTags(await fixture('exif-orientation-gps.jpg'));
    expect(tags?.ifd0).toEqual(expect.arrayContaining([0x010f, 0x0112, 0x8825]));
    expect(tags?.gps).toEqual(expect.arrayContaining([1, 2, 3, 4]));
  });

  it('probes the size a viewer sees: after the EXIF orientation', async () => {
    expect(await processor.probe(await fixture('exif-orientation-gps.jpg'))).toEqual({
      format: 'jpeg',
      width: 20,
      height: 40,
      pages: 1,
    });
  });

  it('renders with the orientation applied and no metadata left', async () => {
    const source = await fixture('exif-orientation-gps.jpg');
    for (const format of ['jpeg', 'webp', 'avif'] as const) {
      const out = await render(source, { width: 20, format });
      expect(out).toMatchObject({ width: 20, height: 40 });
      const meta = await sharp(out.bytes).metadata();
      expect(meta, format).toMatchObject({ width: 20, height: 40 });
      expect(meta.orientation ?? 1, format).toBe(1);
      expect(meta.exif, `${format} keeps EXIF`).toBeUndefined();
      expect(meta.xmp, `${format} keeps XMP`).toBeUndefined();
      expect(meta.icc, `${format} keeps an ICC profile`).toBeUndefined();
    }
    const jpeg = await render(source, { width: 20, format: 'jpeg' });
    expect(exifTags(jpeg.bytes)).toBeNull();
    // Turned clockwise: the red left half of the stored pixels is now the top.
    const { data } = await sharp(jpeg.bytes).raw().toBuffer({ resolveWithObject: true });
    const [r, , b] = [data[0]!, data[1]!, data[2]!];
    expect(r).toBeGreaterThan(200);
    expect(b).toBeLessThan(60);
  });

  it('scales down to the requested width and never up', async () => {
    const source = await fixture('exif-orientation-gps.jpg');
    expect(await render(source, { width: 10, format: 'webp' })).toMatchObject({
      width: 10,
      height: 20,
    });
    expect(await render(source, { width: 640, format: 'webp' })).toMatchObject({
      width: 20,
      height: 40,
    });
  });

  it('opens an image at most maxEdge on its longest side, either way round, never larger', async () => {
    const make = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 3, background: '#357' } })
        .jpeg({ progressive: true })
        .toBuffer()
        .then((b) => new Uint8Array(b));
    const open = async (bytes: Uint8Array, maxEdge: number) => {
      const image = await processor.open(bytes, { format: 'jpeg', maxEdge });
      const original = await image.render({
        width: image.width,
        format: 'jpeg',
        stripMetadata: true,
      });
      expect(await sharp(original.bytes).metadata()).toMatchObject({
        width: image.width,
        height: image.height,
      });
      return [image.width, image.height];
    };
    expect(await open(await make(400, 200), 100)).toEqual([100, 50]);
    expect(await open(await make(150, 300), 100)).toEqual([50, 100]);
    expect(await open(await make(100, 100), 100)).toEqual([100, 100]);
    expect(await open(await make(80, 40), 100)).toEqual([80, 40]);
  });

  it('opens a progressive JPEG of the maximum size to MAX_STORED_EDGE, and renders from it', async () => {
    // 10,000 x 5,000 is exactly MAX_PIXELS: the largest upload the core lets through.
    const [w, h] = [10_000, MAX_PIXELS / 10_000];
    const bytes = new Uint8Array(
      await sharp({ create: { width: w, height: h, channels: 3, background: '#a52' } })
        .jpeg({ progressive: true })
        .toBuffer()
    );
    expect(await processor.probe(bytes)).toMatchObject({ width: w, height: h });
    const image = await processor.open(bytes, { format: 'jpeg', maxEdge: MAX_STORED_EDGE });
    expect([image.width, image.height]).toEqual([MAX_STORED_EDGE, MAX_STORED_EDGE / 2]);
    const variant = await image.render({ width: 1920, format: 'avif', stripMetadata: true });
    expect(variant).toMatchObject({ width: 1920, height: 960 });
  }, 30_000);

  it('renders from the opened pixels what it would have rendered from the source', async () => {
    // A wide-gamut photo: the profile is converted to sRGB while opening, as a direct render did.
    const source = new Uint8Array(
      await sharp({ create: { width: 64, height: 48, channels: 3, background: '#e03020' } })
        .withIccProfile('p3')
        .jpeg({ quality: 95 })
        .toBuffer()
    );
    const opened = await render(source, { width: 32, format: 'png' });
    const direct = await sharp(source).resize({ width: 32 }).png().toBuffer();
    const pixels = (b: Uint8Array) => sharp(b).removeAlpha().raw().toBuffer();
    const [a, b] = await Promise.all([pixels(opened.bytes), pixels(direct)]);
    expect(a.length).toBe(b.length);
    const worst = Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
    expect(worst).toBeLessThanOrEqual(2);
    // And the profile was applied: the stored P3 numbers, read without it, are another colour.
    const untagged = await sharp(source, { ignoreIcc: true })
      .resize({ width: 32 })
      .raw()
      .toBuffer();
    expect(Math.abs(a[0]! - untagged[0]!) + Math.abs(a[1]! - untagged[1]!)).toBeGreaterThan(10);
  });

  it('recognises each accepted format by its content, and nothing else', async () => {
    const base = sharp({ create: { width: 4, height: 3, channels: 3, background: '#0a0' } });
    for (const format of ['png', 'webp', 'avif', 'gif', 'jpeg'] as const) {
      const bytes = new Uint8Array(await base.clone().toFormat(format).toBuffer());
      expect(await processor.probe(bytes), format).toEqual({
        format,
        width: 4,
        height: 3,
        pages: 1,
      });
    }
    expect(await processor.probe(new TextEncoder().encode('<svg xmlns="x"/>'))).toBeNull();
    expect(await processor.probe(new TextEncoder().encode('%PDF-1.7'))).toBeNull();
  });

  it('reads the size of a decompression bomb from its header and refuses to decode it', async () => {
    const bomb = await fixture('bomb.png');
    expect(bomb.length).toBeLessThan(64 * 1024);
    const probe = await processor.probe(bomb);
    expect(probe).toEqual({ format: 'png', width: 8000, height: 8000, pages: 1 });
    expect(probe!.width * probe!.height).toBeGreaterThan(MAX_PIXELS);
    await expect(processor.open(bomb, { format: 'png', maxEdge: MAX_STORED_EDGE })).rejects.toThrow(
      /pixel limit/i
    );
  });

  it('counts every frame of an animation: the probe says how many, a GIF render loads them all', async () => {
    // Thirty distinct 200x200 frames: 1.2 MP together, 40 kP as one frame.
    const [w, h, frames] = [200, 200, 30];
    const roll = Buffer.concat(
      await Promise.all(
        Array.from({ length: frames }, (_, i) =>
          sharp({
            create: { width: w, height: h, channels: 4, background: { r: i * 8, g: 0, b: 0 } },
          })
            .raw()
            .toBuffer()
        )
      )
    );
    const gif = new Uint8Array(
      await sharp(roll, { raw: { width: w, height: h * frames, channels: 4, pageHeight: h } })
        .gif()
        .toBuffer()
    );
    expect(await processor.probe(gif)).toEqual({
      format: 'gif',
      width: w,
      height: h,
      pages: frames,
    });
    const small = createSharpProcessor({ maxPixels: 1_000_000 });
    await expect(render(gif, { width: w, format: 'gif' }, small, 'gif')).rejects.toThrow(
      /pixel limit/i
    );
    // A still from it (the thumbnail) decodes the first frame only.
    expect(await render(gif, { width: 160, format: 'webp' }, small, 'gif')).toMatchObject({
      width: 160,
      height: 160,
    });
    // An opened animation keeps every frame, scaled down to fit.
    const fitted = await (
      await processor.open(gif, { format: 'gif', maxEdge: 100 })
    ).render({
      width: 640,
      format: 'gif',
      stripMetadata: true,
    });
    expect(fitted).toMatchObject({ width: 100, height: 100 });
    expect((await sharp(fitted.bytes).metadata()).pages).toBe(frames);
  });

  it('cuts a podcast cover square around the focal point: RGB JPEG, opaque, never enlarged', async () => {
    // Red left, blue right, the right half transparent; orientation 1.
    const half = (background: string | object) =>
      sharp({ create: { width: 200, height: 200, channels: 4, background: background as string } })
        .png()
        .toBuffer();
    const source = await sharp(await half('#ff0000'))
      .extend({ right: 200, background: { r: 0, g: 0, b: 255, alpha: 0 } })
      .withExif({ IFD0: { Copyright: 'secret' } })
      .png()
      .toBuffer();
    const cover = async (x: number, size: number) => {
      const jpeg = await processor.squareCover({
        bytes: new Uint8Array(source),
        focal: { x, y: 0.5 },
        size,
      });
      const { width, height, format, channels, space, exif } = await sharp(jpeg).metadata();
      expect({ format, channels, space, exif }).toEqual({
        format: 'jpeg',
        channels: 3,
        space: 'srgb',
        exif: undefined,
      });
      const { data } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
      return { width, height, first: [...data.subarray(0, 3)] };
    };
    const left = await cover(0, 100);
    expect([left.width, left.height]).toEqual([100, 100]);
    expect(left.first[0]).toBeGreaterThan(240);
    expect(left.first[2]).toBeLessThan(20);
    const right = await cover(1, 900);
    expect([right.width, right.height]).toEqual([200, 200]);
    // Transparent became white, not black.
    for (const channel of right.first) expect(channel).toBeGreaterThan(240);
  });
});

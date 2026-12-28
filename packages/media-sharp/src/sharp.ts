// `ImageProcessor` on sharp (libvips, Apache-2.0; TODO #10). `probe` reads the header only, so a
// decompression bomb is refused by the core's pixel limit before a pixel is decoded; `open` also
// refuses one itself (`limitInputPixels`), so this adapter is safe on its own. `open` decodes a
// still once, applies the EXIF orientation, scales it down to `maxEdge` and keeps the raw pixels;
// every render encodes from those. Renders write no metadata: sharp drops EXIF, XMP, IPTC and ICC
// unless asked to keep them, and nothing here asks (an embedded profile is converted to sRGB
// while decoding). A GIF rendered to GIF keeps its frames; to any other format it is its first
// frame.
//
// Rejected: ImageMagick or a CLI (a process per image and a larger attack surface), squoosh
// (unmaintained), and decoding the upload once per variant (twenty decodes of a 50 MP progressive
// JPEG took 1.6 GB, more than a small web container has). sharp ships prebuilt binaries for
// linux-x64 and arm64 through optional dependencies, so `npm ci --ignore-scripts` (the
// Dockerfile) installs it without a compiler.

import sharp, { type Metadata, type Sharp } from 'sharp';
import { MAX_PIXELS, type ImageFormat, type ImageProcessor, type OpenedImage } from '@mycel/core';
import { renderChartImage } from './chart-image.js';
import { renderShareCard } from './share-card.js';

export interface SharpProcessorOptions {
  /** Refuse to decode an image larger than this many pixels (default: the core's limit). */
  maxPixels?: number;
}

// AVIF at 50, sharp's own default: on the demo's portrait photo 55 gave 62 KB at 1080 px, over
// the 60 KB budget of an image shown 400 px wide; effort 6 instead saved 1 KB for 2.5x the time.
const QUALITY: Record<ImageFormat, (s: Sharp) => Sharp> = {
  avif: (s) => s.avif({ quality: 50, effort: 4 }),
  webp: (s) => s.webp({ quality: 80 }),
  jpeg: (s) => s.jpeg({ quality: 85, mozjpeg: true }),
  png: (s) => s.png({ compressionLevel: 9 }),
  gif: (s) => s.gif(),
};

export function createSharpProcessor({
  maxPixels = MAX_PIXELS,
}: SharpProcessorOptions = {}): ImageProcessor {
  return {
    async probe(bytes) {
      let m: Metadata;
      try {
        // Header only; `limitInputPixels: false` because the caller decides about the size.
        m = await sharp(bytes, { limitInputPixels: false }).metadata();
      } catch {
        return null;
      }
      const format: ImageFormat | null =
        m.format === 'jpeg' || m.format === 'png' || m.format === 'webp' || m.format === 'gif'
          ? m.format
          : m.format === 'heif' && m.compression === 'av1'
            ? 'avif'
            : null;
      // As a viewer sees it: after the EXIF orientation, one page of an animation.
      const width = m.autoOrient?.width ?? m.width;
      const height = m.autoOrient?.height ?? m.height;
      if (!format || !width || !height) return null;
      // Rendering a GIF loads every frame (`animated`), and `limitInputPixels` then counts
      // the whole roll; the core multiplies by `pages` so that refusal is its own, not an error.
      return { format, width, height, pages: Math.max(1, m.pages ?? 1) };
    },

    async open(bytes, { format: source, maxEdge }) {
      // An animation stays a file: decoding every frame to raw pixels would hold the whole roll,
      // and a GIF is rendered twice at most (the file and its thumbnail).
      if (source === 'gif') return openAnimation(bytes, maxEdge, maxPixels);
      const { data, info } = await sharp(bytes, { limitInputPixels: maxPixels })
        .autoOrient()
        .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
        .raw({ depth: 'uchar' })
        .toBuffer({ resolveWithObject: true });
      const raw = { width: info.width, height: info.height, channels: info.channels };
      return {
        width: info.width,
        height: info.height,
        render: ({ width, format }) =>
          encode(sharp(data, { raw }).resize({ width, withoutEnlargement: true }), format),
      };
    },

    shareCard: renderShareCard,

    async squareCover({ bytes, focal, size }) {
      const { data, info } = await sharp(bytes, { limitInputPixels: maxPixels })
        .autoOrient()
        // A podcast client shows no transparency; white is what the page behind a cover shows.
        .flatten({ background: '#ffffff' })
        .toColourspace('srgb')
        .raw({ depth: 'uchar' })
        .toBuffer({ resolveWithObject: true });
      const { width, height, channels } = info;
      const edge = Math.min(width, height);
      const from = (at: number, side: number) =>
        Math.min(Math.max(Math.round(at * side - edge / 2), 0), side - edge);
      const square = sharp(data, { raw: { width, height, channels } })
        .extract({
          left: from(focal.x, width),
          top: from(focal.y, height),
          width: edge,
          height: edge,
        })
        .resize({ width: size, height: size, withoutEnlargement: true })
        .toColourspace('srgb');
      return (await encode(square, 'jpeg')).bytes;
    },
    chartImage: renderChartImage,
  };
}

/** A GIF opened from its file: the size after fitting, every render from the file itself. */
async function openAnimation(
  bytes: Uint8Array,
  maxEdge: number,
  maxPixels: number
): Promise<OpenedImage> {
  const m = await sharp(bytes, { limitInputPixels: false }).metadata();
  const [w, h] = [m.autoOrient?.width ?? m.width, m.autoOrient?.height ?? m.height];
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale));
  return {
    width,
    height: Math.max(1, Math.round(h * scale)),
    render: ({ width: wanted, format }) =>
      encode(
        sharp(bytes, { limitInputPixels: maxPixels, animated: format === 'gif' })
          .autoOrient()
          .resize({ width: Math.min(wanted, width), withoutEnlargement: true }),
        format
      ),
  };
}

async function encode(
  pipeline: Sharp,
  format: ImageFormat
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const { data, info } = await QUALITY[format](pipeline).toBuffer({ resolveWithObject: true });
  return {
    bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.pageHeight ?? info.height,
  };
}

// Prepares a picture for the face detector: upright, in sRGB, scaled to fit a square of `side`
// pixels, padded with black, as raw BGR. The detector then reads pixels only and decodes nothing.
// The cubic kernel and full decoding are part of the measured result (docs/reference/assist.md):
// another way of scaling moves faces near the threshold across it.

import sharp from 'sharp';

export interface FaceCanvas {
  canvas: Uint8Array;
  /** The picture's own size, and how many canvas pixels one of its pixels takes. */
  width: number;
  height: number;
  scale: { x: number; y: number };
}

/** Null when the bytes are no picture, or one with an edge over `maxEdge`. */
export async function faceCanvas(
  bytes: Uint8Array,
  { side, maxEdge }: { side: number; maxEdge: number }
): Promise<FaceCanvas | null> {
  try {
    const { width, height, autoOrient } = await sharp(bytes, {
      limitInputPixels: false,
    }).metadata();
    const [w, h] = [autoOrient?.width ?? width, autoOrient?.height ?? height];
    if (!w || !h || Math.max(w, h) > maxEdge) return null;
    const { data, info } = await sharp(bytes, { limitInputPixels: maxEdge * maxEdge })
      .autoOrient()
      .flatten({ background: '#000' })
      .toColourspace('srgb')
      .resize({
        width: side,
        height: side,
        fit: 'inside',
        withoutEnlargement: true,
        kernel: 'cubic',
        fastShrinkOnLoad: false,
      })
      .raw({ depth: 'uchar' })
      .toBuffer({ resolveWithObject: true });
    const canvas = new Uint8Array(side * side * 3);
    for (let y = 0; y < info.height; y++)
      for (let x = 0; x < info.width; x++) {
        const from = (y * info.width + x) * info.channels;
        const to = (y * side + x) * 3;
        canvas[to] = data[from + 2]!;
        canvas[to + 1] = data[from + 1]!;
        canvas[to + 2] = data[from]!;
      }
    return { canvas, width: w, height: h, scale: { x: info.width / w, y: info.height / h } };
  } catch {
    return null;
  }
}

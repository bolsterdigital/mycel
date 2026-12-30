// The canvas is what the face detector was measured on, so its layout is a contract: blue first,
// the picture in the top left corner, black around it, and never a picture over the limit.

import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { faceCanvas } from './face-canvas.js';

const LIMIT = { side: 640, maxEdge: 1024 };
const picture = (width: number, height: number, background = '#ff8000') =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();

describe('the canvas of the face detector', () => {
  it('fits the picture in the square, blue first, and says how it was scaled', async () => {
    const got = (await faceCanvas(await picture(960, 480), LIMIT))!;
    expect(got).toMatchObject({ width: 960, height: 480 });
    expect(got.scale).toEqual({ x: 640 / 960, y: 320 / 480 });
    expect(got.canvas).toHaveLength(640 * 640 * 3);
    const at = (x: number, y: number) => [...got.canvas.subarray((y * 640 + x) * 3).slice(0, 3)];
    expect(at(639, 319)).toEqual([0x00, 0x80, 0xff]);
    expect(at(0, 320)).toEqual([0, 0, 0]);
  });

  it('never enlarges, and takes a picture in greys or with transparency', async () => {
    const small = (await faceCanvas(await picture(100, 50), LIMIT))!;
    expect(small.scale).toEqual({ x: 1, y: 1 });
    const grey = await sharp(await picture(10, 10, '#808080'))
      .greyscale()
      .png()
      .toBuffer();
    expect([...(await faceCanvas(grey, LIMIT))!.canvas.subarray(0, 3)]).toEqual([128, 128, 128]);
    const clear = await sharp({
      create: {
        width: 10,
        height: 10,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 0 },
      },
    })
      .png()
      .toBuffer();
    expect([...(await faceCanvas(clear, LIMIT))!.canvas.subarray(0, 3)]).toEqual([0, 0, 0]);
  });

  it('has none for a picture over the limit, or for bytes that are no picture', async () => {
    expect(await faceCanvas(await picture(1024, 8), LIMIT)).not.toBeNull();
    expect(await faceCanvas(await picture(1025, 8), LIMIT)).toBeNull();
    expect(await faceCanvas(await picture(8, 1025), LIMIT)).toBeNull();
    expect(await faceCanvas(new Uint8Array([1, 2, 3]), LIMIT)).toBeNull();
  });
});

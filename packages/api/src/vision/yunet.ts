// `VisionModel` on YuNet (OpenCV Zoo, MIT), run by `mycel-detect-faces` (docker/vision) in the
// sandbox of the codec: no network, no secrets, no file but the canvas and the model. One process
// per picture, so what it saw is gone with it; its pixels sit in a directory that is removed.
//
// It always runs confined, so it works in the image and nowhere else; development and CI take the
// fake. Rejected: a run without the sandbox for a developer's machine, which would need the
// program and OpenCV on every one of them.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { OWN_DETECTOR, VISION_MAX_EDGE, type SeenPicture, type VisionModel } from '@mycel/core';
import { faceCanvas } from '@mycel/media-sharp';
import { CodecStopped, codecSandbox, type CodecLimits } from '../video/codec-sandbox.js';

const MIB = 1024 ** 2;
/** The side of the square the program reads; `kSide` in detect-faces.cpp. */
const SIDE = 640;
/**
 * The memory is address space, libraries included, so the kernel holds the whole process under it.
 * Rejected: the program reporting its own peak, which Linux starts at that of the process that
 * started it, here Node.
 */
const LIMITS: CodecLimits = { seconds: 2, memoryBytes: 128 * MIB, outputBytes: 0 };
/** The program's exit codes that are about this picture (detect-faces.cpp). */
const GAVE_UP: Partial<Record<number, 'unreadable' | 'memory'>> = {
  3: 'unreadable',
  4: 'unreadable',
  5: 'memory',
};
const MODEL = '/usr/local/share/mycel/face_detection_yunet_2023mar.onnx';

const Answer = z.strictObject({
  faces: z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])),
});

export function yunetVision({
  root = tmpdir(),
  limits = LIMITS,
}: { root?: string; limits?: CodecLimits } = {}): VisionModel {
  return {
    describe: () => ({ label: OWN_DETECTOR, model: 'yunet-2023mar' }),
    async look({ bytes }): Promise<SeenPicture> {
      const picture = await faceCanvas(bytes, { side: SIDE, maxEdge: VISION_MAX_EDGE });
      if (!picture) return { kind: 'gave-up', reason: 'unreadable' };
      const dir = await mkdtemp(join(root, 'mycel-vision-'));
      try {
        const files = { input: join(dir, 'canvas'), output: join(dir, 'out') };
        await mkdir(files.output);
        await writeFile(files.input, picture.canvas);
        const run = await codecSandbox(dir, limits, { confined: true });
        const { code, stdout } = await run('mycel-detect-faces', [MODEL, files.input], files);
        const reason = GAVE_UP[code];
        if (reason) return { kind: 'gave-up', reason };
        if (code !== 0) throw new Error(`mycel-detect-faces ended with ${code}`);
        const { faces } = Answer.parse(JSON.parse(stdout));
        const { width, height, scale } = picture;
        return {
          kind: 'seen',
          width,
          height,
          faces: faces.map(([x, y, w, h, eyeY, score]) => ({
            x: x / scale.x,
            y: y / scale.y,
            width: w / scale.x,
            height: h / scale.y,
            eyeY: eyeY / scale.y,
            score,
          })),
        };
      } catch (error) {
        if (error instanceof CodecStopped) return { kind: 'gave-up', reason: 'timeout' };
        throw error;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

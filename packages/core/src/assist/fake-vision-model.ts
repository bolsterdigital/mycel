// CI's stand-in for the detector, chosen with `VISION_PROVIDER=fake`; refused in production. It
// answers what a test sets, one certain face in the middle by default, and keeps what crossed the
// boundary so a test can see that only the re-encoded picture did.

import type { SeenPicture, VisionModel } from './ports.js';

const FACE = { x: 440, y: 260, width: 80, height: 100, eyeY: 300, score: 0.99 };

export class FakeVisionModel implements VisionModel {
  readonly requests: Uint8Array[] = [];
  answer: SeenPicture | Error = { kind: 'seen', width: 960, height: 720, faces: [FACE] };
  describe() {
    return { label: 'Fake vision', model: 'fake-faces' };
  }
  look({ bytes }: { bytes: Uint8Array }): Promise<SeenPicture> {
    this.requests.push(bytes);
    return this.answer instanceof Error
      ? Promise.reject(this.answer)
      : Promise.resolve(structuredClone(this.answer));
  }
}

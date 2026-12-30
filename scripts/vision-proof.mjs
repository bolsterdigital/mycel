// Proof of the face detector in the image it ships in: the real program, OpenCV and model, inside
// the real sandbox, as the image's own user. Run by the `image` job of verify.yml; by hand:
//
//   docker build -t mycel:ci . && docker run --rm --network none -e PROOF_SECRET=x \
//     -v "$PWD/scripts/vision-proof.mjs:/vision-proof.mjs:ro" \
//     -v "$PWD/packages/api/starter/other:/pictures:ro" \
//     --entrypoint node mycel:ci /vision-proof.mjs
//
// What the sandbox itself refuses (secrets, network, signals) is audio-proof.mjs's subject and the
// same code; here it is asked once, that this program runs under it at all. How well the crops
// keep heads is measured on labelled photos that are not ours to publish (docs/reference/assist.md).

import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sharp = createRequire('/app/packages/media-sharp/package.json')('sharp');
const { yunetVision } = await import('/app/packages/api/dist/vision/yunet.js');

const root = await mkdtemp(join(tmpdir(), 'proof-'));
const MIB = 1024 ** 2;
const variant = async (name) =>
  sharp(await readFile(`/pictures/${name}`))
    .resize({ width: 960, height: 1024, fit: 'inside', withoutEnlargement: true })
    .webp()
    .toBuffer();
const [people, chairs] = [await variant('audience.avif'), await variant('chairs.avif')];

const vision = yunetVision({ root });
const seen = await vision.look({ bytes: people });
assert.equal(seen.kind, 'seen');
assert.ok(seen.faces.length > 0, 'an audience has faces');
for (const { x, y, width, height, eyeY, score } of seen.faces) {
  assert.ok(x > -width && y > -height && x < seen.width && y < seen.height, 'in the picture');
  assert.ok(eyeY > y && eyeY < y + height, 'the eyes are in the face');
  assert.ok(score >= 0.5 && score <= 1);
}
const empty = await vision.look({ bytes: chairs });
assert.deepEqual(empty.faces, [], 'chairs have none');
console.log(`faces: ${seen.faces.length} in the audience, none in the chairs`);

const limited = (limits) =>
  yunetVision({ root, limits: { seconds: 2, memoryBytes: 128 * MIB, outputBytes: 0, ...limits } });
const large = await sharp({ create: { width: 1025, height: 10, channels: 3, background: '#fff' } })
  .png()
  .toBuffer();
for (const bytes of [Buffer.from('no picture'), large])
  assert.deepEqual(await vision.look({ bytes }), { kind: 'gave-up', reason: 'unreadable' });
assert.deepEqual(await limited({ seconds: 0.01 }).look({ bytes: people }), {
  kind: 'gave-up',
  reason: 'timeout',
});
assert.deepEqual(await limited({ memoryBytes: 64 * MIB }).look({ bytes: people }), {
  kind: 'gave-up',
  reason: 'memory',
});
assert.deepEqual(await readdir(root), [], 'no picture stays behind');
await rm(root, { recursive: true });
console.log('gave up: unreadable, too large, out of time, out of memory; nothing left behind');

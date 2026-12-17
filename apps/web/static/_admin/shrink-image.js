// The browser's half of the photo limit (owner decision 2026-12-16): a JPEG, PNG, WebP or
// AVIF larger than the stored edge is scaled down here before it is sent, so a 50 MP photo costs
// the server a 4096 px decode instead of a full one. Every upload goes through it: `send` in
// upload-file.js (the media picker, the library's drop, the edit screen's drop and paste) and
// shrink-input.js (a native file field). Without JavaScript the server scales down as before.
//
// What is kept: the orientation is applied to the pixels (`imageOrientation: 'from-image'`),
// because the canvas writes no EXIF; an embedded colour profile is converted to sRGB while
// decoding, which is what the server does too (media-sharp drops EXIF, XMP, IPTC and ICC from
// every render), so nothing the library would have kept is lost. A browser that cannot write
// the file's own format (AVIF everywhere, WebP in some) writes WebP or PNG, and the name says so.
// GIF, PDF and audio are never touched, nor is a photo within the limit: it goes up byte for byte.
// A photo over the limit that the browser cannot open or scale is refused with the limit and the
// advice to make it smaller first, in the shell's words.
//
// Rejected: scaling in a worker with OffscreenCanvas (not everywhere the admin runs, and a 4096
// canvas takes a fraction of a second), `createImageBitmap`'s own resize options (whether they
// apply before or after the orientation differs per browser), and sending the original when the
// browser fails (the owner's decision: what the browser cannot scale down is refused).

import { imageSize } from './image-size.js';

/** What a browser writes for each scalable type, in order of preference. */
const WRITES = {
  'image/jpeg': ['image/jpeg'],
  'image/png': ['image/png'],
  'image/webp': ['image/webp', 'image/png'],
  'image/avif': ['image/webp', 'image/png'],
};
const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
/** Close to the camera's own; the server re-encodes the stored file once more from these pixels. */
const QUALITY = 0.92;

/**
 * The limit and the refusal, from the admin shell (`data-image-limit`, rendered from
 * MAX_STORED_EDGE, and `data-image-refusal` from the catalog), so this file holds no number and
 * no words. Null outside the shell: then nothing is scaled and the server decides.
 */
export function imageLimit() {
  const shell = document.querySelector('[data-image-limit]');
  const edge = Number(shell?.dataset.imageLimit);
  return shell && edge > 0 ? { edge, refusal: shell.dataset.imageRefusal ?? '' } : null;
}

/**
 * `{ file }` to send, the chosen one or a smaller copy, or `{ refused }` with the words to show.
 * Never rejects.
 */
export async function shrink(file) {
  const limit = imageLimit();
  const writes = WRITES[file.type];
  if (!limit || !writes) return { file };
  const stated = await imageSize(file);
  if (!stated || Math.max(stated.width, stated.height) <= limit.edge) return { file };
  try {
    const smaller = await scale(file, writes, limit.edge);
    if (smaller) return { file: smaller };
  } catch {
    // Not decodable here, or the canvas refused its size: refused below.
  }
  return { refused: limit.refusal };
}

async function scale(file, writes, edge) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  try {
    const factor = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * factor));
    canvas.height = Math.max(1, Math.round(bitmap.height * factor));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const type of writes) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));
      // A browser that cannot write `type` writes PNG instead; only an exact match counts.
      if (blob?.type === type)
        return new File([blob], named(file, type), { type, lastModified: file.lastModified });
    }
    return null;
  } finally {
    bitmap.close();
    // Frees the canvas's pixels now rather than at the next collection.
    canvas.width = canvas.height = 0;
  }
}

/** The chosen name, with the extension of what was written when that is another format. */
function named(file, type) {
  if (type === file.type) return file.name;
  const stem = file.name.replace(/\.[^.]*$/, '') || file.name;
  return `${stem}.${EXTENSION[type]}`;
}

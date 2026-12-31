// Picture files, and the drag that carries them to a page. A test has no file manager to drag
// from, so this sends the events a browser makes of such a drag. Rejected: a file field's
// `setInputFiles`, which skips everything the screen does while files hang over it.
import { type Page } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';

/**
 * A `width` x `height` RGB PNG with a gradient, so the processor has real pixels to render; with
 * `noise` it hardly compresses, for an upload above adapter-node's default body limit.
 */
export function png(width: number, height: number, noise = false): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * (width * 3 + 1) + 1 + x * 3;
      raw[i] = noise ? Math.random() * 256 : (x * 255) / width;
      raw[i + 1] = noise ? Math.random() * 256 : (y * 255) / height;
      raw[i + 2] = noise ? Math.random() * 256 : 128;
    }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export type Upload = { name: string; type: string; bytes: number[] };
export const pngFile = (name: string): Upload => ({
  name,
  type: 'image/png',
  bytes: [...png(400, 300)],
});

/** Drags files over, then drops them on, the middle of the top half of `selector`'s element. */
export function dropOn(page: Page, selector: string, files: Upload[], drop = true) {
  return page.evaluate(
    ({ selector, files, drop }) => {
      const target = document.querySelector(selector)!;
      // A person drops on what they see: measure the target in view, not wherever typing left
      // the page (posAtCoords outside the viewport answers nothing useful).
      target.scrollIntoView({ block: 'center' });
      const box = target.getBoundingClientRect();
      const at = {
        clientX: box.left + box.width / 2,
        clientY: box.top + Math.min(8, box.height / 4),
      };
      const dataTransfer = new DataTransfer();
      for (const f of files)
        dataTransfer.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
      const fire = (type: string) =>
        target.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, ...at })
        );
      fire('dragenter');
      fire('dragover');
      if (drop) fire('drop');
    },
    { selector, files, drop }
  );
}

/** The browser ends a drag cancelled with Escape by leaving; the next drag counts again. */
export function dragLeft(page: Page, selector: string) {
  return page.evaluate((selector) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['x'], 'x.png', { type: 'image/png' }));
    document
      .querySelector(selector)!
      .dispatchEvent(new DragEvent('dragleave', { bubbles: true, dataTransfer }));
  }, selector);
}

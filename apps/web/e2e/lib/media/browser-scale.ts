// A photo over the stored edge is scaled down in the browser before it is sent
// (docs/reference/media.md, Scaled in the browser), on both routes into the library: the
// window-wide drop (`send` in upload-file.js, shared with the picker and the edit screen) and the
// native file field of the upload dialog. Shown on what the browser sends, not on what is stored,
// because the server scales down too: a JPEG turned on its side by EXIF arrives upright at the
// edge in its own format, an AVIF (no browser writes one) arrives as WebP under a matching name, a
// photo within the limit arrives byte for byte, and one the browser cannot decode is refused with
// the limit without a request. Without JavaScript the server does the work, as before.
import sharp from 'sharp';
import { crc32 } from 'node:zlib';
import { MAX_STORED_EDGE } from '@mycel/core';
import { expect, type Page } from '@playwright/test';
import { fill, ui } from '../../../src/i18n/index.js';
import { sizeOf } from '../../../static/_admin/image-size.js';
import { login } from '../login';

const LIBRARY = '/admin/probe/media';

const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 30, g: 120, b: 200 } } });

/** A PNG whose header says 6000 x 4000 and whose data no decoder reads. */
function unreadable(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(6000, 0);
  header.writeUInt32BE(4000, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', Buffer.from('not a deflate stream at all, only words')),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

interface Sent {
  name: string;
  type: string;
  bytes: number[];
}

/**
 * What the page sends, read in the page: Playwright gives no body for an XHR that carries a
 * file, so the drop's FormData and the native field's files are read where they are.
 */
const described = (sent: Sent) => ({
  name: sent.name,
  type: sent.type,
  size: sizeOf(new Uint8Array(sent.bytes)),
});
const read = async (files: File[]) =>
  Promise.all(
    files.map(async (f) => ({
      name: f.name,
      type: f.type,
      bytes: [...new Uint8Array(await f.arrayBuffer())],
    }))
  );

export async function exerciseBrowserScale(page: Page, leftovers: string[]) {
  const stamp = Date.now();
  const names = { side: `zijkant-${stamp}.jpg`, small: `klein-${stamp}.png` };
  const avif = { chosen: `breed-${stamp}.avif`, sent: `breed-${stamp}.webp` };
  const broken = `kapot-${stamp}.png`;
  leftovers.push(names.side, names.small, avif.sent);
  const refusal = `${broken}: ${fill(ui('nl')('admin.media.error.browserScale'), { max: MAX_STORED_EDGE })}`;
  const side = await photo(5000, 300).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const small = await photo(400, 300).png().toBuffer();

  await login(page, LIBRARY);
  await expect(page.locator('[data-upload-dropzone]')).toHaveAttribute('data-upload-ready', '');
  await page.evaluate(() => {
    window.sentFiles = [];
    const append = FormData.prototype.append;
    FormData.prototype.append = function (this: FormData, name: string, value: string | Blob) {
      if (value instanceof File) window.sentFiles.push(value);
      return Reflect.apply(append, this, [name, value]) as void;
    };
  });
  await page.evaluate(
    (files) => {
      const dataTransfer = new DataTransfer();
      for (const f of files)
        dataTransfer.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
      document.body.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer })
      );
    },
    [
      { name: names.side, type: 'image/jpeg', bytes: [...side] },
      { name: names.small, type: 'image/png', bytes: [...small] },
      { name: broken, type: 'image/png', bytes: [...unreadable()] },
    ]
  );
  const results = page.locator('[data-upload-results]');
  await expect(results).toContainText(`${names.side} geüpload.`);
  await expect(results).toContainText(`${names.small} geüpload.`);
  await expect(results).toContainText(refusal);
  const sent = await page.evaluate(read, await page.evaluateHandle(() => window.sentFiles));
  expect(sent, 'the unreadable photo is never sent').toHaveLength(2);
  // 300 x 5000 as seen, so 246 x 4096: the orientation is in the pixels, the format is kept.
  expect(described(sent[0]!)).toEqual({
    name: names.side,
    type: 'image/jpeg',
    size: { width: 246, height: MAX_STORED_EDGE },
  });
  expect(sent[1]).toEqual({ name: names.small, type: 'image/png', bytes: [...small] });

  // The upload dialog's native field: replaced before the form posts, refused while invalid.
  await page.goto(LIBRARY);
  await page.getByRole('button', { name: 'Bestand uploaden', exact: true }).click();
  const field = page.getByLabel('Bestanden (verplicht)', { exact: true });
  await field.setInputFiles({ name: broken, mimeType: 'image/png', buffer: unreadable() });
  await expect
    .poll(() => field.evaluate((input: HTMLInputElement) => input.validationMessage))
    .toBe(refusal);
  await field.setInputFiles({
    name: avif.chosen,
    mimeType: 'image/avif',
    buffer: await photo(4500, 100).avif({ effort: 0 }).toBuffer(),
  });
  const chosen = () =>
    field.evaluate((input: HTMLInputElement) => [...(input.files ?? [])].map((f) => f.name));
  await expect.poll(chosen).toEqual([avif.sent]);
  const [replaced] = await page.evaluate(
    read,
    await field.evaluateHandle((input: HTMLInputElement) => [...input.files!])
  );
  expect(described(replaced!)).toEqual({
    name: avif.sent,
    type: 'image/webp',
    size: { width: MAX_STORED_EDGE, height: 91 },
  });
  await page.getByRole('button', { name: 'Uploaden', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(`${avif.sent} geüpload`);
}

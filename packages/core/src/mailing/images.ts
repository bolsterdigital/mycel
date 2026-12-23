// The images Mycel draws for a mail (ADR 042 amendment of 2026-12-23): a chart as a PNG,
// because mail shows no SVG. A mail that was sent keeps the image it was sent with, so an image is
// drawn once per revision, locale, block and drawing, and its bytes never change afterwards.
//
// `ensureMailImage` stores, the site route `/_mail/<id>.png` reads. The row names the revision, so
// reading can ask whether the item may still be seen: an item in the trash or restricted since
// takes its images along, whatever was mailed. Taking an item offline does not. An edition sent
// only as mail is never online, and the photos of an offline item stay reachable too (media.md).
//
// Rejected: the share card (`/_share` serves only what is published now and prunes the rest), the
// media library (it delivers no PNG, its access is the file's own and not the item's, and an
// editor could delete the image of a sent mail there) and bytes inside the mail (Scaleway TEM has
// no inline attachments, and Gmail and Outlook show no data URI).

import { z } from 'zod';
import { notFound, UseCaseError } from '../errors.js';
import { statusOf } from '../content/lifecycle.js';
import type { ChartImage } from '../media/ports.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { sha256HexOfBytes } from '../util/digest.js';
import { exampleId } from '../util/ids.js';
import type { MailImage, MailImageKey } from './ports.js';
import '../content/ports.js';
import '../media/ports.js';
import './ports.js';

export const mailImageKey = (tenantId: string, id: string): string =>
  `tenants/${tenantId}/mail-images/${id}.png`;

/** The site-root path of a mail image; it names no item, and `_mail` can never be a page slug. */
export const mailImagePath = (id: string): string => `/_mail/${id}.png`;

/**
 * The image of one block in one mail: the stored one, or `draw` once and stored. A retry, a second
 * recipient and a test before the send all get the same image. Refuses restricted content, as a
 * mail does. Needs a transaction that may write, so a query cannot call it.
 */
export async function ensureMailImage(
  ctx: TransactionContext,
  key: MailImageKey,
  draw: () => Promise<ChartImage>
): Promise<MailImage> {
  const revision = await ctx.content.revision(key.itemId, key.revisionId);
  if (!revision) throw notFound('revision');
  if (revision.document.access.level !== 'public')
    throw new UseCaseError('conflict', 'restricted content is not sent by e-mail', [
      { path: '', message: 'mailing.edition.restricted' },
    ]);
  const stored = await ctx.mailImages.find(key);
  if (stored) return stored;
  const { bytes, width, height, alt } = await draw();
  const image: MailImage = {
    ...key,
    id: ctx.ids.next(),
    checksum: await sha256HexOfBytes(bytes),
    width,
    height,
    alt,
    createdAt: ctx.clock.now(),
  };
  if (!(await ctx.mailImages.insert(image))) {
    // Another worker stored it while this one drew: its row counts, and these bytes are dropped.
    const won = await ctx.mailImages.find(key);
    if (!won) throw new Error('mail image refused, but none is stored');
    return won;
  }
  // Before the commit: a row that a reader can see always has its bytes.
  await ctx.blobs.put(mailImageKey(ctx.principal.tenantId, image.id), bytes, {
    contentType: 'image/png',
  });
  return image;
}

/**
 * Whether anyone may still see the item: not in the trash, and public in every published revision,
 * or in the latest one when nothing is published (a draft, or an edition sent only as mail).
 */
async function stillPublic(ctx: TransactionContext, itemId: string): Promise<boolean> {
  const item = await ctx.content.get(itemId);
  if (!item) return false;
  const published = item.publication.flatMap((s) =>
    statusOf(s) === 'published' && s.publishedRevisionId ? [s.publishedRevisionId] : []
  );
  for (const id of new Set(published.length ? published : [item.latestRevisionId])) {
    const revision = await ctx.content.revision(itemId, id);
    if (revision?.document.access.level !== 'public') return false;
  }
  return true;
}

export const getMailImage = defineUseCase({
  name: 'mailing.image.get',
  kind: 'query',
  description:
    'An image drawn for a mail (a chart as a PNG): its checksum, size and alternative text. Not found once its item is in the trash or restricted, also when the mail was already sent.',
  requires: 'content:read',
  input: z.object({ imageId: z.string().guid() }).strict(),
  output: z.object({
    id: z.string().guid(),
    checksum: z.string(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    alt: z.string(),
  }),
  examples: [{ input: { imageId: exampleId(0x1) } }],
  async handler(ctx, { imageId }) {
    const image = await ctx.mailImages.get(imageId);
    if (!image || !(await stillPublic(ctx, image.itemId))) throw notFound('mail image');
    const { id, checksum, width, height, alt } = image;
    return { id, checksum, width, height, alt };
  },
});

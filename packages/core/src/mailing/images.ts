// The images Mycel draws for a mail (ADR 042 amendment of 2026-12-23): a chart as a PNG,
// because mail shows no SVG. A mail that was sent keeps the image it was sent with, so an image is
// drawn once per revision, locale, block and drawing, and its bytes never change afterwards.
//
// `ensureMailImage` stores, the site route `/_mail/<id>.png` reads. The row names the revision, so
// reading can ask whether the item may still be seen: an item in the trash or restricted since
// takes its images along, whatever was mailed. Taking an item offline does not. An edition sent
// only as mail is never online, and the photos of an offline item stay reachable too (media.md).
//
// `storedCharts` and `drawnCharts` are the two ways a mail gets its charts: stored at that address in
// a mail that goes out, or inside the page for a preview, which is a query and stores nothing.
//
// Rejected: the share card (`/_share` serves only what is published now and prunes the rest), the
// media library (it delivers no PNG, its access is the file's own and not the item's, and an
// editor could delete the image of a sent mail there) and bytes inside the mail (Scaleway TEM has
// no inline attachments, and Gmail and Outlook show no data URI).

import { z } from 'zod';
import { notFound, UseCaseError } from '../errors.js';
import { statusOf } from '../content/lifecycle.js';
import type { ChartImage, ChartImageDrawing } from '../media/ports.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { bytesToBase64 } from '../util/bytes.js';
import { sha256Hex, sha256HexOfBytes } from '../util/digest.js';
import { exampleId } from '../util/ids.js';
import type { EmailImage } from './email.js';
import type { MailImage, MailImageKey } from './ports.js';
import '../content/ports.js';
import '../media/ports.js';
import './ports.js';

/** Raise it when the chart core, its frame or a font changes: new mails then get a new drawing. */
export const MAIL_CHART_VERSION = 1;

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

/** The image of one chart block, from its drawing in the mail's locale. */
export type EmailCharts = (
  blockId: string,
  drawing: Omit<ChartImageDrawing, 'logo'>
) => Promise<EmailImage>;

const chartImage = (
  src: string,
  { alt, width, height }: Pick<ChartImage, 'alt' | 'width' | 'height'>
): EmailImage => ({ src, alt, width, height, caption: null, credit: null });

/** For a mail that goes out: each chart stored once and shown from the site's own address. */
export const storedCharts =
  (
    ctx: TransactionContext,
    mail: Pick<MailImageKey, 'itemId' | 'revisionId' | 'locale'> & { siteUrl: string }
  ): EmailCharts =>
  async (blockId, drawing) => {
    const { siteUrl, ...key } = mail;
    const fingerprint = await sha256Hex(JSON.stringify([MAIL_CHART_VERSION, drawing]));
    const image = await ensureMailImage(ctx, { ...key, blockId, fingerprint }, () =>
      ctx.images.chartImage({ ...drawing, logo: null })
    );
    return chartImage(`${siteUrl}${mailImagePath(image.id)}`, image);
  };

/** For a preview page: each chart drawn now, inside the HTML. Never for a mail that is sent. */
export const drawnCharts =
  (ctx: TransactionContext): EmailCharts =>
  async (_blockId, drawing) => {
    const image = await ctx.images.chartImage({ ...drawing, logo: null });
    return chartImage(`data:image/png;base64,${bytesToBase64(image.bytes)}`, image);
  };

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

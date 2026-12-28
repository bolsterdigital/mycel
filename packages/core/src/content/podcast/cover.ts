// The podcast's cover: a square JPEG cut from the section's own cover, because a podcast client
// refuses any other shape. It is a pure function of the picture and its focal point, so the
// fingerprint of those is in the key and in the address: another picture is another address, which
// is also the only change a podcast app notices. As with the share cards, a job draws it and the
// feed names it once the file exists.
//
// `content.podcast.update` and `content.section.update` plan the job. An hourly round looks at every
// podcast, which covers what neither of them sees: a moved focal point and a restored archive.
//
// Rejected: drawing on the first request (a visitor would start the work), a media asset of its own
// (the library would show a picture nobody uploaded) and enlarging a small cover, which gives a
// client the right number of pixels and a listener a blur.
import type { JobOutcome } from '../../jobs/ports.js';
import { jobKey, type JobPayload } from '../../jobs/types.js';
import { mediaKey, originalFile } from '../../media/model.js';
import { placementFor } from '../../media/placement.js';
import type { SquareCover } from '../../media/ports.js';
import type { TransactionContext } from '../../ports.js';
import { sha256Hex } from '../../util/digest.js';
import type { Section } from '../model.js';
import '../ports.js';
import '../../media/ports.js';

/** Bumped when the drawing changes, so every cover is drawn again under a new key. */
const COVER_VERSION = 1;
/** Apple's bounds for a show cover, in pixels a side. */
export const PODCAST_COVER_MIN = 1400;
export const PODCAST_COVER_MAX = 3000;

/** Why a section has no podcast cover, or that it is still to be drawn. */
export type CoverState = 'ready' | 'pending' | 'missing' | 'unavailable' | 'too-small';

const coverPrefix = (tenantId: string, sectionId: string) =>
  `tenants/${tenantId}/podcast-covers/${sectionId}/`;

interface CoverPlan {
  fingerprint: string;
  key: string;
  source: string;
  drawing: Omit<SquareCover, 'bytes'>;
}

async function planCover(
  ctx: TransactionContext,
  section: Section
): Promise<CoverPlan | 'missing' | 'unavailable' | 'too-small'> {
  if (!section.imageId) return 'missing';
  const asset = await ctx.media.get(section.imageId);
  if (!asset || asset.deletedAt || asset.state !== 'ready' || asset.kind !== 'image')
    return 'unavailable';
  const file = originalFile(asset);
  if (asset.access !== 'public' || !file || !asset.width || !asset.height) return 'unavailable';
  const edge = Math.min(asset.width, asset.height);
  if (edge < PODCAST_COVER_MIN) return 'too-small';
  const framing = placementFor(section.imagePlacement, asset.id)?.framing;
  const { x, y } = framing?.mode === 'manual' ? framing.point : asset.focal;
  const drawing = { focal: { x, y }, size: Math.min(edge, PODCAST_COVER_MAX) };
  const { tenantId } = ctx.principal;
  const source = mediaKey(tenantId, asset.id, file);
  const fingerprint = (
    await sha256Hex(JSON.stringify([COVER_VERSION, source, asset.checksum, drawing]))
  ).slice(0, 24);
  return {
    fingerprint,
    key: `${coverPrefix(tenantId, section.id)}${fingerprint}.jpg`,
    source,
    drawing,
  };
}

/** The drawn cover of a section, or why there is none. */
export async function podcastCover(
  ctx: TransactionContext,
  section: Section
): Promise<{ state: CoverState; file: { fingerprint: string; key: string } | null }> {
  const plan = await planCover(ctx, section);
  if (typeof plan === 'string') return { state: plan, file: null };
  if (!(await ctx.blobs.head(plan.key))) return { state: 'pending', file: null };
  return { state: 'ready', file: { fingerprint: plan.fingerprint, key: plan.key } };
}

/** Plan the drawing after a change to the section, also to remove what is no longer shown. */
export async function planPodcastCover(ctx: TransactionContext, section: Section): Promise<void> {
  await ctx.jobs.enqueue({
    type: 'content.podcast-cover',
    key: jobKey('content.podcast-cover', `${section.id}:${section.updatedAt}`),
    runAt: ctx.clock.now(),
    payload: { sectionId: section.id },
  });
}

/** The hourly round for one site: every podcast whose cover can be drawn and is not there. */
export async function planMissingPodcastCovers(ctx: TransactionContext): Promise<number> {
  let planned = 0;
  let after: string | null = null;
  do {
    const page: { rows: Section[]; next: string | null } = await ctx.sections.list(after, 100);
    for (const section of page.rows) {
      if (!section.podcast?.enabled) continue;
      if ((await podcastCover(ctx, section)).state !== 'pending') continue;
      await planPodcastCover(ctx, section);
      planned++;
    }
    after = page.next;
  } while (after);
  return planned;
}

/** The `content.podcast-cover` job: draw the current cover and remove the older ones. */
export async function renderPodcastCover(
  ctx: TransactionContext,
  { sectionId }: JobPayload<'content.podcast-cover'>
): Promise<JobOutcome> {
  const section = await ctx.sections.get(sectionId);
  const plan = section?.podcast?.enabled ? await planCover(ctx, section) : null;
  const current = plan && typeof plan !== 'string' ? plan : null;
  if (current && !(await ctx.blobs.head(current.key))) {
    const bytes = await ctx.blobs.get(current.source);
    if (!bytes) throw new Error('the original of this cover is not in the blob store');
    await ctx.blobs.put(current.key, await ctx.images.squareCover({ ...current.drawing, bytes }), {
      contentType: 'image/jpeg',
    });
  }
  const stale: string[] = [];
  for await (const { key } of ctx.blobs.list(coverPrefix(ctx.principal.tenantId, sectionId)))
    if (key !== current?.key) stale.push(key);
  if (stale.length) await ctx.blobs.delete(stale);
  return {};
}

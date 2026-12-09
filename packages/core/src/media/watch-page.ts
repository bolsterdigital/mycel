// The watch page of a video (ADR 039 rule 6, MY-306 step 3): per video and locale one document an
// editor with the publish capability selects, the page search is told about. The record keeps the
// item id, never a slug, and every read resolves it again, so unpublishing, restricting, `noindex`
// or another recording on top makes a selection ineligible without anyone clearing it. Choosing
// it is a publication decision, so it requires `content:publish`, not `media:write`. Rejected: a
// table of its own, for one id per locale beside the transcripts and chapters the record already
// keys by locale; and storing eligibility, which a later edit to the document would make stale.
import { z } from 'zod';
import { mediaRecording } from '../content/header/article-profile.js';
import { statusOf } from '../content/lifecycle.js';
import { ContentType } from '../content/model.js';
import type { ItemRecord } from '../content/ports.js';
import { projectDocument } from '../content/public.js';
import { indexable } from '../content/published/feed.js';
import { UseCaseError, notFound } from '../errors.js';
import { Locale } from '../i18n/locale.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { MAX_PAGE_SIZE } from '../util/page-size.js';

/**
 * Why a document cannot be the watch page in a locale, in the order the checks run: not
 * published there (or gone), not public, not indexable (`noindex` or canonical elsewhere), or
 * the video is not its recording on top (ADR 025: the media profile's first `video` block).
 */
export const WatchPageReason = z.enum(['unpublished', 'restricted', 'noindex', 'not-on-top']);
export type WatchPageReason = z.infer<typeof WatchPageReason>;

const Id = z.string().guid();
const Target = z.object({ id: Id, locale: Locale }).strict();
const Candidate = z.object({
  itemId: Id,
  type: ContentType,
  slug: z.string(),
  title: z.string(),
  /** Null: this document can be selected. */
  reason: WatchPageReason.nullable(),
});
const WatchPageView = z.object({
  /** The selected document, also when it is no longer eligible; null when none is. */
  selected: Id.nullable(),
  candidates: z.array(Candidate),
});
const EXAMPLE = { id: '44444444-4444-4444-8444-444444444444', locale: 'en' };

/** Whether the published revision of `item` in `locale` can be the watch page of `videoId`. */
async function reasonFor(
  ctx: TransactionContext,
  item: ItemRecord | null,
  videoId: string,
  locale: string
): Promise<WatchPageReason | null> {
  const state = item?.publication.find((s) => s.locale === locale);
  if (!item || item.profile === 'zone' || !state || statusOf(state) !== 'published')
    return 'unpublished';
  const revision = await ctx.content.revision(item.id, state.publishedRevisionId!);
  if (!revision) return 'unpublished';
  const doc = revision.document;
  if (doc.access.level !== 'public') return 'restricted';
  if (!indexable(doc)) return 'noindex';
  // The recording the reader of this locale is served: a block without the locale's values is
  // not on the page, so it cannot be the one on top.
  const served = { ...doc, blocks: projectDocument(doc, locale).blocks };
  return mediaRecording(served)?.props.videoId === videoId ? null : 'not-on-top';
}

async function liveVideo(ctx: TransactionContext, id: string) {
  const video = await ctx.videos.get(id);
  if (!video || video.trashedAt) throw notFound('video', id);
  return video;
}

/** Every document a published revision of which places the video, plus the current selection. */
async function watchPages(ctx: TransactionContext, id: string, locale: string) {
  const video = await liveVideo(ctx, id);
  const selected = video.watchPages?.[locale] ?? null;
  const found = await ctx.content.find(
    { ref: { type: 'video', id }, live: true },
    null,
    MAX_PAGE_SIZE
  );
  const items = found.rows.map((row) => row.item);
  if (selected && !items.some((item) => item.id === selected)) {
    const item = await ctx.content.get(selected);
    if (item) items.push(item);
  }
  const candidates = await Promise.all(
    items.map(async (item) => ({
      itemId: item.id,
      type: item.type,
      slug: item.slug,
      title: item.title[locale] ?? item.title[item.defaultLocale] ?? item.slug,
      reason: await reasonFor(ctx, item, id, locale),
    }))
  );
  return { video, view: { selected, candidates } };
}

export const getWatchPage = defineUseCase({
  name: 'media.watch_page.get',
  kind: 'query',
  description:
    'Read which document is the watch page of a video in one language, and every published document that places the video, each with the reason it cannot be selected when it cannot.',
  requires: 'content:publish',
  input: Target,
  output: WatchPageView,
  examples: [{ input: EXAMPLE }],
  async handler(ctx, { id, locale }) {
    return (await watchPages(ctx, id, locale)).view;
  },
});

export const updateWatchPage = defineUseCase({
  name: 'media.watch_page.update',
  kind: 'command',
  description:
    'Select the watch page of a video in one language, or none (null). Only a document published, public and indexable in that language with the video as its recording on top can be selected.',
  requires: 'content:publish',
  input: Target.extend({ itemId: Id.nullable() }),
  output: WatchPageView,
  examples: [
    { input: { ...EXAMPLE, itemId: '55555555-5555-4555-8555-555555555555' } },
    { input: { ...EXAMPLE, itemId: null }, note: 'No watch page in this language.' },
  ],
  async handler(ctx, { id, locale, itemId }) {
    await ctx.media.lock();
    const video = await liveVideo(ctx, id);
    if (itemId) {
      const reason = await reasonFor(ctx, await ctx.content.get(itemId), id, locale);
      if (reason)
        throw new UseCaseError('conflict', 'this document cannot be the watch page', [
          { path: 'itemId', message: `media.watch_page.${reason}` },
        ]);
    }
    const pages = { ...video.watchPages };
    if (itemId) pages[locale] = itemId;
    else delete pages[locale];
    await ctx.videos.update(id, { watchPages: pages });
    return (await watchPages(ctx, id, locale)).view;
  },
});

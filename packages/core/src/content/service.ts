// Content item use cases (ADR 012, 018, 020): revisioned saves with optimistic concurrency and a
// publication state per locale. Business rules live here (ADR 001 rule 5); the database's
// unique indexes, composite foreign keys and RLS are the second line of defence.
//
// Every write takes the item lock first, so two saves on one base, a publish racing a save, and a
// scheduled job racing a reschedule all serialise in lock order. Writing never moves a
// publication pointer; publishing needs `content:publish` (ADR 018 rule 5). Every query here is
// editorial: off the anonymous allowlist, so anonymous principals stay out whatever they carry,
// because drafts must never reach a public visitor (the public projection is `public.ts`).

import { assertOneEventPerForm, registrationFormIssues } from './registration/registration.js';
import { podcastLinkIssues } from './podcast/link-issues.js';
import { z } from 'zod';
import { assertEditionWritable } from '../mailing/edition-guard.js';
import { publishFirstPublications } from './publication/first-published.js';
import { requireActive } from '../entitlements/guards.js';
import { type Issue, notFound, UseCaseError } from '../errors.js';
import { Locale } from '../i18n/locale.js';
import type { JobOutcome } from '../jobs/ports.js';
import { jobKey, type JobPayload } from '../jobs/types.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { MAX_PAGE_SIZE } from '../util/page-size.js';
import { allBlocks, blockReferences, type Block, type BlockInput } from './blocks.js';
import { EXAMPLE_IDS } from './block-types.js';
import { carryOverviewResolutions } from './blocks/overview.js';
import { diffDocuments } from './diff.js';
import { EffectiveView, effectiveOf } from './header/effective.js';
import {
  defaultDirection,
  itemListFields,
  listByTranslation,
  listedDocuments,
  listedTranslations,
  MAX_TRANSLATION_WALK,
  type ItemFilter,
} from './listing.js';
import {
  draftLocale,
  publish,
  schedule,
  scheduledRun,
  statusOf,
  unpublish,
  unschedule,
  type LocaleState,
} from './lifecycle.js';
import {
  ContentDocument,
  ContentDocumentInput,
  ContentItem,
  ContentProfile,
  ContentType,
  Revision,
  documentMedia,
  profileOf,
  RevisionSummary,
  Slug,
  isReservedPageSlug,
  readinessIssues,
} from './model.js';
import type { ItemPosition, ItemRecord } from './ports.js';
import { freeSlug, isStartSlug, slugFollowingTitle, slugHeld, slugTaken } from './address/slugs.js';
import { preserveTranslationReview } from './translation-review.js';
import './ports.js';
import '../theme/ports.js';
import '../campaigns/ports.js';
import { finalize, assertBase, prepareItemSave } from './merge/prepare.js';
export { finalize, assertBase, requireBlockTypes, prepareItemSave } from './merge/prepare.js';
import { newRevision, storeRevision } from './revisions/write.js';
export { restoreRevision } from './revisions/write.js';
import { iso } from '../util/date.js';
import { knownPerson, withoutErasedCredits } from './people/erasure.js';
import { exampleId } from '../util/ids.js';
import { editionArchiveList, ensureArchiveAddresses } from '../mailing/archive.js';
import { planShareCard } from './published/share-card.js';

export const DEFAULT_PAGE_SIZE = 20;
/** How long a scheduled publication of a suspended site waits before it looks again. */
export const SUSPENDED_RETRY_MS = 24 * 60 * 60 * 1000;
const Limit = z.number().int().min(1).max(MAX_PAGE_SIZE).optional();
const ItemId = z.string().guid();

export function toContentItem(r: ItemRecord): ContentItem {
  return {
    id: r.id,
    type: r.type,
    profile: r.profile,
    slug: r.slug,
    title: r.title,
    defaultLocale: r.defaultLocale,
    locales: r.locales,
    latestRevisionId: r.latestRevisionId,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    publication: r.publication.map((s) => ({
      locale: s.locale,
      status: statusOf(s),
      publishedRevisionId: s.publishedRevisionId,
      publishedAt: iso(s.publishedAt),
      firstPublishedAt: iso(s.firstPublishedAt),
      scheduledRevisionId: s.scheduledRevisionId,
      scheduledFor: iso(s.scheduledFor),
      scheduleId: s.scheduleId,
      hasUnpublishedChanges:
        s.publishedRevisionId !== null && s.publishedRevisionId !== r.latestRevisionId,
      review: s.review && { since: s.review.since.toISOString(), note: s.review.note },
    })),
  };
}

export async function lockItem(ctx: TransactionContext, itemId: string): Promise<ItemRecord> {
  const item = await ctx.content.lock(itemId);
  if (!item) throw notFound('content item');
  return item;
}

/**
 * Records the media usages of a block tree under `ref` (`item:<id>:rev:<id>`, `pattern:<id>`), plus
 * a revision's own images (`document`, slots `doc:featured` and `doc:seo`), in
 * the caller's transaction and under the media lock its reference check took. The repository
 * skips an unknown or deleted id silently, so the count is compared with what was asked: a
 * shortfall throws and the whole save rolls back instead of leaving an image unprotected
 * (docs/reference/media.md § Usages).
 */
export async function recordMediaUsages(
  ctx: TransactionContext,
  ref: string,
  blocks: readonly Block[],
  document: readonly { slot: string; mediaId: string }[]
): Promise<void> {
  const pairs = new Map<string, { mediaId: string; blockId: string }>();
  for (const b of allBlocks(blocks)) {
    const { media, documents, audio } = blockReferences([b]);
    for (const mediaId of [...media, ...documents, ...audio])
      pairs.set(`${mediaId} ${b.id}`, { mediaId, blockId: b.id });
  }
  // The document's own images under their slot (`doc:featured`, `doc:seo`), which no block id
  // can take, so a featured image that is also a block's image counts twice, as it should.
  for (const { slot, mediaId } of document)
    pairs.set(`${mediaId} ${slot}`, { mediaId, blockId: slot });
  const usages = [...pairs.values()];
  const recorded = await ctx.media.replaceUsages(ref, usages);
  if (recorded !== usages.length)
    throw new UseCaseError('invalid_input', 'a media reference could not be recorded', [
      { path: 'blocks', message: 'content.reference.media-unrecorded' },
    ]);
}

/**
 * A revision's usages: its blocks and its document slots together, so no revision path can record
 * the one and silently skip the other (the slots were once added by hand on two paths).
 */
const recordRevisionUsages = (ctx: TransactionContext, revision: Revision) =>
  recordMediaUsages(
    ctx,
    `item:${revision.itemId}:rev:${revision.id}`,
    revision.document.blocks,
    documentMedia(revision.document)
  );

/**
 * One new revision on a locked item whose base was checked: insert it, move the latest pointer,
 * keep the publication rows of the locales that stay. Writing never moves a publication pointer.
 * `content.item.update` and every block operation end here.
 */
export async function writeRevision(
  ctx: TransactionContext,
  item: ItemRecord,
  doc: ContentDocument,
  provenance?: Revision['provenance'],
  clearTranslationLocale?: string
): Promise<{ item: ContentItem; revision: Revision }> {
  const previous = await ctx.content.revision(item.id, item.latestRevisionId);
  if (!previous) throw notFound('revision');
  doc = ContentDocument.parse(
    preserveTranslationReview(
      previous.document,
      { ...doc, blocks: carryOverviewResolutions(doc.blocks, previous.document.blocks) },
      clearTranslationLocale
    )
  );
  return storeRevision(ctx, item, doc, provenance);
}

/**
 * The references of a block tree must point at this tenant's data (ADR 004 rule 6): forms,
 * linked items, and media that exists, is not deleted and is of the kind its slot takes (an image
 * slot refuses a PDF, a document slot an image). Lookups run under the tenant's RLS context, so another
 * tenant's id is simply not found: the issue says which path, never whether the id exists
 * elsewhere. Restricted media may be referenced; that grants no reader access or address.
 *
 * With media in the tree this takes the media lock first, the lock `media.delete` takes, so a
 * save and a delete of the same image serialise: whichever commits second sees the other.
 * Callers that hold the item lock take it before this one, never the other way round.
 */
export async function blockReferenceIssues(
  ctx: TransactionContext,
  blocks: readonly BlockInput[],
  path = 'blocks'
): Promise<Issue[]> {
  const issues: Issue[] = [];
  const refs = blockReferences(blocks);
  if (refs.media.length || refs.documents.length || refs.audio.length || refs.videos.length)
    await ctx.media.lock();
  for (const id of refs.forms)
    if (!(await ctx.forms.findById(id)))
      issues.push({ path, message: 'content.reference.form-unknown', params: { id } });
  for (const id of refs.people)
    if (!(await knownPerson(ctx, id)))
      issues.push({ path, message: 'content.reference.author-unknown', params: { id } });
  for (const id of refs.personGroups)
    if (!(await ctx.personGroups.get(id)))
      issues.push({ path, message: 'content.reference.person-group-unknown', params: { id } });
  const openingPins = new Set(
    allBlocks(blocks).flatMap((b) =>
      b.type === 'overview' && b.props.layout === 'opening'
        ? b.props.pinned.map(({ itemId }) => itemId)
        : []
    )
  );
  for (const id of refs.items) {
    const item = await ctx.content.get(id);
    if (!item) issues.push({ path, message: 'content.reference.item-unknown', params: { id } });
    else if (openingPins.has(id) && item.type !== 'article')
      issues.push({ path, message: 'content.overview.opening-article', params: { id } });
  }
  // Another tenant's campaign is not found under RLS, like any unknown reference (ADR 033 rule
  // 10). An archived one may stay in a draft: it renders nothing and the editor says why.
  for (const id of refs.campaigns)
    if (!(await ctx.campaigns.get(id)))
      issues.push({ path, message: 'content.reference.campaign-unknown', params: { id } });
  for (const id of refs.sections)
    if (!(await ctx.sections.get(id)))
      issues.push({ path, message: 'content.reference.section-unknown', params: { id } });
  for (const id of refs.videos) {
    const video = await ctx.videos.get(id);
    if (!video || video.trashedAt)
      issues.push({ path, message: 'content.reference.video-unknown', params: { id } });
  }
  for (const id of refs.media) {
    const issue = await imageIssue(ctx, id, path);
    if (issue) issues.push(issue);
  }
  for (const id of refs.documents) {
    const issue = await documentIssue(ctx, id, path);
    if (issue) issues.push(issue);
  }
  for (const id of refs.audio) {
    const issue = await audioIssue(ctx, id, path);
    if (issue) issues.push(issue);
  }
  return issues;
}
/** A document slot's rule, next to the image rule: exists, not deleted, a document. */
async function documentIssue(
  ctx: TransactionContext,
  mediaId: string,
  path: string
): Promise<Issue | null> {
  const media = await ctx.media.get(mediaId);
  if (!media || media.deletedAt)
    return { path, message: 'content.reference.media-unknown', params: { id: mediaId } };
  if (media.kind !== 'document')
    return { path, message: 'content.reference.media-not-document', params: { id: mediaId } };
  return null;
}

/** A sound slot's rule, the same again: exists, not deleted, audio. */
async function audioIssue(
  ctx: TransactionContext,
  mediaId: string,
  path: string
): Promise<Issue | null> {
  const media = await ctx.media.get(mediaId);
  if (!media || media.deletedAt)
    return { path, message: 'content.reference.media-unknown', params: { id: mediaId } };
  if (media.kind !== 'audio')
    return { path, message: 'content.reference.media-not-audio', params: { id: mediaId } };
  return null;
}

/**
 * An image reference must exist, not be deleted and be an image: one rule for blocks, slots and
 * the site's default image (`site.image.update`).
 */
export async function imageIssue(
  ctx: TransactionContext,
  mediaId: string,
  path: string
): Promise<Issue | null> {
  const media = await ctx.media.get(mediaId);
  if (!media || media.deletedAt)
    return { path, message: 'content.reference.media-unknown', params: { id: mediaId } };
  if (media.kind !== 'image')
    return { path, message: 'content.reference.media-not-image', params: { id: mediaId } };
  return null;
}

/**
 * Block references, the document's own images (featured and share image, the same rule as an
 * image block), an article's authors, section and podcast, and the dossiers: what every save and publish
 * checks.
 */
export async function referenceIssues(
  ctx: TransactionContext,
  doc: ContentDocument
): Promise<Issue[]> {
  const images = documentMedia(doc);
  // The same media lock as the blocks' check; taking it twice in one run is a no-op.
  if (images.length) await ctx.media.lock();
  const issues = await blockReferenceIssues(ctx, doc.blocks);
  for (const { path, mediaId } of images) {
    const issue = await imageIssue(ctx, mediaId, path);
    if (issue) issues.push(issue);
  }
  issues.push(...(await registrationFormIssues(ctx, doc)));
  if (doc.type === 'page' && (doc.vacancy?.sectors?.length || doc.vacancy?.region)) {
    const { vacancyFacets } = (await ctx.siteSettings.general()).value;
    if (doc.vacancy.sectors?.some((key) => !vacancyFacets?.sectors.some((row) => row.key === key)))
      issues.push({ path: 'vacancy.sectors', message: 'content.vacancy.unknown-facet' });
    if (
      doc.vacancy.region &&
      !vacancyFacets?.regions.some((row) => row.key === doc.vacancy?.region)
    )
      issues.push({ path: 'vacancy.region', message: 'content.vacancy.unknown-facet' });
  }
  if (doc.type === 'page' && doc.vacancy?.organisationId) {
    const employer = await ctx.authors.get(doc.vacancy.organisationId);
    if (employer?.kind !== 'organisation')
      issues.push({ path: 'vacancy.organisationId', message: 'content.vacancy.organisation' });
  }
  if (doc.type === 'article') {
    for (const id of doc.authorIds)
      if (!(await knownPerson(ctx, id)))
        issues.push({
          path: 'authorIds',
          message: 'content.reference.author-unknown',
          params: { id },
        });
      // An organisation is in the register but is never an author (ADR 031, 2026-11-16).
      else if ((await ctx.authors.get(id))?.kind === 'organisation')
        issues.push({
          path: 'authorIds',
          message: 'content.reference.author-organisation',
          params: { id },
        });
    for (const [i, id] of doc.sectionIds.entries())
      if (!(await ctx.sections.get(id)))
        issues.push({ path: `sectionIds.${i}`, message: 'content.reference.section-unknown' });
    if (doc.podcast) issues.push(...(await podcastLinkIssues(ctx, doc.podcast)));
  }
  // A dossier is a page with the `dossier` profile of this tenant, outside the trash: the read
  // runs in the tenant's context, so another tenant's id is an unknown one (brief dossiers).
  for (const [i, { itemId }] of (doc.dossiers ?? []).entries())
    if ((await ctx.content.get(itemId))?.profile !== 'dossier')
      issues.push({
        path: `dossiers.${i}.itemId`,
        message: 'content.dossier.not-a-dossier',
        params: { id: itemId },
      });
  // The split header's button names an item of this tenant, like a hero's (ADR 025, 2026-11-23).
  const target = doc.type === 'page' ? doc.presentation?.action?.target : undefined;
  if (target?.kind === 'item' && !(await ctx.content.get(target.itemId)))
    issues.push({
      path: 'presentation.action',
      message: 'content.reference.item-unknown',
      params: { id: target.itemId },
    });
  // A tier is the tenant's own or it does not exist (ADR 016 rule 2): the read runs in the
  // tenant's context, so an unknown id and another tenant's id are the same refusal, on every
  // save and again at publish. Until a tier is found, tier access stays unpublishable.
  if (doc.access.level === 'tier')
    for (const id of doc.access.tierIds ?? [])
      if (!(await ctx.accessTiers.get(id)))
        issues.push({
          path: 'access.tierIds',
          message: 'content.reference.tier-unknown',
          params: { id },
        });
  return issues;
}

export async function assertReferences(
  ctx: TransactionContext,
  doc: ContentDocument
): Promise<void> {
  const issues = await referenceIssues(ctx, doc);
  if (issues.length)
    throw new UseCaseError('invalid_input', 'document references unknown data', issues);
}

/** Readiness of one locale plus fresh reference checks: what publish, schedule and the job run. */
export async function assertPublishable(
  ctx: TransactionContext,
  doc: ContentDocument,
  locale: string
): Promise<void> {
  const issues = [...readinessIssues(doc, locale), ...(await referenceIssues(ctx, doc))];
  if (issues.length)
    throw new UseCaseError('invalid_input', `locale "${locale}" cannot be published`, issues);
}

export const ItemWithRevision = z.object({ item: ContentItem, revision: Revision });

/**
 * An item read for editing: the revision plus its chain per locale of the document (#86), so an
 * agent sees what a card or a share preview will show without deriving it.
 */
export const ItemWithEffective = ItemWithRevision.extend({
  effective: z.record(Locale, EffectiveView),
});

const pageExample = {
  slug: 'about',
  document: {
    type: 'page' as const,
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: 'Over ons', en: 'About us' },
    blocks: [
      { type: 'heading' as const, version: 1 as const, props: { text: { nl: 'Wie we zijn' } } },
      {
        type: 'rich-text' as const,
        version: 1 as const,
        props: {
          content: {
            nl: {
              type: 'doc' as const,
              content: [
                {
                  type: 'paragraph' as const,
                  content: [{ type: 'text' as const, text: 'Hallo.' }],
                },
              ],
            },
          },
        },
      },
    ],
  },
};

export const createItem = defineUseCase({
  name: 'content.item.create',
  kind: 'command',
  description:
    'Create a page or article as a draft with its first revision; without a slug one is derived from the title in the default locale and made unique; blocks without an id get one, and patternId copies a pattern into the new document.',
  requires: 'content:write',
  consumes: null,
  input: z.object({
    slug: Slug.optional(),
    document: ContentDocumentInput,
    patternId: z.string().guid().optional(),
  }),
  output: ItemWithRevision,
  examples: [
    { input: pageExample, note: 'Draft in two locales; the English body is not written yet.' },
  ],
  async handler(ctx, { slug: given, document, patternId }) {
    const slug = given ?? (await freeSlug(ctx, document));
    if (document.type === 'page' && isReservedPageSlug(slug))
      throw new UseCaseError('invalid_input', `"${slug}" is reserved`, [
        { path: 'slug', message: 'content.slug.reserved' },
      ]);
    const taken = () => slugTaken(document.type, slug);
    if (await slugHeld(ctx, document.type, slug)) throw taken();
    let blocks: readonly BlockInput[] = document.blocks;
    if (patternId) {
      const pattern = await ctx.patterns.get(patternId);
      if (!pattern) throw notFound('pattern');
      if (blocks.length)
        throw new UseCaseError('invalid_input', 'give blocks or a pattern, not both', [
          { path: 'document.blocks', message: 'content.pattern.blocks-given' },
        ]);
      // A copy, not a link: the new document gets its own block ids.
      blocks = pattern.blocks.map(({ id: _id, ...b }) => b as BlockInput);
    }
    const first =
      document.type === 'article' && !document.presentation
        ? { ...document, presentation: { profile: 'post' as const } }
        : document;
    const doc = finalize(ctx, first, blocks);
    await assertReferences(ctx, doc);
    await assertOneEventPerForm(ctx, doc, null);
    return insertDraft(ctx, slug, doc, taken);
  },
});

/** A new item in draft in every locale, with `doc` as its first revision. */
export async function insertDraft(
  ctx: TransactionContext,
  slug: string,
  doc: ContentDocument,
  taken: () => UseCaseError
) {
  const now = ctx.clock.now();
  const itemId = ctx.ids.next();
  doc = { ...doc, blocks: carryOverviewResolutions(doc.blocks) };
  // ADR 034 rule 4: a new item stores no name beside an erased person's credit either.
  const revision = newRevision(ctx, itemId, await withoutErasedCredits(ctx, doc), now);
  const item: ItemRecord = {
    id: itemId,
    type: doc.type,
    profile: profileOf(doc),
    slug,
    title: doc.title,
    defaultLocale: doc.defaultLocale,
    locales: doc.locales,
    latestRevisionId: revision.id,
    createdAt: now,
    updatedAt: now,
    publication: doc.locales.map(draftLocale),
  };
  if (!(await ctx.content.insert(item, revision))) throw taken();
  await recordRevisionUsages(ctx, revision);
  return { item: toContentItem(item), revision };
}

export const updateItem = defineUseCase({
  name: 'content.item.update',
  kind: 'command',
  description:
    'Save a new revision of an item, never changing what is published. When baseRevisionId is not the latest revision, the document is merged with what was saved since, per field, locale and block id; the result signals the merge even when it writes no revision; a new revision records the merge, and a value both changed differently fails with conflict naming each path (text inside one rich-text block is one value). While an item has its placeholder slug and was never published, a save that gives it a title moves the slug to that title.',
  requires: 'content:write',
  input: z.object({
    itemId: ItemId,
    baseRevisionId: z.string().guid(),
    document: ContentDocumentInput,
  }),
  output: ItemWithRevision.extend({
    merge: z
      .object({ baseRevisionId: z.string().guid(), latestRevisionId: z.string().guid() })
      .nullable(),
  }),
  examples: [
    {
      input: {
        itemId: exampleId(0x1),
        baseRevisionId: exampleId(0x2),
        document: pageExample.document,
      },
    },
  ],
  async handler(ctx, { itemId, baseRevisionId, document }) {
    const item = await lockItem(ctx, itemId);
    await assertEditionWritable(ctx, item);
    if (item.type === 'page' && isStartSlug(item.type, item.slug)) await ctx.mailArchives.lock();
    const { next, previous, merge, provenance, unchanged } = await prepareItemSave(
      ctx,
      item,
      baseRevisionId,
      document
    );
    if (unchanged) return { item: toContentItem(item), revision: unchanged, merge };
    // Decided before the write, which may still refuse; set after it, so a taken slug undoes both.
    const slug = await slugFollowingTitle(ctx, item, previous, next);
    const saved = await writeRevision(ctx, item, next, provenance);
    if (!slug) return { ...saved, merge };
    if (!(await ctx.content.setSlug(itemId, slug, new Date(saved.item.updatedAt))))
      throw slugTaken(item.type, slug);
    return { ...saved, item: { ...saved.item, slug }, merge };
  },
});

/**
 * The address of an item, and its old addresses once it went live (migration 0062).
 * Until a locale has been published once, nobody can have linked to the slug, so it moves without
 * a trace. After that the old slug is kept as an old address of the item (`content_redirects`):
 * the public site forwards it to wherever the item is now, in the same locale, and the slug stays
 * held, so no other item can take it over. Moving back to an old address of the item itself takes
 * it out of that list. Publish rights are not needed and nothing is published: the address is the
 * item's, not a revision's. Rejected: a second command `content.item.rename` beside this one,
 * which gives the edit screen two rules for one field; and refusing a rename of a published item,
 * the earlier rule, which left an editor with a typo in a live address for good.
 */
export const updateSlug = defineUseCase({
  name: 'content.slug.update',
  kind: 'command',
  description:
    'Change the slug of an item. Once a locale has been published, the old slug becomes an old address that forwards to the item and stays held; fails with conflict when another item of the same type has the slug or forwards from it. Leaves revisions and publication untouched.',
  requires: 'content:write',
  input: z.object({ itemId: ItemId, slug: Slug }),
  output: ContentItem,
  examples: [{ input: { itemId: exampleId(0x1), slug: 'over-ons' } }],
  async handler(ctx, { itemId, slug }) {
    const item = await lockItem(ctx, itemId);
    await assertEditionWritable(ctx, item);
    if (item.slug === slug) return toContentItem(item);
    if (item.type === 'page' && isReservedPageSlug(slug))
      throw new UseCaseError('invalid_input', `"${slug}" is reserved`, [
        { path: 'slug', message: 'content.slug.reserved' },
      ]);
    if (await slugHeld(ctx, item.type, slug, itemId)) throw slugTaken(item.type, slug);
    // The write decides, not a read before it: two renames to one free slug cannot both win.
    const now = ctx.clock.now();
    if (!(await ctx.content.setSlug(itemId, slug, now))) throw slugTaken(item.type, slug);
    await ctx.content.dropRedirect(item.type, slug);
    if (item.publication.some((s) => s.firstPublishedAt))
      await ctx.content.addRedirect(itemId, item.type, item.slug, now);
    return toContentItem({ ...item, slug, updatedAt: now });
  },
});

export const getItem = defineUseCase({
  name: 'content.item.get',
  kind: 'query',
  description:
    'Get an item with its publication state and one revision: the latest, or revisionId if given.',
  requires: 'content:read',
  input: z.object({ itemId: ItemId, revisionId: z.string().guid().optional() }),
  output: ItemWithEffective,
  resource: { uriTemplate: 'mycel://content/{itemId}' },
  examples: [{ input: { itemId: exampleId(0x1) } }],
  async handler(ctx, { itemId, revisionId }) {
    const item = await ctx.content.get(itemId);
    if (!item) throw notFound('content item');
    const revision = await ctx.content.revision(itemId, revisionId ?? item.latestRevisionId);
    if (!revision) throw notFound('revision');
    const doc = revision.document;
    const site = (await ctx.siteSettings.images()).value;
    const effective = Object.fromEntries(doc.locales.map((l) => [l, effectiveOf(doc, l, site)]));
    return { item: toContentItem(item), revision, effective };
  },
});

/** An item in a list: the item, and what its latest revision says that a work list shows. */
const ListedItem = ContentItem.extend({
  /** Per locale of the latest revision; a locale it lacks is missing; empty when unreadable. */
  translations: z.record(z.string(), z.enum(['ok', 'behind'])),
  authorIds: z.array(z.string().guid()),
  sectionIds: z.array(z.string().guid()),
  tags: z.array(z.string()),
});

function listedItem(row: ItemRecord, doc: ContentDocument | undefined): z.infer<typeof ListedItem> {
  const article = doc?.type === 'article' ? doc : null;
  return {
    ...toContentItem(row),
    translations: doc ? listedTranslations(doc) : {},
    authorIds: article?.authorIds ?? [],
    sectionIds: article?.sectionIds ?? [],
    tags: article?.tags ?? [],
  };
}

export const listItems = defineUseCase({
  name: 'content.item.list',
  kind: 'query',
  description:
    'List items a page at a time, newest first unless `sort` orders them; narrow by type, slug, `q` (in a title or the slug), the publication state of `locale`, the author, section or tag of the latest revision, when it was last saved, or where a translation stands; `total` counts every match. The translation filter refuses when more than ' +
    MAX_TRANSLATION_WALK +
    ' items match the other filters: narrow those first. Each item says where its translations stand, and its latest authors, sections and tags; an item whose latest document cannot be read says none of those and still lists.',
  requires: 'content:read',
  input: z.object({
    type: ContentType.optional(),
    /** Only items with this profile: the events of a site. */
    profile: ContentProfile.optional(),
    slug: Slug.optional(),
    ...itemListFields,
    after: z.string().guid().optional(),
    limit: Limit,
  }),
  output: z.object({
    items: z.array(ListedItem),
    /** Pass as `after` for the rows that follow, in the same order; null when none do. */
    next: z.string().guid().nullable(),
    total: z.number().int().min(0),
  }),
  examples: [
    { input: { type: 'article' } },
    {
      input: { type: 'article', q: 'budget', locale: 'nl', status: 'draft', sort: 'updated' },
      note: 'Drafts in Dutch with "budget" in a title or the slug, last saved first.',
    },
  ],
  async handler(
    ctx,
    { after, offset, limit, sort, direction, translation, updatedFrom, updatedBefore, ...rest }
  ) {
    const by = sort ?? 'created';
    const filter: ItemFilter = {
      ...rest,
      ...(updatedFrom ? { updatedFrom: new Date(updatedFrom) } : {}),
      ...(updatedBefore ? { updatedBefore: new Date(updatedBefore) } : {}),
    };
    const position: ItemPosition = {
      order: { by, direction: direction ?? defaultDirection(by) },
      after: after ?? null,
      offset: offset ?? 0,
      limit: limit ?? DEFAULT_PAGE_SIZE,
    };
    const page = translation
      ? await listByTranslation(ctx, filter, translation, position)
      : await ctx.content.list(filter, position);
    const documents = await listedDocuments(ctx, page.rows);
    return {
      items: page.rows.map((row) => listedItem(row, documents.get(row.id))),
      next: page.next,
      total: page.total,
    };
  },
});

export const listRevisions = defineUseCase({
  name: 'content.revision.list',
  kind: 'query',
  description: 'List the revisions of an item newest first, with who saved each and when.',
  requires: 'content:read',
  input: z.object({ itemId: ItemId, after: z.string().guid().optional(), limit: Limit }),
  output: z.object({ revisions: z.array(RevisionSummary), next: z.string().guid().nullable() }),
  examples: [{ input: { itemId: exampleId(0x1) } }],
  async handler(ctx, { itemId, after, limit }) {
    if (!(await ctx.content.get(itemId))) throw notFound('content item');
    const page = await ctx.content.revisions(itemId, after ?? null, limit ?? DEFAULT_PAGE_SIZE);
    return { revisions: page.rows, next: page.next };
  },
});

export const diffRevisions = defineUseCase({
  name: 'content.revision.diff',
  kind: 'query',
  description:
    'Compare two revisions of one item as a list of changed paths with the value before and after.',
  requires: 'content:read',
  input: z.object({
    itemId: ItemId,
    fromRevisionId: z.string().guid(),
    toRevisionId: z.string().guid(),
  }),
  output: z.object({
    changes: z.array(
      z.object({ path: z.string(), before: z.unknown().optional(), after: z.unknown().optional() })
    ),
  }),
  examples: [
    {
      input: {
        itemId: exampleId(0x1),
        fromRevisionId: exampleId(0x2),
        toRevisionId: exampleId(0x3),
      },
    },
  ],
  async handler(ctx, { itemId, fromRevisionId, toRevisionId }) {
    const [from, to] = await Promise.all([
      ctx.content.revision(itemId, fromRevisionId),
      ctx.content.revision(itemId, toRevisionId),
    ]);
    if (!from || !to) throw notFound('revision');
    return { changes: diffDocuments(from.document, to.document) };
  },
});

/** Lock, find the locale, apply `change`, save: the shape of every publication command. */
export async function changePublication(
  ctx: TransactionContext,
  itemId: string,
  locale: string,
  change: (state: LocaleState, item: ItemRecord) => Promise<LocaleState>
): Promise<ContentItem> {
  const item = await lockItem(ctx, itemId);
  const state = item.publication.find((s) => s.locale === locale);
  if (!state)
    throw new UseCaseError('invalid_input', `the item has no locale "${locale}"`, [
      { path: 'locale', message: 'content.publish.locale-not-in-item' },
    ]);
  const next = await change(state, item);
  if (next === state) return toContentItem(item);
  const saved: ItemRecord = {
    ...item,
    publication: item.publication.map((s) => (s.locale === locale ? next : s)),
  };
  await ctx.content.save(saved);
  await publishFirstPublications(ctx, item, saved);
  return toContentItem(saved);
}

async function publishableRevision(
  ctx: TransactionContext,
  itemId: string,
  revisionId: string,
  locale: string
): Promise<Revision> {
  const revision = await ctx.content.revision(itemId, revisionId);
  if (!revision) throw notFound('revision');
  // ADR 033 rule 5 for older revisions: `storeRevision` holds new saves, but a restricted
  // revision from before the binding must not go live or be planned afterwards either.
  if (revision.document.access.level !== 'public' && (await ctx.campaigns.byLandingItem(itemId)))
    throw new UseCaseError('conflict', 'a campaign landing page stays public', [
      { path: 'revisionId', message: 'campaign.landing.restricted' },
    ]);
  await assertPublishable(ctx, revision.document, locale);
  await assertOneEventPerForm(ctx, revision.document, itemId);
  return revision;
}

const PublicationTarget = z.object({
  itemId: ItemId,
  revisionId: z.string().guid(),
  locale: Locale,
});
const exampleTarget = {
  itemId: exampleId(0x1),
  revisionId: exampleId(0x2),
  locale: 'nl',
};

export const publishItem = defineUseCase({
  name: 'content.item.publish',
  kind: 'command',
  description:
    'Put one revision live in one locale; other locales and newer drafts are untouched, and any planning for this locale is cancelled. firstPublishedAt (not in the future) keeps the date of a publication elsewhere, such as an imported site.',
  requires: 'content:publish',
  effect: 'publish',
  input: PublicationTarget.extend({
    firstPublishedAt: z.string().datetime({ offset: true }).optional(),
  }),
  output: ContentItem,
  examples: [
    { input: exampleTarget },
    {
      input: { ...exampleTarget, firstPublishedAt: '2023-05-04T09:00:00Z' },
      note: 'An import keeps the date the item was first published on the old site.',
    },
  ],
  handler: (ctx, { itemId, revisionId, locale, firstPublishedAt }) =>
    changePublication(ctx, itemId, locale, async (state) => {
      const revision = await publishableRevision(ctx, itemId, revisionId, locale);
      const doc = revision.document;
      if (doc.type === 'article' && doc.profile === 'edition' && doc.delivery.web) {
        const list = await editionArchiveList(ctx, itemId, doc);
        if (list) await ensureArchiveAddresses(ctx, list, [locale]);
      }
      const now = ctx.clock.now();
      const originallyAt = firstPublishedAt ? new Date(firstPublishedAt) : undefined;
      if (originallyAt && originallyAt > now)
        throw new UseCaseError('invalid_input', 'a first publication lies in the past', [
          { path: 'firstPublishedAt', message: 'content.publish.first-in-future' },
        ]);
      const next = publish(state, revisionId, now, originallyAt);
      if (next !== state) await planShareCard(ctx, itemId, locale, revisionId);
      return next;
    }),
});

export const unpublishItem = defineUseCase({
  name: 'content.item.unpublish',
  kind: 'command',
  description:
    'Take one locale of an item offline and cancel its planning; other locales stay as they are.',
  requires: 'content:publish',
  effect: 'publish',
  input: z.object({ itemId: ItemId, locale: Locale }),
  output: ContentItem,
  examples: [{ input: { itemId: exampleTarget.itemId, locale: 'nl' } }],
  handler: (ctx, { itemId, locale }) =>
    changePublication(ctx, itemId, locale, async (state) =>
      state.publishedRevisionId || state.scheduleId ? unpublish(state) : state
    ),
});

export const scheduleItem = defineUseCase({
  name: 'content.item.schedule',
  kind: 'command',
  description:
    'Plan one revision to go live in one locale at a future time; exactly that revision is published, and scheduling again replaces the plan.',
  requires: 'content:publish',
  effect: 'publish',
  input: PublicationTarget.extend({ at: z.string().datetime({ offset: true }) }),
  output: ContentItem,
  examples: [{ input: { ...exampleTarget, at: '2030-01-01T09:00:00+01:00' } }],
  handler: (ctx, { itemId, revisionId, locale, at }) =>
    changePublication(ctx, itemId, locale, async (state, item) => {
      if (item.profile === 'edition' && !(await ctx.mailEditions.forItem(itemId)).length)
        throw new UseCaseError('conflict', 'schedule sending the edition instead', [
          { path: '', message: 'mailing.edition.schedule-web' },
        ]);
      const when = new Date(at);
      if (when.getTime() <= ctx.clock.now().getTime())
        throw new UseCaseError('invalid_input', 'the time is not in the future', [
          { path: 'at', message: 'content.schedule.not-in-future' },
        ]);
      await publishableRevision(ctx, itemId, revisionId, locale);
      const scheduleId = ctx.ids.next();
      // The key carries locale and scheduleId: an open job for an older plan never blocks this
      // one, and the handler recognises such a job as stale (brief #8a § 4).
      await ctx.jobs.enqueue({
        type: 'content.publish',
        key: jobKey('content.publish', `${itemId}:${locale}:${scheduleId}`),
        runAt: when,
        payload: { itemId, revisionId, locale, scheduleId },
      });
      return schedule(state, revisionId, when, scheduleId);
    }),
});

export const unscheduleItem = defineUseCase({
  name: 'content.item.unschedule',
  kind: 'command',
  description: 'Cancel the planned publication of one locale; what is live stays live.',
  requires: 'content:publish',
  effect: 'publish',
  input: z.object({ itemId: ItemId, locale: Locale }),
  output: ContentItem,
  examples: [{ input: { itemId: exampleTarget.itemId, locale: 'nl' } }],
  handler: (ctx, { itemId, locale }) =>
    changePublication(ctx, itemId, locale, async (state) =>
      state.scheduleId ? unschedule(state) : state
    ),
});

/**
 * The `content.publish` job (ADR 018 rule 1): publish exactly the pinned revision, under the item
 * lock. A job whose plan was cancelled, replaced or already carried out is a successful no-op; a
 * job that runs early asks to be run again at the pinned time. A revision that is no longer
 * publishable throws, so the worker's retry and exhaustion route takes over and what is live
 * stays live (#17 makes exhausted jobs visible).
 */
export async function publishScheduled(
  ctx: TransactionContext,
  job: JobPayload<'content.publish'>
): Promise<JobOutcome> {
  const item = await ctx.content.lock(job.itemId);
  if (!item) return {};
  const state = item.publication.find((s) => s.locale === job.locale);
  const run = scheduledRun(state, job, ctx.clock.now());
  if (run.kind === 'stale' || !state) return {};
  // A legacy web-only schedule of an unsent edition must be withdrawn on upgrade.
  if (item.profile === 'edition' && !(await ctx.mailEditions.forItem(item.id)).length) {
    await ctx.content.save({
      ...item,
      publication: item.publication.map((s) => (s.locale === job.locale ? unschedule(s) : s)),
    });
    return {};
  }
  if (run.kind === 'early') return { next: run.at };
  // A suspended site publishes nothing (ADR 015 rule 7); the job comes back tomorrow with its
  // pin, instead of using up attempts or losing the planned revision.
  try {
    requireActive(ctx.principal);
  } catch (e) {
    if (e instanceof UseCaseError && e.code === 'suspended')
      return { next: new Date(ctx.clock.now().getTime() + SUSPENDED_RETRY_MS) };
    throw e;
  }
  await publishableRevision(ctx, job.itemId, run.revisionId, job.locale);
  const published = {
    ...item,
    publication: item.publication.map((s) =>
      s.locale === job.locale ? publish(s, run.revisionId, ctx.clock.now()) : s
    ),
  };
  await ctx.content.save(published);
  await publishFirstPublications(ctx, item, published);
  await planShareCard(ctx, job.itemId, job.locale, run.revisionId);
  return {};
}

/**
 * A human publisher clears the machine-translation marker of one locale (ADR 024). It lives with
 * content, not assist: it writes a revision and needs `content:publish`, whatever produced the
 * text; the issue key stays the one the editor already shows.
 */
export const approveTranslation = defineUseCase({
  name: 'content.translation.approve',
  kind: 'command',
  description: 'Approve the machine-translated fields of one locale as a human publisher.',
  requires: 'content:publish',
  actors: ['operator'],
  input: z
    .object({ itemId: ItemId, locale: z.string().min(2), baseRevisionId: z.string().guid() })
    .strict(),
  output: z.object({ revisionId: z.string().guid() }),
  examples: [
    { input: { itemId: EXAMPLE_IDS.item, locale: 'en', baseRevisionId: EXAMPLE_IDS.item } },
  ],
  async handler(ctx, input) {
    const item = await lockItem(ctx, input.itemId);
    assertBase(item, input.baseRevisionId);
    const revision = await ctx.content.revision(item.id, item.latestRevisionId);
    if (!revision) throw notFound('revision');
    if (!revision.document.locales.includes(input.locale))
      throw new UseCaseError('invalid_input', 'locale', [
        { path: '', message: 'assist.error.locale' },
      ]);
    const markers = { ...(revision.document.machineTranslation ?? {}) };
    delete markers[input.locale];
    const written = await writeRevision(
      ctx,
      item,
      ContentDocument.parse({ ...revision.document, machineTranslation: markers }),
      undefined,
      input.locale
    );
    return { revisionId: written.revision.id };
  },
});

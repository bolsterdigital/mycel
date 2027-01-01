// The content model (ADR 012, amended by ADR 018 and ADR 020): one item identity, immutable
// revisions holding the whole document, and a publication state per locale. A document is
// `{ type, title, locales, blocks, seo, access }` plus article fields; every localisable field is
// a `{ [locale]: value }` map on the same document (ADR 007).
//
// Drafts may miss translations; `readinessIssues` is the per-locale check that publishing and
// scheduling run, so a fallback never makes an unfinished translation look published. Rejected:
// one document per locale, and draft and live as two tables of documents (ADR 012 rule 4).

import { Uuid } from '../util/ids.js';
import { ImagePlacement } from '../media/placement.js';
import { VacancyDetails } from './vacancy/details.js';
import { ArticlePresentation, mediaRecording } from './header/article-profile.js';
import { z } from 'zod';
import { PodcastLink } from './podcast/link.js';
import { httpUrl } from '../util/http-url.js';
import { Actor } from '../principal.js';
import { Locale, localized } from '../i18n/locale.js';
import { isBlankDoc } from './rich-text.js';
import {
  Block,
  BlockAction,
  BlockInput,
  allBlocks,
  blockLocalized,
  blockReferenceRows,
  blockTreeIssues,
  type BlockInput as BlockInputT,
  type ReferenceType,
} from './blocks.js';

export const ContentType = z.enum(['page', 'article']);
export type ContentType = z.infer<typeof ContentType>;

/** One lowercase ASCII path segment, the probe's grammar; not localised in v1. */
export const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, 'content.slug.invalid');

/**
 * Page slugs that would shadow a route of the public site or the platform (docs/reference/
 * content-model.md). Strings that parse as a Locale are reserved as well, so adding a locale to a
 * tenant later can never take over an existing page's URL. `index` is not reserved: it is the
 * page served at `/`.
 */
export const RESERVED_PAGE_SLUGS = [
  'admin',
  'api',
  'internal',
  'v1',
  'confirm',
  'reader',
  'articles',
  'authors',
  'sections',
  // `/podcasts`, a podcast's page and its feed (ADR 046 rule 6).
  'podcasts',
  'tags',
  'assets',
  '_app',
  // `/media/<id>/<variant>` is the delivery route of every site (TODO #10).
  'media',
  'healthz',
  'thanks',
  // The site search of every locale (`/search`, `/en/search`).
  'search',
  'robots.txt',
  'favicon.ico',
] as const;

export function isReservedPageSlug(slug: string): boolean {
  return (
    (RESERVED_PAGE_SLUGS as readonly string[]).includes(slug) || Locale.safeParse(slug).success
  );
}

/** Letters that NFKD does not split into a base letter plus accent. */
const LETTERS: Record<string, string> = { ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe', ł: 'l', đ: 'd' };

/**
 * A slug from a title (editor trial 2026-10-28: editors start at the title, the slug follows): accents dropped,
 * lowercase ASCII, every other run of characters one hyphen, at most 63 characters. Empty when
 * nothing of the title survives; the caller then picks a fallback.
 */
export function slugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[ßæøœłđ]/g, (c) => LETTERS[c] ?? c)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 63)
    .replace(/^-+|-+$/g, '');
}

/** Tags are strings (ADR 012 rule 3); this is their identity: NFC, trimmed, lowercase, single spaces. */
export function canonicalTag(tag: string): string {
  return tag.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

const TAG = /^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*$/u;
export const MAX_TAGS = 20;
export const Tags = z
  .array(z.string().max(200))
  .max(100)
  .transform((tags) => [...new Set(tags.map(canonicalTag))])
  .pipe(z.array(z.string().min(1).max(50).regex(TAG, 'content.tag.invalid')).max(MAX_TAGS));

const CanonicalUrl = httpUrl('content.seo.canonical.invalid');

/**
 * Search and sharing metadata, stored with the revision. A present field is an explicit override;
 * an absent one inherits along the chain in `effective.ts` (#86). `imageId` names a media asset
 * (#10), never a vendor URL.
 */
export const Seo = z
  .object({
    title: localized(z.string().min(1).max(200)).optional(),
    description: localized(z.string().min(1).max(500)).optional(),
    noindex: z.boolean().default(false),
    canonical: CanonicalUrl.optional(),
    imageId: Uuid.optional(),
    /**
     * The alt of the own share image per locale (`og:image:alt`): alt text belongs to a use, so a
     * share image chosen here is described here. Ignored without `imageId`.
     */
    imageAlt: localized(
      z.string().min(1).max(1000).regex(/\S/, 'content.image.alt-empty')
    ).optional(),
  })
  .strict();

/**
 * How the item presents itself where it is featured elsewhere; the image stays
 * `featuredImageId`. The title replaces the item's title only there, never in `<title>`.
 */
const Featured = z
  .object({
    title: localized(z.string().min(1).max(200)).optional(),
    description: localized(z.string().min(1).max(500)).optional(),
  })
  .strict();

/** ADR 016 rule 3 with ADR 018 rule 6: who may read the body, and what everyone else sees. */
export const Teaser = z.union([
  z.literal('lead'),
  z.literal('marker'),
  z.object({ blocks: z.number().int().min(0).max(200) }).strict(),
]);
export const Access = z
  .object({
    level: z.enum(['public', 'members', 'tier']),
    tierIds: z.array(Uuid).min(1).max(20).optional(),
    teaser: Teaser.default('lead'),
  })
  .strict();
export type Access = z.infer<typeof Access>;

const Correction = z
  .object({
    date: z.string().date(),
    text: localized(z.string().min(1).max(2000)),
  })
  .strict();

/**
 * ADR 012 rule 5. Only what an editor configures: `sentAt` and `campaignId` are written by the
 * mailing module when it sends (fase 4), never by a content save.
 */
const Delivery = z
  .object({
    web: z.boolean().default(true),
    email: z
      .object({
        listId: z.string().regex(/^(?:[a-z0-9][a-z0-9-]{0,62})?$/),
        subject: z.record(Locale, z.string().min(1).max(200)),
        preheader: localized(z.string().min(1).max(150)).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const LocaleList = z
  .array(Locale)
  .min(1)
  .max(10)
  .refine((l) => new Set(l).size === l.length, 'i18n.locales.duplicate');

/** An empty map is "describes the image" without a description: the image block's refusal. */
const HeroAlt = z
  .record(Locale, z.string().min(1).max(1000).regex(/\S/, 'content.image.alt-empty'))
  .refine((value) => Object.keys(value).length > 0, 'content.image.alt-required');

/**
 * The built-in type profiles of a page (ADR 022 rule 3): validated metadata, presentation and
 * listings on top of `page`, with the page's revisions, publication, slug and export. Fixed when
 * the item is created, like its type. Rejected: an `events` entity with its own table and read
 * route, which would duplicate what a page has (brief events-profile).
 *
 * `dossier` is a theme page that bundles related pages and articles (MY-260): an item names up to
 * three dossiers in its document (`dossiers`), overviews filter on them and each member shows a
 * dossier box. It adds no metadata of its own. Rejected: a dossier entity beside a page, the
 * post type plus term pair whose sync needed a trash cascade in Dreamkit (brief dossiers).
 *
 * `zone` is a page that is shown inside other pages, never on its own (brief prefooter): the
 * pre-footer that the navigation places between the content and the footer. It has no public
 * route and is left out of search, the sitemap, feeds and overviews.
 *
 * `edition` is the one profile of an article (ADR 042 rule 1): a newsletter edition, published
 * with `delivery.email` and left out of the site's article overviews, section archives and feeds,
 * which list it only when they ask for editions. Rejected: a third stored type, which would need a
 * second editor, revision history, read route, export and erasure path (ADR 012).
 */
export const PAGE_PROFILES = ['event', 'zone', 'dossier', 'vacancy'] as const;
export const ARTICLE_TYPE_PROFILES = ['edition'] as const;
export const CONTENT_PROFILES = [...PAGE_PROFILES, ...ARTICLE_TYPE_PROFILES] as const;
export const ContentProfile = z.enum(CONTENT_PROFILES);
export type ContentProfile = z.infer<typeof ContentProfile>;

/**
 * A date and time on the wall clock of the site's time zone (`2026-12-05T20:00`): the value of a
 * `datetime-local` field, shown as typed and compared as text. Rejected: an instant with an
 * offset, which every form and representation would convert, and which an operator with another
 * time zone of their own would shift.
 */
export const LocalDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'content.event.date-invalid')
  .refine((v) => {
    const d = new Date(`${v}:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 16) === v;
  }, 'content.event.date-invalid');

/**
 * How to register for an event: a form of the site, or a link elsewhere (ADR 022 rule 3, amended
 * 2026-12-31). Absent: there is nothing to register for. Without `closesAt` it closes as the event
 * starts. A maximum would stand beside `closesAt`.
 */
export const EventRegistration = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('form'),
      formId: z.string().guid('content.event.registration-form-required'),
      closesAt: LocalDateTime.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('link'),
      url: httpUrl('content.event.registration-url-invalid'),
      closesAt: LocalDateTime.optional(),
    })
    .strict(),
]);
export type EventRegistration = z.infer<typeof EventRegistration>;

/**
 * What makes a page an event: when, and where or online. Every field may wait in a draft;
 * publishing asks for the start (`readinessIssues`). The location is one text per locale, name
 * and address together, as on a poster.
 */
export const EventDetails = z
  .object({
    startsAt: LocalDateTime.optional(),
    endsAt: LocalDateTime.optional(),
    location: localized(z.string().min(1).max(500)).optional(),
    onlineUrl: httpUrl('content.event.online-url-invalid').optional(),
    registration: EventRegistration.optional(),
  })
  .strict();
export type EventDetails = z.infer<typeof EventDetails>;

/** A document's profile, null for an ordinary page or article. */
export function profileOf(doc: {
  type: ContentType;
  profile?: ContentProfile | undefined;
}): ContentProfile | null {
  return doc.profile ?? null;
}

/** How many dossiers one page or article can belong to. */
const MAX_DOSSIERS = 3;

/**
 * The dossiers a page or article belongs to (ADR 012, amended 2026-11-19): ids of pages with the
 * `dossier` profile in this tenant, in the order their boxes show. Stored in the revision like an
 * article's section, so it travels through revisions, the merge and export. The tenant check is
 * `referenceIssues`. Rejected: rows in `content_block_refs`, which would make a dossier with
 * members refuse the trash, where the brief wants its boxes to disappear.
 */
const Dossiers = z
  .array(z.object({ itemId: Uuid }).strict())
  .max(MAX_DOSSIERS, 'content.dossier.too-many')
  .refine((d) => new Set(d.map((v) => v.itemId)).size === d.length, 'content.dossier.duplicate');

/** The closed choice of article headers (ADR 025 rule 3). */

/**
 * The closed choice of page headers (ADR 025, amended 2026-11-23): the article's two plus `split`,
 * title, lead and at most one button in a panel beside the image. Rejected: `split` for articles,
 * whose meta line and byline have no place in a panel, and a free composition of the header.
 */
export const PAGE_HEADERS = ['standard', 'cover', 'split'] as const;
export const DOCUMENT_HEADERS = [...PAGE_HEADERS, 'wide'] as const;
export type DocumentHeader = (typeof DOCUMENT_HEADERS)[number];

/**
 * The closed choice of page layouts (ADR 025, amended 2026-12-24): `reading` centres every part on
 * its own rail, `frame` starts them all on the edge of the site's frame, for a front page or an
 * archive. Rejected: the choice on an article, whose text is what `reading` is for, and deriving
 * it from the blocks, which would turn the page over when an editor adds a paragraph.
 */
export const PAGE_LAYOUTS = ['reading', 'frame'] as const;
export type PageLayout = (typeof PAGE_LAYOUTS)[number];

/** How many sections an article stands in at most (ADR 012 rule 1, amended 2026-12-28). */
export const MAX_SECTIONS = 5;

const DocumentAccess = Access.prefault({ level: 'public' });
const NewDocumentAccess = Access.optional();

function documentSchemas<
  B extends typeof Block | typeof BlockInput,
  A extends typeof DocumentAccess | typeof NewDocumentAccess,
>(block: B, access: A) {
  const base = {
    title: localized(z.string().min(1).max(200)),
    defaultLocale: Locale,
    locales: LocaleList,
    blocks: z.array(block).max(1000),
    machineTranslation: z.record(Locale, z.array(z.string().min(1))).optional(),
    /** The image on the item's own page, after title and lead (#86); nothing inherits into it. */
    heroImageId: Uuid.optional(),
    /**
     * What the hero image says, per locale (#99), like an image block's alt. Absent: the image is
     * decorative and the title and lead carry the meaning. Present: it describes the image, so
     * every published locale needs one; only with a hero image.
     */
    heroAlt: HeroAlt.optional(),
    /**
     * Where the item is featured elsewhere (cards, grids, collections): its own image, title and
     * description. Each falls back along the chain in `effective.ts` when absent.
     */
    featuredImageId: Uuid.optional(),
    heroPlacement: ImagePlacement.optional(),
    featuredPlacement: ImagePlacement.optional(),
    featured: Featured.optional(),
    /** The introduction under the title, on pages and articles alike (#86). */
    lead: localized(z.string().min(1).max(1000)).optional(),
    // Zod 4 defaults return directly; prefault keeps parsing the nested defaults as Zod 3 did.
    seo: Seo.prefault({}),
    access,
    /**
     * `false` hides the site's pre-footer zone on this item (a campaign landing page, a thank-you
     * page); absent shows it. Not part of the document header (ADR 025). Rejected: `true` as a
     * stored default, which every revision would carry for nothing.
     */
    prefooter: z.literal(false).optional(),
    /** `false` keeps the announcement bar off this item (ADR 045 rule 7), as `prefooter`. */
    announcement: z.literal(false).optional(),
    /** Absent: the item belongs to no dossier. Never on a dossier page itself. */
    dossiers: Dossiers.optional(),
    /** `false` hides the dossier box under this item; absent shows it, as `prefooter`. */
    showDossier: z.literal(false).optional(),
  };
  const page = z
    .object({
      type: z.literal('page'),
      ...base,
      /** Fixed at creation (`content.profile.immutable`); absent on an ordinary page. */
      profile: z.enum(PAGE_PROFILES).optional(),
      /** Only on a page with the `event` profile. */
      event: EventDetails.optional(),
      vacancy: VacancyDetails.optional(),
      /**
       * How this page's document header looks (ADR 025, amended 2026-11-23); absent reads as
       * `standard`. The `action` is the split header's one button, the same shape as a hero
       * block's; a target that is no longer available renders nothing, as in the navigation
       * (ADR 036). Rejected: a `content_block_refs` row for it, which belongs to a block id.
       * `layout` is how the page's parts stand (`PAGE_LAYOUTS`); absent reads as `reading`.
       */
      presentation: z
        .object({
          header: z.enum(PAGE_HEADERS).optional(),
          action: BlockAction.optional(),
          layout: z.enum(PAGE_LAYOUTS).optional(),
        })
        .strict()
        .optional(),
    })
    .strict();
  const article = z
    .object({
      type: z.literal('article'),
      ...base,
      /** `edition` (ADR 042), fixed at creation like a page's profile; absent on an article. */
      profile: z.enum(ARTICLE_TYPE_PROFILES).optional(),
      authorIds: z
        .array(Uuid)
        .max(20)
        .refine((a) => new Set(a).size === a.length, 'content.authors.duplicate')
        .default([]),
      /** In the editor's order; a card shows the first (ADR 012 rule 1, amended 2026-12-28). */
      sectionIds: z
        .array(Uuid)
        .max(MAX_SECTIONS, 'content.sections.too-many')
        .refine((a) => new Set(a).size === a.length, 'content.sections.duplicate')
        .default([]),
      /** The podcast it belongs to, as an episode or as news (ADR 046 rule 2); absent: none. */
      podcast: PodcastLink.optional(),
      series: localized(z.string().trim().min(1).max(160)).optional(),
      tags: Tags.default([]),
      corrections: z.array(Correction).max(100).default([]),
      delivery: Delivery.prefault({}),
      /**
       * `false` keeps the site's paywall message off this article, and out of the count of free
       * ones (ADR 050 rule 4). Only on an open article, so nobody reads it as "this one is open".
       */
      paywall: z.literal(false).optional(),
      /**
       * How this article's document header looks (ADR 025 rule 3); absent reads as `standard`, so
       * old revisions need no conversion. Only on an article: a page's strict schema refuses it.
       */
      presentation: ArticlePresentation.optional(),
    })
    .strict();
  return z.discriminatedUnion('type', [page, article]).superRefine((doc, ctx) => {
    for (const issue of documentIssues(doc as DocumentShape))
      ctx.addIssue({ code: 'custom', ...issue });
  });
}

/**
 * The document schemas as types with a name. The declaration of `useCases` writes every schema
 * without one out in full at each use case that has it, and the compiler stops at a million
 * characters (TS7056); sixteen use cases carry a document, which was close to half of that.
 * Rejected: `z.ZodType<ContentDocument>` as for `Block`, which would lose the schema's own methods.
 */
type StoredDocument = ReturnType<typeof documentSchemas<typeof Block, typeof DocumentAccess>>;
type SentDocument = ReturnType<typeof documentSchemas<typeof BlockInput, typeof DocumentAccess>>;
type NewDocument = ReturnType<typeof documentSchemas<typeof BlockInput, typeof NewDocumentAccess>>;
export interface ContentDocumentSchema extends StoredDocument {}
export interface ContentDocumentInputSchema extends SentDocument {}
export interface NewDocumentInputSchema extends NewDocument {}

/** A stored revision's document: every block has its id. */
export const ContentDocument: ContentDocumentSchema = documentSchemas(Block, DocumentAccess);
export type ContentDocument = z.infer<typeof ContentDocument>;

/** A document as a caller sends it: new blocks may omit their id. */
export const ContentDocumentInput: ContentDocumentInputSchema = documentSchemas(
  BlockInput,
  DocumentAccess
);
export type ContentDocumentInput = z.infer<typeof ContentDocumentInput>;

/**
 * A document as `content.item.create` takes it: without `access` the site's paywall setting says
 * how it starts (ADR 050 rule 3), so here an access nobody named stays absent. Every other write
 * replaces a whole document, where absent means public.
 */
export const NewDocumentInput: NewDocumentInputSchema = documentSchemas(
  BlockInput,
  NewDocumentAccess
);
export type NewDocumentInput = z.infer<typeof NewDocumentInput>;

type DocumentShape = ContentDocumentInput;

/** Every localised map of a document, with its path and whether a published locale needs it. */
export function localizedFields(
  doc: DocumentShape
): { path: (string | number)[]; value: Record<string, unknown>; required: boolean }[] {
  const fields: { path: (string | number)[]; value: Record<string, unknown>; required: boolean }[] =
    [{ path: ['title'], value: doc.title, required: true }];
  if (doc.seo.title) fields.push({ path: ['seo', 'title'], value: doc.seo.title, required: false });
  if (doc.seo.description)
    fields.push({ path: ['seo', 'description'], value: doc.seo.description, required: false });
  if (doc.seo.imageAlt)
    fields.push({ path: ['seo', 'imageAlt'], value: doc.seo.imageAlt, required: false });
  if (doc.featured?.title)
    fields.push({ path: ['featured', 'title'], value: doc.featured.title, required: false });
  if (doc.featured?.description)
    fields.push({
      path: ['featured', 'description'],
      value: doc.featured.description,
      required: false,
    });
  // A lead given in one locale is part of the visible item in every published locale.
  if (doc.lead) fields.push({ path: ['lead'], value: doc.lead, required: true });
  // A described hero is described in every published locale, as an image block's alt is.
  if (doc.heroAlt) fields.push({ path: ['heroAlt'], value: doc.heroAlt, required: true });
  if (doc.type === 'page' && doc.presentation?.action)
    fields.push({
      path: ['presentation', 'action', 'label'],
      value: doc.presentation.action.label,
      required: true,
    });
  if (doc.type === 'page' && doc.vacancy) {
    for (const key of ['location', 'salaryNote'] as const) {
      const value = doc.vacancy[key];
      if (value) fields.push({ path: ['vacancy', key], value, required: false });
    }
  }
  if (doc.type === 'page' && doc.event?.location)
    fields.push({ path: ['event', 'location'], value: doc.event.location, required: true });
  allBlocks(doc.blocks).forEach((b, i) => {
    for (const f of blockLocalized(b)) fields.push({ ...f, path: ['blocks', i, ...f.path] });
  });
  if (doc.type === 'article') {
    if (doc.series) fields.push({ path: ['series'], value: doc.series, required: false });
    doc.corrections.forEach((c, i) =>
      fields.push({ path: ['corrections', i, 'text'], value: c.text, required: true })
    );
    if (doc.delivery.email) {
      fields.push({
        path: ['delivery', 'email', 'subject'],
        value: doc.delivery.email.subject,
        required: true,
      });
      if (doc.delivery.email.preheader)
        fields.push({
          path: ['delivery', 'email', 'preheader'],
          value: doc.delivery.email.preheader,
          required: false,
        });
    }
  }
  return fields;
}

/** Shape-independent invariants, for every save (drafts included). */
function documentIssues(doc: DocumentShape): { path: (string | number)[]; message: string }[] {
  const issues: { path: (string | number)[]; message: string }[] = [];
  if (!doc.locales.includes(doc.defaultLocale))
    issues.push({ path: ['defaultLocale'], message: 'i18n.default-not-in-locales' });
  // A value for a locale the document does not have is a mistake, not a hidden translation.
  for (const field of localizedFields(doc))
    for (const key of Object.keys(field.value))
      if (!doc.locales.includes(key))
        issues.push({ path: [...field.path, key], message: 'i18n.locale-not-in-document' });
  if (doc.type === 'article' && doc.profile !== 'edition' && doc.delivery.email) {
    if (!doc.delivery.email.listId)
      issues.push({
        path: ['delivery', 'email', 'listId'],
        message: 'content.publish.edition-delivery-required',
      });
    if (!Object.keys(doc.delivery.email.subject).length)
      issues.push({ path: ['delivery', 'email', 'subject'], message: 'i18n.localized.empty' });
  }
  if (doc.type === 'article' && doc.profile === 'edition' && doc.podcast)
    issues.push({ path: ['podcast'], message: 'content.podcast.on-edition' });
  if (doc.heroAlt && !doc.heroImageId)
    issues.push({ path: ['heroAlt'], message: 'content.hero.alt-without-image' });
  if (doc.type === 'page' && doc.vacancy && doc.profile !== 'vacancy')
    issues.push({ path: ['vacancy'], message: 'content.vacancy.profile' });
  if (doc.type === 'page') issues.push(...eventIssues(doc));
  if (doc.type === 'page' && doc.presentation?.action && doc.presentation.header !== 'split')
    issues.push({ path: ['presentation', 'action'], message: 'content.header.action-split-only' });
  // A dossier belongs to no dossier: not to itself, and no hierarchy (brief dossiers).
  if (doc.type === 'page' && doc.profile === 'dossier' && doc.dossiers?.length)
    issues.push({ path: ['dossiers'], message: 'content.dossier.on-dossier' });
  for (const [i, block] of doc.blocks.entries())
    for (const locale of Object.keys(block.name ?? {}))
      if (!doc.locales.includes(locale))
        issues.push({
          path: ['blocks', i, 'name', locale],
          message: 'i18n.locale-not-in-document',
        });
  for (const issue of blockTreeIssues(doc.blocks))
    issues.push({ path: ['blocks', ...issue.path], message: issue.message });
  issues.push(...accessIssues(doc));
  return issues;
}

function eventIssues(
  doc: Extract<DocumentShape, { type: 'page' }>
): { path: (string | number)[]; message: string }[] {
  const event = doc.event;
  if (!event) return [];
  if (doc.profile !== 'event') return [{ path: ['event'], message: 'content.event.not-an-event' }];
  if (event.endsAt && !event.startsAt)
    return [{ path: ['event', 'endsAt'], message: 'content.event.end-without-start' }];
  // Wall-clock values of one zone compare as text.
  if (event.endsAt && event.startsAt && event.endsAt < event.startsAt)
    return [{ path: ['event', 'endsAt'], message: 'content.event.ends-before-start' }];
  return [];
}

function accessIssues(doc: DocumentShape): { path: (string | number)[]; message: string }[] {
  // A new document that names none is checked once it has one (`newArticleAccess`, `finalize`).
  const access: Access | undefined = doc.access;
  if (!access) return [];
  const issues: { path: (string | number)[]; message: string }[] = [];
  const { level, tierIds, teaser } = access;
  if (level === 'tier' && !tierIds)
    issues.push({ path: ['access', 'tierIds'], message: 'content.access.tier-ids-required' });
  if (level !== 'tier' && tierIds)
    issues.push({ path: ['access', 'tierIds'], message: 'content.access.tier-ids-unexpected' });
  if (doc.type === 'article' && doc.paywall === false && level !== 'public')
    issues.push({ path: ['paywall'], message: 'content.paywall.on-closed' });
  // A paywall boundary only means something as the marker teaser, and then exactly once at the
  // top of the tree; nested boundaries would make "everything above" ambiguous.
  const topLevel = doc.blocks.filter((b) => b.type === 'paywall').length;
  const total = allBlocks(doc.blocks as readonly BlockInputT[]).filter(
    (b) => b.type === 'paywall'
  ).length;
  if (teaser === 'marker' && (topLevel !== 1 || total !== 1))
    issues.push({ path: ['access', 'teaser'], message: 'content.access.marker-needs-one-paywall' });
  if (teaser !== 'marker' && total > 0)
    issues.push({ path: ['blocks'], message: 'content.access.paywall-without-marker' });
  if (typeof teaser === 'object' && teaser.blocks > doc.blocks.length)
    issues.push({
      path: ['access', 'teaser', 'blocks'],
      message: 'content.access.teaser-too-long',
    });
  return issues;
}

/**
 * What stops `locale` of this document from being published (ADR 018 rule 9): the locale must be
 * one of the document's, every required visible field must have a value in it (no fallback), and a
 * restricted article with the default teaser needs its lead; authors are optional (ADR 012).
 * References, an article's tiers among them, are checked separately, against the tenant's data
 * (`referenceIssues`).
 */
export function readinessIssues(
  doc: ContentDocument,
  locale: string
): { path: string; message: string }[] {
  const issues: { path: string; message: string }[] = [];
  if (!doc.locales.includes(locale))
    return [{ path: 'locale', message: 'content.publish.locale-not-in-document' }];
  for (const field of localizedFields(doc))
    if (field.required && (field.value[locale] === undefined || isBlankDoc(field.value[locale])))
      issues.push({ path: field.path.join('.'), message: 'content.publish.missing-translation' });
  // An event without a start cannot be listed by date, so it is not published without one.
  if (doc.type === 'page' && doc.profile === 'event' && !doc.event?.startsAt)
    issues.push({ path: 'event.startsAt', message: 'content.publish.event-start-required' });
  if (doc.type === 'article') {
    if (doc.access.level !== 'public' && doc.access.teaser === 'lead' && !doc.lead)
      issues.push({ path: 'lead', message: 'content.publish.teaser-lead-required' });
    // The recording an episode plays: a file of its own, or a managed video, the first in the
    // document (ADR 046 rule 3).
    if (doc.podcast?.kind === 'episode' && !doc.podcast.audioId && !mediaRecording(doc))
      issues.push({ path: 'podcast', message: 'content.publish.episode-recording-required' });
    // An edition is published to be sent: a list and a subject (ADR 042 rule 1), the subject per
    // locale through `localizedFields` like every required visible field.
    if (doc.profile === 'edition' && !doc.delivery.email?.listId)
      issues.push({ path: 'delivery.email', message: 'content.publish.edition-delivery-required' });
  }
  for (const path of doc.machineTranslation?.[locale] ?? [])
    issues.push({ path, message: 'content.publish.machine-translation-unreviewed' });
  return issues;
}

/**
 * The image uses in the blocks that are not decorative and have no alt yet (ADR 020 rule 3,
 * 2026-11-22): what an import or an editor placed without a description. A warning beside
 * `readinessIssues`, never a refusal, and the same in every locale; `blockId` is the top-level
 * block that holds the use, `path` the use's alt. The hero has no such state: without `heroAlt` it
 * is decorative (ADR 025 rule 2). `media/listing.ts` asks the same question per file.
 */
export function altWarnings(
  doc: Pick<ContentDocument, 'blocks'>
): { path: string; blockId: string; message: 'content.publish.alt-missing' }[] {
  const out: { path: string; blockId: string; message: 'content.publish.alt-missing' }[] = [];
  const walk = (value: unknown, path: (string | number)[], blockId: string): void => {
    if (Array.isArray(value)) return value.forEach((v, i) => walk(v, [...path, i], blockId));
    if (typeof value !== 'object' || value === null) return;
    const fields = value as Record<string, unknown>;
    if (typeof fields.mediaId === 'string' && fields.decorative === false && fields.alt === null)
      out.push({
        path: [...path, 'alt'].join('.'),
        blockId,
        message: 'content.publish.alt-missing',
      });
    for (const [key, v] of Object.entries(fields)) walk(v, [...path, key], blockId);
  };
  doc.blocks.forEach((b, i) => walk(b.props, ['blocks', i, 'props'], b.id));
  return out;
}

/**
 * The images the document itself names, outside its blocks: the hero, the featured image and the
 * share image. `slot` is the usage's block id in `media_usages`; the colon keeps it apart from every
 * block id (`BlockId`), so no block can take it. `path` is the issue path of a refusal.
 */
export type DocumentMediaSlot = 'doc:hero' | 'doc:featured' | 'doc:seo';

export function documentMedia(
  doc: Pick<ContentDocument, 'heroImageId' | 'featuredImageId' | 'seo'>
): { slot: DocumentMediaSlot; path: string; mediaId: string }[] {
  const out: { slot: DocumentMediaSlot; path: string; mediaId: string }[] = [];
  if (doc.heroImageId)
    out.push({ slot: 'doc:hero', path: 'heroImageId', mediaId: doc.heroImageId });
  if (doc.featuredImageId)
    out.push({ slot: 'doc:featured', path: 'featuredImageId', mediaId: doc.featuredImageId });
  if (doc.seo.imageId) out.push({ slot: 'doc:seo', path: 'seo.imageId', mediaId: doc.seo.imageId });
  return out;
}

/** One row of `content_block_refs`: `blockId` is null for a reference the document itself makes. */
export interface DocumentReference {
  blockId: string | null;
  type: ReferenceType;
  refId: string;
}

/**
 * An article's sections with another first one, or none in its place; the rest stay, in order.
 * For a front that offers one section: it writes the one it shows and leaves what it does not.
 */
export const withFirstSection = (ids: readonly string[], first: string | null): string[] => [
  ...(first ? [first] : []),
  ...ids.slice(1).filter((id) => id !== first),
];

/** An article's sections with `id` in front: added, or moved there from further on; none leaves. */
export const sectionInFront = (ids: readonly string[], id: string): string[] => [
  id,
  ...ids.filter((other) => other !== id),
];

/**
 * Every structured reference of a stored document (ADR 020 rule 7): the blocks' forms, items and
 * media, plus an article's authors, sections, podcast and episode file, and an event's form. The
 * repositories derive `content_block_refs` from this on every revision insert, and migration 0017's backfill is its SQL twin.
 */
export function documentReferences(doc: ContentDocument): DocumentReference[] {
  const refs: DocumentReference[] = blockReferenceRows(doc.blocks);
  for (const id of new Set(documentMedia(doc).map((m) => m.mediaId)))
    refs.push({ blockId: null, type: 'media', refId: id });
  if (doc.type === 'page' && doc.event?.registration?.kind === 'form')
    refs.push({ blockId: null, type: 'form', refId: doc.event.registration.formId });
  if (doc.type === 'article') {
    for (const id of doc.authorIds) refs.push({ blockId: null, type: 'author', refId: id });
    for (const id of doc.sectionIds) refs.push({ blockId: null, type: 'section', refId: id });
    if (doc.podcast) refs.push({ blockId: null, type: 'podcast', refId: doc.podcast.podcastId });
    if (doc.podcast?.kind === 'episode' && doc.podcast.audioId)
      refs.push({ blockId: null, type: 'episode_audio', refId: doc.podcast.audioId });
  }
  return refs;
}

/** Per item and locale (ADR 018 rule 9). The status is derived from the pointers, never stored apart. */
export const LocaleStatus = z.enum(['draft', 'scheduled', 'published', 'unpublished']);
export type LocaleStatus = z.infer<typeof LocaleStatus>;

const Timestamp = z.string().datetime({ offset: true });

export const LocalePublication = z.object({
  locale: Locale,
  status: LocaleStatus,
  publishedRevisionId: Uuid.nullable(),
  publishedAt: Timestamp.nullable(),
  firstPublishedAt: Timestamp.nullable(),
  scheduledRevisionId: Uuid.nullable(),
  scheduledFor: Timestamp.nullable(),
  scheduleId: Uuid.nullable(),
  /** Published, and the latest revision is not the published one (ADR 018 rule 3). */
  hasUnpublishedChanges: z.boolean(),
  /** Offered for publication: since when, with the writer's note; null when not offered. */
  review: z.object({ since: Timestamp, note: z.string().nullable() }).strict().nullable(),
});
export type LocalePublication = z.infer<typeof LocalePublication>;

export const ContentItem = z.object({
  id: Uuid,
  type: ContentType,
  /** A page's type profile (ADR 022 rule 3), fixed at creation; null on every other item. */
  profile: ContentProfile.nullable(),
  slug: Slug,
  title: localized(z.string()),
  defaultLocale: Locale,
  locales: z.array(Locale),
  latestRevisionId: Uuid,
  createdAt: Timestamp,
  updatedAt: Timestamp,
  publication: z.array(LocalePublication),
});
export type ContentItem = z.infer<typeof ContentItem>;

/** A bulk effect composes with an existing assist or merge origin, never replaces it. */
const BulkOrigin = z.object({ runId: Uuid, phase: z.enum(['apply', 'undo']) }).strict();

export const Revision = z.object({
  id: Uuid,
  itemId: Uuid,
  createdAt: Timestamp,
  actor: Actor,
  /**
   * Where a revision came from when that is more than its actor: an applied assist suggestion
   * (ADR 021), or a save on an older base merged with the newest revision (ADR 026), which names
   * both so the history says the merge happened, or an older revision put back as the draft
   * (`content.revision.restore`), which names that one.
   */
  provenance: z
    .union([
      z
        .object({
          bulk: BulkOrigin.optional(),
          suggestionId: Uuid,
          task: z.enum(['alt', 'translate', 'lead', 'headline', 'section', 'framing']),
          provider: z.string(),
          model: z.string(),
          edited: z.boolean(),
        })
        .strict(),
      z
        .object({
          bulk: BulkOrigin.optional(),
          merged: z.object({ baseRevisionId: Uuid, latestRevisionId: Uuid }).strict(),
        })
        .strict(),
      z.object({ restored: z.object({ revisionId: Uuid }).strict() }).strict(),
      z.object({ bulk: BulkOrigin }).strict(),
    ])
    .nullable()
    .optional(),
  document: ContentDocument,
});
export type Revision = z.infer<typeof Revision>;

export const RevisionSummary = Revision.omit({ document: true });
export type RevisionSummary = z.infer<typeof RevisionSummary>;

/**
 * Tenant entities next to content (ADR 012 rules 2 and 3). `email` is internal, never public.
 * `kind` is fixed when the entry is created (ADR 031, addendum 2026-11-16): an organisation is an
 * entry of the same register, never an author and never a profile page.
 */
export const PersonKind = z.enum(['person', 'organisation']);
export type PersonKind = z.infer<typeof PersonKind>;
export const PersonInput = z
  .object({
    kind: PersonKind.default('person'),
    name: z.string().min(1).max(200),
    bio: localized(z.string().min(1).max(5000)).optional(),
    role: localized(z.string().min(1).max(200)).optional(),
    organisation: z.string().min(1).max(200).optional(),
    publicEmail: z.string().email().max(320).optional(),
    phone: z.string().min(1).max(100).optional(),
    pagePolicy: z.enum(['auto', 'always', 'never']).default('auto'),
    imageId: Uuid.optional(),
    imagePlacement: ImagePlacement.optional(),
    links: z
      .array(
        z
          .object({
            label: z.string().min(1).max(100),
            url: CanonicalUrl,
            kind: z
              .enum([
                'website',
                'linkedin',
                'bluesky',
                'mastodon',
                'instagram',
                'x',
                'facebook',
                'tiktok',
                'youtube',
                'other',
              ])
              .default('other'),
          })
          .strict()
      )
      .max(10)
      .default([]),
    email: z.string().email().max(320).optional(),
  })
  .strict();
export const Person = PersonInput.extend({
  id: Uuid,
  slug: Slug,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Person = z.infer<typeof Person>;
/** Author is a role of a person; stored document references keep their historical name. */
export const Author = Person;
export type Author = Person;

export const SectionLinkKind = z.enum([
  'apple-podcasts',
  'spotify',
  'youtube',
  'pocket-casts',
  'overcast',
  'rss',
  'website',
  'other',
]);
export const MAX_SECTION_LINKS = 8;
export const SectionLinks = z
  .array(
    z
      .strictObject({
        kind: SectionLinkKind,
        url: CanonicalUrl,
        label: localized(z.string().trim().min(1).max(100)).optional(),
      })
      .refine(({ kind, label }) => kind !== 'other' || label !== undefined, {
        path: ['label'],
        message: 'content.section.link-label-required',
      })
  )
  .max(MAX_SECTION_LINKS);

export const SectionInput = z.strictObject({
  title: localized(z.string().min(1).max(200)),
  description: localized(z.string().min(1).max(2000)).optional(),
  order: z.number().int().min(0).max(10_000).default(0),
  imageId: Uuid.nullish(),
  imagePlacement: ImagePlacement.nullish(),
  links: SectionLinks.optional(),
});
export const Section = SectionInput.extend({
  id: Uuid,
  slug: Slug,
  createdAt: Timestamp,
  updatedAt: Timestamp,
  imageId: Uuid.optional(),
  imagePlacement: ImagePlacement.optional(),
  links: SectionLinks.default([]),
});
export type Section = z.infer<typeof Section>;

/** A stored block tree that seeds a new document (ADR 012 rule 8); applying it copies the blocks. */
export const PatternInput = z
  .object({
    name: localized(z.string().min(1).max(200)),
    description: localized(z.string().min(1).max(2000)).optional(),
    intendedType: ContentType,
    blocks: z
      .array(BlockInput)
      .max(1000)
      .superRefine((blocks, ctx) => {
        for (const issue of blockTreeIssues(blocks))
          ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
      }),
  })
  .strict();
export type PatternInput = z.infer<typeof PatternInput>;
export const Pattern = PatternInput.extend({
  id: Uuid,
  blocks: z.array(Block),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Pattern = z.infer<typeof Pattern>;

// The public projection of a page or article (brief #8c § 7): the one query every public
// representation derives from, the HTML of a site, the JSON read route (ADR 012 rule 7) and
// later Markdown and feeds (#9). It reads only an explicitly published revision and returns one
// published locale of it: the other translations in the same revision snapshot, published or
// not, never leave the core (ADR 018 rule 9, ADR 020 rule 8). A restricted item is served whole
// to a reader with access and as its teaser to everyone else (access/projection.ts): the body is
// cut from the document before anything below reads it, and `gate` says that it was. The reader
// also gets the item's restricted media with signed paths (`readerMedia`).
//
// The locale is chosen by the caller (the HTML route from its path, the read route from
// `?locale=`), never negotiated from Accept-Language, so a response depends on its URL only and
// a shared cache needs no `Vary`. Without one, the item's default locale if it is published,
// else the first published one; an asked locale that is not published is `not_found`.
//
// The projection itself is `projectDocument`, a pure function the admin preview (#11) shares, so
// a preview shows a draft exactly as this route would show it once published.
//
// Rejected: returning the whole revision and letting the front pick a locale (an unpublished
// English draft would be in the HTML's data and the MCP output), falling back to the latest
// revision when nothing is published (a frontend must never promote a draft on its own), and
// keeping `content.page.get` as an alias (two names for one contract drift apart).

import {
  activeArchivePage,
  itemArchiveSlugs,
  listSignupForm,
  publishedArchivePage,
} from '../mailing/archive.js';
import { siteUrl } from '../tenants/url.js';
import { ArticleView, articleView } from './header/article-profile.js';
import type { TransactionContext } from '../ports.js';
import { z } from 'zod';
import { ImagePlacement, placementFor } from '../media/placement.js';
import { notFound } from '../errors.js';
import { DOCUMENT_HEADERS } from './model.js';
import { Locale } from '../i18n/locale.js';
import { defineUseCase } from '../registry.js';
import { MediaView } from '../media/model.js';
import { AccessGate, accessProjection, readerMedia } from './access/projection.js';
import { Block, blockLocalized, projectBlock } from './blocks.js';
import { ContentType, Slug, type ContentDocument, type PageLayout, type Section } from './model.js';
import { PublishedVacancy, publishedVacancy } from './published/vacancy.js';
import { PublishedEvent, projectEvent } from './published/event.js';
import { PublishedRegistration, withRegistration } from './registration/registration.js';
import { wallClock } from '../util/time-zone.js';
import { PublishedDossier, dossierBoxes } from './published/dossier.js';
import { OverviewEntry } from './published/overview.js';
import { feedAudio } from './podcast/episodes.js';
import { playableEpisodeAudio } from './podcast/play.js';
import { PublishedPodcast, publishedPodcast } from './podcast/published.js';
import { readMore } from './published/read-more.js';
import { Episodes, episodeNeighbours } from './published/episodes.js';
import { PublishedWatchPage, watchPageOf } from './published/watch-page.js';
import { EffectiveView, effectiveOf } from './header/effective.js';
import { statusOf } from './lifecycle.js';
import { personPageEnabled } from './people/public.js';
import './ports.js';
import '../theme/ports.js';

export const PublishedItem = z.object({
  id: z.string().guid(),
  type: ContentType,
  slug: Slug,
  archiveSlugs: z.record(Locale, Slug).optional(),
  edition: z
    .object({
      date: z.string().datetime({ offset: true }),
      webUrl: z.string().url(),
      archive: Slug.nullable(),
      /** The block with this list's signup form, in the text or under it; null without one. */
      signup: z.string().nullable(),
      /**
       * What the newsletter promises, above a form that was put under the text: the lead of the
       * published archive page. Null when the form stands in the text, or nothing says it.
       */
      promise: z.string().nullable(),
      previous: z.object({ slug: Slug, title: z.string() }).nullable(),
      next: z.object({ slug: Slug, title: z.string() }).nullable(),
    })
    .optional(),
  archiveList: Slug.optional(),
  /** The podcast it is an episode of or news about, while that podcast is on. */
  podcast: PublishedPodcast.optional(),
  /**
   * An episode's own MP3, by its length, when this reader may play it on the article: its file is
   * ready and the episode is public, or open to them (ADR 046 rules 4 and 7, ADR 048 rule 12). The
   * file has no address here; the play action of the article grants one. It does not depend on the
   * podcast being on.
   */
  episodeAudio: z.object({ seconds: z.number().int().nonnegative() }).strict().optional(),
  /**
   * The audio the podcast's feed names for this episode now, the enclosure, by its size and
   * length; absent when the feed names none, so also for a restricted or unindexed episode. Its
   * address is the feed's, which the site owns.
   */
  feedAudio: z
    .object({ bytes: z.number().int().positive(), seconds: z.number().int().nonnegative() })
    .strict()
    .optional(),
  revisionId: z.string().guid(),
  /** The one locale this projection carries. */
  locale: Locale,
  /** Every locale of the item that is published, for language links. */
  locales: z.array(Locale),
  title: z.string(),
  blocks: z.array(Block),
  publishedAt: z.string().datetime({ offset: true }),
  /** When the published revision was saved; a later draft does not move it. */
  updatedAt: z.string().datetime({ offset: true }),
  /** The image on the item's own page; null without one. */
  heroImageId: z.string().guid().nullable(),
  heroPlacement: ImagePlacement.optional(),
  featuredPlacement: ImagePlacement.optional(),
  /** The hero's alt in this locale (#99); null: the hero is decorative. */
  heroAlt: z.string().nullable(),
  /** The item's own image, for cards that link to it; null without one. */
  featuredImageId: z.string().guid().nullable(),
  /**
   * Search and sharing in this locale: the explicit title and description (null: none set) and
   * the share image along the chain (`effective.images.share`).
   */
  seo: z.object({
    title: z.string().nullable(),
    description: z.string().nullable(),
    imageId: z.string().guid().nullable(),
    /** The alt of an own share image in this locale; null without one (or when it is inherited). */
    imageAlt: z.string().nullable(),
    /** The page is served but asks not to be indexed; lists and the sitemap leave it out. */
    noindex: z.boolean(),
    /** An explicit canonical URL; null: the item's own address in this locale. */
    canonical: z.string().url().nullable(),
  }),
  /** The access level of the served revision. */
  access: z.enum(['public', 'members', 'tier']),
  /**
   * Null: this is the whole item. Otherwise the body behind the teaser boundary, the corrections
   * and an event's details were left out for this caller, and `prompt` says what would open them.
   */
  gate: AccessGate.nullable(),
  /**
   * The restricted images and files of the item's blocks and hero, by id, with short-lived paths
   * signed for this tenant, item and locale (ADR 018 rule 7). Only for a reader with access, and
   * only when there are any; the answer that carries it is private.
   */
  readerMedia: z.record(z.string().guid(), MediaView).optional(),
  /** The introduction in this locale, on pages and articles. */
  lead: z.string().nullable(),
  /** Images and short texts after inheritance (#86), so no reader derives them on its own. */
  effective: EffectiveView,
  corrections: z.array(z.object({ date: z.string().date(), text: z.string() })).optional(),
  articleView: ArticleView.optional(),
  authors: z
    .array(
      z.object({
        id: z.string().guid(),
        slug: Slug,
        name: z.string(),
        pageEnabled: z.boolean(),
        imageId: z.string().guid().optional(),
        imagePlacement: ImagePlacement.optional(),
      })
    )
    .optional(),
  /** The first of `sections`, the one a card shows; null without any. */
  section: z.object({ slug: Slug, name: z.string() }).nullable().optional(),
  /** Every section of an article, in the editor's order (ADR 012 rule 1, amended 2026-12-28). */
  sections: z.array(z.object({ slug: Slug, name: z.string() })).optional(),
  /**
   * The chosen header (ADR 025 rule 3, amended 2026-11-23 for pages); a renderer without a hero
   * image shows `standard`. `action` is a split page header's button in this locale, its target as
   * stored: the renderer resolves an item to its path and drops one that is no longer published.
   * `layout` is there only on a page that chose the frame (`PAGE_LAYOUTS`).
   */
  presentation: z
    .object({
      header: z.enum(DOCUMENT_HEADERS),
      action: z
        .object({
          label: z.string(),
          target: z.discriminatedUnion('kind', [
            z.object({ kind: z.literal('item'), itemId: z.string().guid() }),
            z.object({ kind: z.literal('url'), url: z.string() }),
          ]),
        })
        .optional(),
      layout: z.literal('frame').optional(),
    })
    .optional(),
  /**
   * An event page's when and where in this locale; absent on every other item. Times are
   * the wall clock of `timeZone`, the site's zone, which a representation needs for an offset.
   */
  event: PublishedEvent.extend({ registration: PublishedRegistration.optional() }).optional(),
  vacancy: PublishedVacancy.optional(),
  /** `false` where the item hides the site's pre-footer zone; absent shows it. */
  prefooter: z.literal(false).optional(),
  /** `false` where the item keeps the site's announcement bar off (ADR 045 rule 7). */
  announcement: z.literal(false).optional(),
  /** `false` where an open article keeps the site's paywall message off (ADR 050 rule 4). */
  paywall: z.literal(false).optional(),
  /**
   * The dossier boxes under the item (MY-260), in the order of its document; absent when it
   * shows none. Only dossiers published in this locale, each with its public members.
   */
  dossiers: z.array(PublishedDossier).optional(),
  /**
   * "Read more" under an article (MY-304): up to three other articles as overview cards, its own
   * sections' newest first; absent on a page, on a site that switched it off and when there is
   * nothing to show. Never an article a dossier box above already lists.
   */
  readMore: z.array(OverviewEntry).optional(),
  /**
   * The previous and next episode of the same podcast under an episode (ADR 046 rule 5), on either
   * side of it by first publication in this locale, as cards; absent on every other item and while
   * the podcast is off. Either side is null where there is none; the renderer then still links the
   * podcast (`podcast`). "Read more" never repeats them.
   */
  episodes: Episodes.optional(),
  /**
   * Present only on the watch page of its recording in this locale (ADR 039 rule 6, MY-306 step
   * 3): the video's record selects this item here and the served revision is still public,
   * indexable and carries the video on top. The site then describes the video to search.
   */
  watchPage: PublishedWatchPage.optional(),
});
export type PublishedItem = z.infer<typeof PublishedItem>;
/** A split page header's button in one locale, its target as stored. */
export type HeaderAction = NonNullable<NonNullable<PublishedItem['presentation']>['action']>;

/** The slug of the page at the site's root. */
export const FRONT_PAGE = 'index';

/**
 * The site-root path of an item in a locale (brief #8c § 8): `/<slug>` for a page, `/` for the
 * page `index`, `/articles/<slug>` for an article, with `/<locale>` in front for every locale but
 * the site's default (ADR 007 rule 3). Absolute URLs are this path through `siteUrl`.
 */
export function contentPath(
  item: {
    type: ContentType;
    slug: string;
    archiveSlugs?: Record<string, string> | undefined;
    archive?: string | undefined;
  },
  locale: string,
  defaultLocale: string
): string {
  const prefix = locale === defaultLocale ? '' : `/${locale}`;
  const archive = item.archiveSlugs?.[locale] ?? item.archive;
  if (archive) return `${prefix}/${archive}${item.type === 'article' ? `/${item.slug}` : ''}`;
  if (item.type === 'page' && item.slug === FRONT_PAGE) return prefix || '/';
  return `${prefix}${item.type === 'article' ? '/articles' : ''}/${item.slug}`;
}

/**
 * Whether a page hides its title visually under a standard header (ADR 025, amended 2026-12-24):
 * the front page in the frame layout, where the logo above it says the same.
 */
export const hidesTitle = (layout: PageLayout | undefined, slug: string): boolean =>
  layout === 'frame' && slug === FRONT_PAGE;

/** The prefix of a block's element id on the public page; why a prefix: `apps/web` `anchor.ts`. */
export const BLOCK_ANCHOR_PREFIX = 'block-';

/**
 * The element id a top-level block carries on the public page, and the fragment a link to it
 * ends in (ADR 036 rule 3): a menu link with an anchor and the mail's link to a chart land on it.
 */
export const blockAnchor = (id: string): string => `${BLOCK_ANCHOR_PREFIX}${id}`;

/**
 * One locale of a document: its title and the blocks reduced to that locale's values. A block
 * that lacks a required value in the locale is left out: a published locale passed
 * `readinessIssues`, so that never happens there, and a preview of an unfinished translation
 * shows what exists instead of an empty block.
 */
export function projectDocument(
  doc: Pick<ContentDocument, 'title' | 'blocks'>,
  locale: string
): { title: string; blocks: Block[] } {
  return {
    title: doc.title[locale] ?? '',
    blocks: doc.blocks
      .filter((b) => blockLocalized(b).every((f) => !f.required || f.value[locale] !== undefined))
      .map((b) => projectBlock(b, locale)),
  };
}

export const getPublished = defineUseCase({
  name: 'content.published.get',
  kind: 'query',
  description:
    'Get the published version of a page or article in one published locale (the default when none is asked). A restricted item comes whole only to a signed-in reader with access; every other caller gets its title, lead and teaser, with `gate` naming the prompt.',
  requires: 'content:read',
  input: z.object({
    type: ContentType,
    slug: Slug,
    locale: Locale.optional(),
    archive: Slug.optional(),
  }),
  output: PublishedItem,
  resource: { uriTemplate: 'mycel://published/{type}/{slug}' },
  examples: [{ input: { type: 'page', slug: 'signup' } }],
  async handler(ctx, { type, slug, locale, archive }) {
    const missing = () => notFound(`published ${type}`, `slug "${slug}"`);
    let item = await ctx.content.findBySlug(type, slug);
    if (!item && type === 'page' && locale) {
      const address = await ctx.mailArchives.bySlug(slug);
      if (address?.locale === locale)
        item = await activeArchivePage(ctx, await ctx.mailArchives.forList(address.list), locale);
    }
    // A zone is shown inside other pages, never at an address of its own.
    if (!item || item.profile === 'zone') throw missing();
    const live = item.publication.filter((s) => statusOf(s) === 'published');
    const published = live.map((s) => s.locale);
    if (!published.length || (locale && !published.includes(locale))) throw missing();
    const chosen =
      locale ?? (published.includes(item.defaultLocale) ? item.defaultLocale : published[0]!);
    const state = live.find((s) => s.locale === chosen)!;
    const revision = await ctx.content.revision(item.id, state.publishedRevisionId!);
    if (!revision) throw missing();
    const source = revision.document;
    if (source.type === 'article' && source.profile === 'edition' && !source.delivery.web)
      throw missing();
    const addresses = await itemArchiveSlugs(ctx, item, source);
    if (archive && (type !== 'article' || addresses?.[chosen] !== archive)) throw missing();
    // The one access decision (ADR 016 rule 3): everything below reads `doc`, never the revision.
    const { document: doc, gate, until } = await accessProjection(ctx, revision.document);
    const signed = until
      ? await readerMedia(ctx, doc, { itemId: item.id, locale: chosen }, until)
      : {};
    const effective = effectiveOf(doc, chosen, (await ctx.siteSettings.images()).value);
    const dossiers = await dossierBoxes(ctx, doc, item.id, chosen);
    const episodes = await episodeNeighbours(ctx, doc, item.id, chosen, state.firstPublishedAt!);
    const shown = [episodes?.previous?.id, episodes?.next?.id].filter((id) => id !== undefined);
    const more =
      doc.type === 'article' && doc.profile === 'edition'
        ? []
        : await readMore(ctx, doc, item.id, chosen, dossiers, shown);
    const podcast = await publishedPodcast(ctx, doc, chosen);
    const episodeAudio = await playableEpisodeAudio(ctx, doc);
    const enclosure = await feedAudio(ctx, doc, chosen);
    const base = {
      id: item.id,
      ...(podcast ? { podcast } : {}),
      ...(episodeAudio ? { episodeAudio } : {}),
      ...(enclosure ? { feedAudio: enclosure } : {}),
      ...(addresses && Object.keys(addresses).length ? { archiveSlugs: addresses } : {}),
      type: item.type,
      slug: item.slug,
      revisionId: revision.id,
      locale: chosen,
      locales: published,
      ...projectDocument(doc, chosen),
      publishedAt: state.publishedAt!.toISOString(),
      updatedAt: revision.createdAt,
      heroImageId: doc.heroImageId ?? null,
      ...(placementFor(doc.heroPlacement, effective.images.hero.mediaId)
        ? { heroPlacement: doc.heroPlacement }
        : {}),
      ...(placementFor(doc.featuredPlacement, effective.images.featured.mediaId)
        ? { featuredPlacement: doc.featuredPlacement }
        : {}),
      heroAlt: doc.heroAlt?.[chosen] ?? null,
      featuredImageId: doc.featuredImageId ?? null,
      seo: {
        title: doc.seo.title?.[chosen] ?? null,
        description: doc.seo.description?.[chosen] ?? null,
        imageId: effective.images.share.mediaId,
        imageAlt: doc.seo.imageId ? (doc.seo.imageAlt?.[chosen] ?? null) : null,
        noindex: doc.seo.noindex,
        canonical: doc.seo.canonical ?? null,
      },
      access: doc.access.level,
      gate,
      ...(Object.keys(signed).length ? { readerMedia: signed } : {}),
      lead: doc.lead?.[chosen] ?? null,
      effective,
      ...(doc.prefooter === false ? { prefooter: false as const } : {}),
      ...(doc.announcement === false ? { announcement: false as const } : {}),
      ...(doc.type === 'article' && doc.paywall === false ? { paywall: false as const } : {}),
      ...(dossiers.length ? { dossiers } : {}),
      ...(more.length ? { readMore: more } : {}),
      ...(episodes ? { episodes } : {}),
    };
    if (doc.type !== 'article') {
      const { timeZone } = (await ctx.siteSettings.general()).value;
      const event = projectEvent(doc, chosen, timeZone);
      const { blocks, registration } = withRegistration(
        doc,
        base.blocks,
        chosen,
        wallClock(ctx.clock.now(), timeZone)
      );
      const vacancy = gate
        ? null
        : await publishedVacancy(ctx, doc, chosen, timeZone, state.firstPublishedAt!, item.id);
      if (vacancy?.closed) base.seo.noindex = true;
      const presentation = pagePresentation(doc, chosen);
      const archiveList =
        addresses?.[chosen] && (await ctx.mailArchives.bySlug(addresses[chosen]))?.list;
      return {
        ...base,
        ...(archiveList ? { archiveList } : {}),
        ...(vacancy ? { vacancy } : {}),
        ...(presentation ? { presentation } : {}),
        blocks,
        ...(event ? { event: { ...event, ...(registration ? { registration } : {}) } } : {}),
      };
    }

    // Authors and sections as the public sees them: name and slug, never an author's e-mail.
    // A reference that no longer resolves is left out rather than failing the page.
    const list =
      doc.profile === 'edition' && addresses?.[chosen]
        ? (await ctx.mailArchives.bySlug(addresses[chosen]))?.list
        : undefined;
    const edition =
      list && addresses?.[chosen]
        ? await editionNavigation(ctx, item, list, chosen, state.firstPublishedAt!, addresses)
        : undefined;
    // The signup uses the current form for this scope, just as a reader of the archive does.
    const signup = edition && list ? await listSignupForm(ctx, list) : null;
    if (edition && signup && !gate) {
      const placed = base.blocks.find(
        (block) =>
          (block.type === 'form' || block.type === 'signup-form') &&
          block.props.formId === signup.id
      );
      edition.signup = placed?.id ?? `edition-signup-${signup.id}`;
      if (placed) edition.promise = null;
      else
        base.blocks.push({
          id: edition.signup,
          type: 'signup-form',
          version: 1,
          props: { formId: signup.id },
        });
    }
    const view = articleView(doc, chosen);
    const authors = await publishedAuthors(ctx, doc.authorIds, !!view?.portraits);
    const sections = await publicSections(ctx, doc, chosen, item.defaultLocale);
    const watchPage = await watchPageOf(
      ctx,
      item.id,
      { ...doc, blocks: base.blocks },
      chosen,
      state.firstPublishedAt!
    );
    return {
      ...base,
      ...(watchPage ? { watchPage } : {}),
      ...(edition ? { edition } : {}),
      presentation: { header: view?.header ?? doc.presentation?.header ?? 'standard' },
      ...(view ? { articleView: view } : {}),
      corrections: doc.corrections.flatMap((c) => {
        const text = c.text[chosen];
        return text ? [{ date: c.date, text }] : [];
      }),
      authors,
      section: sections[0] ?? null,
      sections,
    };
  },
});

/** Previous and next by first publication, only web editions of the same list and locale. */
async function editionNavigation(
  ctx: TransactionContext,
  item: { id: string; slug: string; type: ContentType },
  list: string,
  locale: string,
  firstPublishedAt: Date,
  addresses: Record<string, string>
) {
  const side = async (side: 'older' | 'newer') => {
    const [row] = await ctx.content.publishedCards(
      {
        locale,
        type: 'article',
        profile: 'edition',
        listId: list,
        order: 'newest',
        beside: { firstPublishedAt, itemId: item.id, side },
      },
      0,
      1
    );
    return row ? { slug: row.slug, title: row.document.title[locale] ?? '' } : null;
  };
  const [previous, next, page, site, hostname] = await Promise.all([
    side('older'),
    side('newer'),
    ctx.mailArchives.forList(list).then((rows) => publishedArchivePage(ctx, rows, locale)),
    ctx.mailArchives.site(),
    ctx.hostnames.primary(),
  ]);
  const live = page?.publication.find((state) => state.locale === locale)?.publishedRevisionId;
  const archive = page && live ? await ctx.content.revision(page.id, live) : null;
  return {
    date: firstPublishedAt.toISOString(),
    previous,
    next,
    archive: page ? addresses[locale]! : null,
    signup: null as string | null,
    promise: archive?.document.lead?.[locale] ?? null,
    webUrl: siteUrl(
      { slug: site.slug, primaryHostname: hostname?.hostname ?? null },
      ctx.platform,
      contentPath({ ...item, archiveSlugs: addresses }, locale, site.defaultLocale)
    ),
  };
}

/**
 * A page's header in one locale: absent for the standard header, as on an older revision, so a
 * page without a choice projects as before. The button only beside `split` and with a label in
 * this locale; readiness requires one, so a missing label is a draft that never got here.
 */
/**
 * An article's sections as the public sees them, name and slug, in the editor's order; a section
 * that no longer resolves is left out.
 */
export async function publicSections(
  ctx: TransactionContext,
  doc: ContentDocument,
  locale: string,
  fallback: string = doc.defaultLocale
): Promise<{ slug: string; name: string }[]> {
  const sections = [];
  for (const id of doc.type === 'article' ? doc.sectionIds : []) {
    const section = await ctx.sections.get(id);
    if (section)
      sections.push({ slug: section.slug, name: sectionName(section, locale, fallback) });
  }
  return sections;
}

/**
 * The one section a card shows: the first. Shared with the search result's card
 * (`published/search.ts`).
 */
export const publicSection = async (...of: Parameters<typeof publicSections>) =>
  (await publicSections(...of))[0] ?? null;

/** `publicSection` for the cards of one list, which often share a section: each is read once. */
export function sectionReader(ctx: TransactionContext, locale: string) {
  const read = new Map<string, ReturnType<typeof publicSection>>();
  return (doc: ContentDocument): ReturnType<typeof publicSection> => {
    if (doc.type !== 'article' || !doc.sectionIds.length) return Promise.resolve(null);
    // Its name falls back to the item's default locale, so that is part of the key.
    const key = `${doc.sectionIds.join()}:${doc.defaultLocale}`;
    if (!read.has(key)) read.set(key, publicSection(ctx, doc, locale));
    return read.get(key)!;
  };
}

/**
 * A section's name in `locale`, else in `fallback`, else in any locale it has, else its slug: a
 * section's title is not part of an item's readiness, so it may lack this locale.
 */
export function sectionName(
  section: Pick<Section, 'slug' | 'title'>,
  locale: string,
  fallback?: string
): string {
  return (
    section.title[locale] ??
    (fallback ? section.title[fallback] : undefined) ??
    Object.values(section.title)[0] ??
    section.slug
  );
}

function pagePresentation(doc: Extract<ContentDocument, { type: 'page' }>, locale: string) {
  const header = doc.presentation?.header ?? 'standard';
  const frame = doc.presentation?.layout === 'frame';
  if (header === 'standard' && !frame) return null;
  const action = doc.presentation?.action;
  const label = action?.label[locale];
  return {
    header,
    ...(header === 'split' && action && label ? { action: { label, target: action.target } } : {}),
    ...(frame ? { layout: 'frame' as const } : {}),
  };
}

export async function publishedAuthors(
  ctx: TransactionContext,
  authorIds: readonly string[],
  portraits: boolean
) {
  const authors = [];
  for (const id of authorIds) {
    const author = await ctx.authors.get(id);
    if (!author) continue;
    const image = portraits && author.imageId ? await ctx.media.get(author.imageId) : null;
    const visible =
      image &&
      !image.deletedAt &&
      image.kind === 'image' &&
      image.state === 'ready' &&
      image.access === 'public';
    authors.push({
      id: author.id,
      slug: author.slug,
      name: author.name,
      ...(visible
        ? { imageId: image.id, imagePlacement: placementFor(author.imagePlacement, image.id) }
        : {}),
      pageEnabled: await personPageEnabled(ctx, author),
    });
  }
  return authors;
}

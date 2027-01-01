// What an overview block shows: the pins on top, then the newest or oldest published
// articles or pages that match the block's filter, as cards with the featured title, summary and
// image of each published revision in this locale. A restricted item is a card like any other,
// drawn from its teaser without blocks (`cardDocument`: title, explicit lead or card text, header
// image) and marked `restricted`, the same for every visitor and reader, so the host page stays
// one public cache entry (ADR 018 rules 7 and 8). The renderer shows an image only when the asset
// itself is public. An agenda leaves restricted events out: when and where is what a members'
// meeting keeps to its members (`teaserDocument`), and an agenda sorts by it. One query for the
// pins and one for the list, never one per card; a Video/audio article's card adds its recording
// (`recording.ts`), one video read per distinct recording on the page.
//
// Pages: page 1 shows the pins that are published here and fills up to the limit; page n > 1
// continues the same list where page n - 1 stopped, without pins, so an archive reads as one
// list. A pin that is not published in this locale drops out and the list fills its place.
//
// The date is the first publication in this locale, the moment a reader calls "new": a typo fixed
// and republished later does not move an old article to the top. Rejected: the latest
// publication (`content.published.list` orders by it for crawlers, which want the change) and a
// cursor (a page link is `?p=2`; an offset over a list that grows at the top shifts by the new
// articles, which is what an archive shows anyway).
//
// Events: an agenda lists pages with the `event` profile, upcoming or past on the site's
// wall clock at the moment the page is read, never stored, so an event moves to "past" when it
// ends without anyone saving anything. The card carries when and where; the host page's ETag
// hashes the render model, so the list it shows after the turn is a new tag, not a 304.
//
// Dossiers (MY-260): `dossierId` keeps the articles or pages whose published revision names that
// dossier, so a member taken out of it leaves the list when that change is published; the source
// `dossier` lists the dossier pages themselves, newest or oldest first like any page.
//
// A fixed selection (source `selection`, MY-289) is the pins and nothing else: every one that is
// published in this locale, in the editor's order, without `limit`, without a list query and
// without a page 2. A pin that is gone leaves no place to fill.
//
// A campaign index (source `campaign`, MY-292) lists the landing pages of the site's campaigns of
// one kind that are not archived, published and public in this locale, newest or oldest first
// like any page; each card carries where its campaign stands now (`campaignStandings`), so a
// closed petition stays findable with its result and a hidden counter stays hidden. A restricted
// landing page is left out, as its campaign card is (ADR 033 rule 5). Archived campaigns never
// show: archiving is how a site takes one out of its public history.
//
// Editions (ADR 042 rule 1): every list here leaves a newsletter edition out (`publishedCards`)
// unless it asks for the profile `edition`, which only the source `edition` does. A fixed
// selection shows the editions an editor chose by hand, because it names its items.
//
// An archive of editions can be searched (`question`): the same list, newest first, narrowed to
// the editions that carry every word. It asks the site search's index as a visitor, whoever
// reads, so the page stays one public cache entry and the text of a restricted edition finds
// nothing. Pins take their place in the order then. Rejected: the site search with a filter on
// the list (it orders by the latest publication, so a corrected edition would jump to the top).

import { z } from 'zod';
import { ImagePlacement, placementFor } from '../../media/placement.js';
import { Locale } from '../../i18n/locale.js';
import { defineUseCase } from '../../registry.js';
import type { TransactionContext } from '../../ports.js';
import { exampleId } from '../../util/ids.js';
import { ContentType, Slug, canonicalTag } from '../model.js';
import { PublishedEvent, projectEvent } from './event.js';
import { VacancyFilterSelection, resolveVacancyFilters } from '../vacancy/filters.js';
import { VacancyDetails, VacancyFacets } from '../vacancy/details.js';
import { localDate, wallClock } from '../../util/time-zone.js';
import { effectiveOf, type ChainSite } from '../header/effective.js';
import { cardDocument } from '../access/projection.js';
import { OPENING_ENTRIES, OverviewProps } from '../blocks/overview.js';
import { publicSection, sectionReader } from '../public.js';
import { queryTokens } from './search.js';
import { MAX_SEARCH_QUERY } from './search-facets.js';
import type { PublishedCardRow } from '../ports.js';
import { CampaignStanding, campaignStandings } from '../../campaigns/card.js';
import { CardRecording, NO_RECORDINGS, cardRecording, cardRecordings } from './recording.js';
import type { CardRecordings } from './recording.js';
import '../ports.js';
import '../../campaigns/ports.js';
import '../../theme/ports.js';

/** How far `?p=` goes: 100 pages of 24 is further back than anyone pages by hand. */
export const OVERVIEW_MAX_PAGE = 100;
/** Campaigns of one kind an index looks through; more than a site runs in its lifetime. */
const INDEX_MAX_CAMPAIGNS = 1000;

export const OverviewEntry = z.object({
  id: z.string().guid(),
  type: ContentType,
  slug: Slug,
  archiveSlugs: z.record(Locale, Slug).optional(),
  /** The published revision the card shows; part of the host page's ETag. */
  revisionId: z.string().guid(),
  /** First publication in this locale. */
  date: z.string().datetime({ offset: true }),
  /** Featured title, else title. */
  title: z.string(),
  /** Featured description, else lead, else first paragraph. */
  summary: z.string().nullable(),
  /** The featured image along the chain (own, hero, the site's default). */
  imageId: z.string().guid().nullable(),
  imagePlacement: ImagePlacement.optional(),
  /** When and where in this locale, for an event page; null for anything else. */
  event: PublishedEvent.nullable(),
  vacancy: VacancyDetails.pick({ hours: true, closesOn: true })
    .extend({
      employer: z.string().nullable(),
      location: z.string().nullable(),
    })
    .optional(),
  /** An article's first section by name, the small heading above a card's title; absent without one. */
  section: z.string().optional(),
  /** Only the first entry of the editorial opening uses the document header. */
  leadStory: z.object({ section: z.string().nullable(), alt: z.string().nullable() }).optional(),
  pinned: z.boolean(),
  /** For members or a tier (ADR 016): the card says so, and its address serves the teaser. */
  restricted: z.boolean(),
  /** In a campaign index, where the campaign of this landing page stands now; absent elsewhere. */
  campaign: CampaignStanding.nullable().optional(),
  /** A Video/audio article's recording: the card shows a play mark and its length (MY-304). */
  recording: CardRecording.optional(),
});
export type OverviewEntry = z.infer<typeof OverviewEntry>;

export const Overview = z.object({
  entries: z.array(OverviewEntry),
  /** Another page follows; the block links to it only with `archive` on. */
  older: z.boolean(),
  filters: z
    .object({
      facets: VacancyFacets,
      selection: VacancyFilterSelection,
      total: z.number().int().nonnegative(),
    })
    .optional(),
  /** An archive of editions, searched: the question and how many editions answer it. */
  search: z.object({ question: z.string(), total: z.number().int().nonnegative() }).optional(),
});
export type Overview = z.infer<typeof Overview>;

/**
 * One card of a published row in `locale`, as an overview shows it: drawn from the card
 * projection of the document (`cardDocument`), so a restricted item shows only its teaser fields.
 * Shared with the dossier box (`dossier.ts`), which lists members as the same cards.
 */
export function cardEntry(
  row: PublishedCardRow,
  pinned: boolean,
  locale: string,
  site: ChainSite,
  timeZone: string,
  recordings: CardRecordings = NO_RECORDINGS
): OverviewEntry {
  const doc = cardDocument(row.document);
  const effective = effectiveOf(doc, locale, site);
  const placement = placementFor(doc.featuredPlacement, effective.images.featured.mediaId);
  const recording = cardRecording(doc, recordings);
  return {
    ...(placement ? { imagePlacement: placement } : {}),
    ...(recording ? { recording } : {}),
    id: row.itemId,
    type: row.type,
    slug: row.slug,
    ...(row.archiveSlugs ? { archiveSlugs: row.archiveSlugs } : {}),
    revisionId: row.revisionId,
    date: row.firstPublishedAt.toISOString(),
    title: effective.title.text,
    summary: effective.summary.text,
    imageId: effective.images.featured.mediaId,
    event: projectEvent(doc, locale, timeZone),
    pinned,
    restricted: doc.access.level !== 'public',
  };
}

/**
 * The entries of `rows`, in that order, each with its article's first section. Apart from
 * `cardEntry`, because not every list names it: on a section's own page the page's title does.
 */
export async function withSections(
  ctx: TransactionContext,
  rows: readonly PublishedCardRow[],
  entries: readonly OverviewEntry[],
  locale: string
): Promise<OverviewEntry[]> {
  const sectionOf = sectionReader(ctx, locale);
  const named: OverviewEntry[] = [];
  for (const [i, entry] of entries.entries()) {
    const section = await sectionOf(rows[i]!.document);
    named.push(section ? { ...entry, section: section.name } : entry);
  }
  return named;
}

export async function overviewOf(
  ctx: TransactionContext,
  props: OverviewProps,
  locale: string,
  page: number,
  requested: VacancyFilterSelection = {},
  question?: string
): Promise<Overview> {
  if (question && props.source === 'edition' && props.archive && !props.resolved)
    return searchedEditions(ctx, props, locale, page, question);
  const opening = props.layout === 'opening';
  if (opening && page !== 1) return { entries: [], older: false };
  const limit = opening ? OPENING_ENTRIES : Number(props.limit);
  const fixed = props.source === 'selection' || !!props.resolved;
  const pinIds = props.resolved
    ? (props.resolved.items[locale] ?? [])
    : props.pinned.map((p) => p.itemId);
  const site = (await ctx.siteSettings.images()).value;
  const { timeZone, vacancyFacets } = (await ctx.siteSettings.general()).value;
  const entry = (row: PublishedCardRow, pinned: boolean, recordings?: CardRecordings) =>
    cardEntry(row, pinned, locale, site, timeZone, recordings);

  const facets =
    !fixed && props.source === 'vacancy' && props.filters
      ? (vacancyFacets ?? { sectors: [], regions: [] })
      : undefined;
  const selection = facets && resolveVacancyFilters(facets, requested);
  const vacancies =
    !fixed && props.source === 'vacancy'
      ? {
          profile: 'vacancy' as const,
          vacancies: {
            state: props.vacancyState,
            today: localDate(ctx.clock.now(), timeZone),
            ...(selection ? { selection } : {}),
          },
        }
      : undefined;
  // The pins as page 1 shows them, in the editor's order; their count decides where the list
  // starts on every page, so page 2 continues page 1 exactly.
  const pinRows = pinIds.length
    ? await ctx.content.publishedCards(
        {
          locale,
          ids: pinIds,
          ...(opening ? { type: 'article' as const } : {}),
          ...(props.source === 'edition'
            ? { profile: 'edition' as const, listId: props.listId }
            : {}),
          ...(props.source === 'selection' ? { editions: true } : {}),
          order: 'newest',
          restricted: !vacancies,
          ...vacancies,
        },
        0,
        pinIds.length
      )
    : [];
  const pins = pinIds.flatMap((id) => pinRows.filter((r) => r.itemId === id).slice(0, 1));
  if (fixed) {
    if (page !== 1) return { entries: [], older: false };
    const recordings = await cardRecordings(
      ctx,
      pins.map((r) => r.document)
    );
    const campaigns = (
      await Promise.all(
        pins.map((row) =>
          row.document.access.level === 'public' ? ctx.campaigns.byLandingItem(row.itemId) : null
        )
      )
    )
      .filter((c) => c !== null)
      .filter((c) => !c.archivedAt);
    const standings = await campaignStandings(ctx, campaigns);
    return {
      entries: await withSections(
        ctx,
        pins,
        pins.map((r) => ({
          ...entry(r, true, recordings),
          ...(standings.has(r.itemId) ? { campaign: standings.get(r.itemId)! } : {}),
        })),
        locale
      ),
      older: false,
    };
  }
  if (props.source === 'campaign') return campaignIndex(ctx, props, locale, page, pins, entry);
  const shownPins = Math.min(pins.length, limit);
  const first = limit - shownPins;
  const offset = page === 1 ? 0 : first + (page - 2) * limit;
  const take = page === 1 ? first : limit;
  const events =
    props.source === 'event'
      ? { when: props.when, now: wallClock(ctx.clock.now(), timeZone) }
      : undefined;
  const articles = props.source === 'article' || props.source === 'edition';
  const filter = {
    locale,
    type: articles ? ('article' as const) : ('page' as const),
    ...(events ? { events } : {}),
    ...(props.source === 'dossier' ? { profile: 'dossier' as const } : {}),
    ...(props.source === 'edition' ? { profile: 'edition' as const, listId: props.listId } : {}),
    ...(props.sectionId ? { sectionIds: [props.sectionId] } : {}),
    ...(props.dossierId ? { dossierId: props.dossierId } : {}),
    ...(props.tags.length ? { tags: props.tags.map((t) => canonicalTag(t.tag)) } : {}),
    exclude: pinIds,
    order: props.order,
    restricted: !events && !vacancies,
    ...vacancies,
    ...(facets ? { count: true } : {}),
  };
  const rows = await ctx.content.publishedCards(filter, offset, take + 1);
  const listed = [...(page === 1 ? pins.slice(0, shownPins) : []), ...rows.slice(0, take)];
  if (opening) {
    const [lead, ...recent] = listed;
    if (!lead) return { entries: [], older: false };
    const doc = cardDocument(lead.document);
    const [section, asset] = await Promise.all([
      publicSection(ctx, doc, locale),
      doc.heroImageId ? ctx.media.get(doc.heroImageId) : null,
    ]);
    const imageId =
      asset?.access === 'public' && asset.state === 'ready' && !asset.deletedAt ? asset.id : null;
    const placement = placementFor(doc.heroPlacement, imageId);
    return {
      entries: [
        {
          ...entry(lead, shownPins > 0),
          title: doc.title[locale] ?? '',
          summary: doc.lead?.[locale] ?? null,
          imageId,
          imagePlacement: placement,
          leadStory: {
            section: section?.name ?? null,
            alt: imageId ? (doc.heroAlt?.[locale] ?? null) : null,
          },
        },
        // A recent story is its image, title and date: no summary beside the lead's.
        ...recent.map((row) => ({ ...entry(row, false), summary: null })),
      ],
      older: false,
    };
  }
  const recordings = await cardRecordings(
    ctx,
    listed.map((r) => r.document)
  );
  const entries = listed.map((row, i) => entry(row, page === 1 && i < shownPins, recordings));
  if (vacancies) {
    const employers = new Map<string, string | null>();
    for (const [i, row] of listed.entries()) {
      if (row.document.type !== 'page') continue;
      const { hours, closesOn, location, organisationId } = row.document.vacancy ?? {};
      if (organisationId && !employers.has(organisationId)) {
        const org = await ctx.authors.get(organisationId);
        employers.set(organisationId, org?.kind === 'organisation' ? org.name : null);
      }
      entries[i]!.vacancy = {
        hours,
        closesOn,
        location: location?.[locale] ?? null,
        employer: employers.get(organisationId ?? '') ?? null,
      };
    }
  }
  const total =
    facets &&
    (rows[0]?.total ??
      (offset > 0 ? (await ctx.content.publishedCards(filter, 0, 1))[0]?.total : undefined) ??
      0);
  return {
    entries: await withSections(ctx, listed, entries, locale),
    older: rows.length > take,
    ...(facets && selection && total !== undefined
      ? { filters: { facets, selection, total: total + shownPins } }
      : {}),
  };
}

/** One page of the editions that carry every word of `question`, newest first. */
async function searchedEditions(
  ctx: TransactionContext,
  props: OverviewProps,
  locale: string,
  page: number,
  question: string
): Promise<Overview> {
  const words = queryTokens(question);
  if (!words.length) return { entries: [], older: false, search: { question, total: 0 } };
  const limit = Number(props.limit);
  const filter = {
    locale,
    type: 'article' as const,
    profile: 'edition' as const,
    listId: props.listId,
    words,
    order: props.order,
    restricted: true,
    count: true,
  };
  const rows = await ctx.content.publishedCards(filter, (page - 1) * limit, limit + 1);
  const site = (await ctx.siteSettings.images()).value;
  const { timeZone } = (await ctx.siteSettings.general()).value;
  const shown = rows.slice(0, limit);
  const recordings = await cardRecordings(
    ctx,
    shown.map((r) => r.document)
  );
  return {
    entries: await withSections(
      ctx,
      shown,
      shown.map((row) => cardEntry(row, false, locale, site, timeZone, recordings)),
      locale
    ),
    older: rows.length > limit,
    search: { question, total: rows[0]?.total ?? 0 },
  };
}

/** One page of a campaign index: the pins, then the landing pages of one kind (MY-292). */
async function campaignIndex(
  ctx: TransactionContext,
  props: OverviewProps,
  locale: string,
  page: number,
  pins: PublishedCardRow[],
  entry: (row: PublishedCardRow, pinned: boolean) => OverviewEntry
): Promise<Overview> {
  const limit = Number(props.limit);
  const campaigns = await ctx.campaigns.list(
    { kind: props.campaignKind, archived: false },
    0,
    INDEX_MAX_CAMPAIGNS
  );
  const standings = await campaignStandings(ctx, campaigns);
  const shownPins = Math.min(pins.length, limit);
  const first = limit - shownPins;
  const offset = page === 1 ? 0 : first + (page - 2) * limit;
  const take = page === 1 ? first : limit;
  const pinIds = pins.map((r) => r.itemId);
  const ids = [...standings.keys()].filter((id) => !pinIds.includes(id));
  // Without `restricted`: a landing page for members only shows no card (ADR 033 rule 5).
  const rows = await ctx.content.publishedCards(
    { locale, type: 'page', ids, order: props.order },
    offset,
    take + 1
  );
  const card = (row: PublishedCardRow, pinned: boolean): OverviewEntry => ({
    ...entry(row, pinned),
    campaign: standings.get(row.itemId) ?? null,
  });
  return {
    entries: [
      ...(page === 1 ? pins.slice(0, shownPins).map((r) => card(r, true)) : []),
      ...rows.slice(0, take).map((r) => card(r, false)),
    ],
    older: rows.length > take,
  };
}

export const getOverview = defineUseCase({
  name: 'content.overview.get',
  kind: 'query',
  requires: 'content:read',
  description:
    "Read what an overview block shows in one locale: an editorial opening shows its chosen article (or the newest available one) with the published header, followed by up to four recent articles; for a fixed selection only its chosen items that are published, in their order; otherwise its pinned items, then the published articles, pages, dossier pages or newsletter editions (which no other source lists) that match its filter (section, tags, dossier) (a restricted one as a teaser card marked `restricted`), or the public landing pages of one kind of campaign that is not archived, each with its phase and public count, newest or oldest first, or open vacancies in first-publication order or closed vacancies by latest closing date, or the upcoming (soonest first) or past (latest first) events on the site's clock now, as cards with featured title, summary, image and, for an event, when and where; page 2 and on continue the list without the pins. With `question`, an archive of newsletter editions (source `edition`, `archive` on) lists only the editions that carry every word, in the order of the list, with their number in `search`; a restricted edition is found by its teaser.",
  input: z
    .object({
      props: OverviewProps,
      locale: Locale,
      filters: VacancyFilterSelection.optional(),
      /** Words to find in an archive of editions; ignored for any other list. */
      question: z.string().max(MAX_SEARCH_QUERY).optional(),
      page: z.number().int().min(1).max(OVERVIEW_MAX_PAGE).default(1),
    })
    .strict(),
  output: Overview,
  examples: [
    {
      input: {
        props: { sectionId: exampleId(0x5ec1), limit: '6' },
        locale: 'nl',
      },
      note: 'The six newest articles of one section.',
    },
  ],
  async handler(ctx, { props, locale, page, filters, question }) {
    return overviewOf(ctx, props, locale, page, filters, question?.trim());
  },
});

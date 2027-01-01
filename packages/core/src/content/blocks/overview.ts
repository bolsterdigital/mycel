// An overview fills itself: the newest or oldest published articles or pages, filtered by
// section and tags, or the upcoming or past events (pages with the `event` profile), with
// up to six pinned items on top. The block stores a filter, never a copy
// of the list, so a new article appears without republishing the page that holds the block; the
// list is read when the page is (`content/published/overview.ts`). Section and tags exist on
// articles only, so a page source carries neither. In a file of its own because the registry
// file stands at its size ceiling. Rejected: a collection table with its own revisions and
// publication (kept for reusable selections) and a limit as a free number (the no-JS form
// has no number field; a choice of 1 to 24 is the same range). An agenda orders by the start, so
// `order` does not apply to it: upcoming runs soonest first, past most recent first, the order a
// visitor reads either in. Rejected: "upcoming" stored on the item (it changes without an edit).
// A dossier (MY-260) narrows articles or pages to its members (`dossierId`, both sources), and the
// source `dossier` lists the dossier pages themselves, for a page "All dossiers".
// The source `selection` (MY-289) is an editor's fixed choice: exactly the pinned items, articles
// and pages mixed, in the editor's order, up to 24, and nothing else. A pin that is not published
// leaves a gap that nothing fills, because "these three pieces" and "the newest three" are
// different instructions and a page that quietly swaps one for the other looks right and is
// wrong. Rejected: more pins on an automatic list (it would still fill a gap with whatever is
// newest) and a separate block (the same cards, layout and width; one block keeps one editor).
// The source `campaign` (MY-292) lists the landing pages of one kind of campaign (`campaignKind`),
// for a page "All petitions" that fills itself: archived campaigns never, closed ones with their
// result. Rejected: a campaign-card block per campaign (an editor adds one after every launch)
// and an archive route per kind (an address the site did not choose, outside its navigation).
// The source `edition` (ADR 042 rule 1) lists the site's newsletter editions, the articles that
// every other source leaves out, for an archive page of the newsletter.
import { Uuid } from '../../util/ids.js';
import type { Block } from '../blocks.js';
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { CampaignKind } from '../../campaigns/model.js';
import type { BlockDefinition, WIDTHS } from '../block-types.js';
import { EXAMPLE_IDS } from './example-ids.js';

export const OVERVIEW_SOURCES = [
  'article',
  'page',
  'event',
  'vacancy',
  'dossier',
  'selection',
  'campaign',
  'edition',
] as const;
/** Which campaigns the source `campaign` lists. */
export const OVERVIEW_CAMPAIGN_KINDS = CampaignKind.options;
/** Which events an agenda lists, decided when the page is read (`content/published/overview.ts`). */
export const OVERVIEW_WHEN = ['upcoming', 'past'] as const;
const VACANCY_STATES = ['open', 'closed'] as const;
export const OVERVIEW_LAYOUTS = ['cards', 'list', 'opening'] as const;
export const OVERVIEW_ORDERS = ['newest', 'oldest'] as const;
/** 1 to 24, as strings: a choice in the no-JS form. */
export const OVERVIEW_LIMITS = Array.from({ length: 24 }, (_, i) => String(i + 1)) as [
  string,
  ...string[],
];
/**
 * What an editorial opening shows: its lead and four recent articles, as many rows as stand
 * beside the lead without reaching past it. Its stored `limit` stays `'4'`, from when it showed
 * three titles, so no page has to be saved again; the read takes this number.
 * Rejected: a second allowed limit, which the editor would have to choose between.
 */
export const OPENING_ENTRIES = 5;
/** Pins on top of an automatic list. */
export const OVERVIEW_MAX_PINS = 6;
/** Items in a fixed selection (source `selection`), the longest list a page shows at once. */
export const OVERVIEW_MAX_SELECTION = 24;
export const OVERVIEW_MAX_TAGS = 5;
const OVERVIEW_WIDTHS: typeof WIDTHS = ['content', 'wide', 'full'];

export const OverviewProps = z
  .object({
    source: z.enum(OVERVIEW_SOURCES).default('article'),
    sectionId: Uuid.nullable().default(null),
    /** Members of this dossier page only; articles and pages. */
    dossierId: Uuid.nullable().default(null),
    /** Every tag must be on an article; compared in canonical form (`canonicalTag`). */
    tags: z
      .array(z.object({ tag: z.string().trim().min(1).max(50) }).strict())
      .max(OVERVIEW_MAX_TAGS)
      .default([]),
    filters: z.boolean().default(false),
    vacancyState: z.enum(VACANCY_STATES).default('open'),
    /** Events only; ignored for another source. */
    when: z.enum(OVERVIEW_WHEN).default('upcoming'),
    /** The source `campaign` only; ignored for another source. */
    campaignKind: CampaignKind.default('petition'),
    listId: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
      .optional(),
    order: z.enum(OVERVIEW_ORDERS).default('newest'),
    limit: z.enum(OVERVIEW_LIMITS).default('6'),
    pinned: z
      .array(z.object({ itemId: Uuid }).strict())
      .max(OVERVIEW_MAX_SELECTION)
      .default([]),
    /** Send-time selection, in order per locale. The automatic source survives for duplication. */
    resolved: z
      .object({
        at: z.string().datetime({ offset: true }),
        items: localized(
          z
            .array(Uuid)
            .max(OVERVIEW_MAX_SELECTION)
            .refine((ids) => new Set(ids).size === ids.length)
        ),
      })
      .strict()
      .optional(),
    layout: z.enum(OVERVIEW_LAYOUTS).default('cards'),
    /** A plain "older" link to `?p=2` on the same page, without JavaScript. */
    archive: z.boolean().default(false),
    width: z.enum(OVERVIEW_WIDTHS).default('wide'),
  })
  .strict()
  .refine(
    (p) => p.source === 'article' || (p.sectionId === null && p.tags.length === 0),
    'content.overview.filter-article-only'
  )
  .refine(
    (p) => p.dossierId === null || p.source === 'article' || p.source === 'page',
    'content.overview.dossier-filter-source'
  )
  .refine(
    (p) => new Set(p.pinned.map((v) => v.itemId)).size === p.pinned.length,
    'content.overview.pin-duplicate'
  )
  .refine(
    (p) => p.source === 'selection' || p.pinned.length <= OVERVIEW_MAX_PINS,
    'content.overview.pin-limit'
  )
  .refine((p) => p.layout !== 'opening' || p.pinned.length === 1, {
    message: 'content.overview.opening-pin',
    path: ['pinned'],
  })
  .refine(
    (p) =>
      p.layout !== 'opening' ||
      (p.source === 'article' &&
        p.order === 'newest' &&
        p.limit === '4' &&
        p.sectionId === null &&
        p.dossierId === null &&
        p.tags.length === 0 &&
        !p.filters &&
        !p.archive),
    { message: 'content.overview.opening-settings', path: ['layout'] }
  );
export type OverviewProps = z.infer<typeof OverviewProps>;

/** Send-time data belongs to a stored block, and never comes from an editorial save or a copy. */
export function carryOverviewResolutions(
  blocks: readonly Block[],
  previous: readonly Block[] = []
): Block[] {
  const resolutions = new Map(
    previous.flatMap((block) =>
      block.type === 'overview' && block.props.resolved
        ? [[block.id, block.props.resolved] as const]
        : []
    )
  );
  return blocks.map((block) => {
    if (block.type !== 'overview') return block;
    const { resolved: _resolved, ...props } = block.props;
    const resolved = resolutions.get(block.id);
    return { ...block, props: { ...props, ...(resolved ? { resolved } : {}) } };
  });
}

export const overviewDefinition: BlockDefinition<typeof OverviewProps, 1> = {
  version: 1,
  props: OverviewProps,
  fields: [
    { key: 'source', kind: 'choice', options: OVERVIEW_SOURCES },
    { key: 'sectionId', kind: 'reference', to: 'section', optional: 'null' },
    { key: 'dossierId', kind: 'reference', to: 'item', optional: 'null' },
    {
      key: 'tags',
      kind: 'list',
      min: 0,
      max: OVERVIEW_MAX_TAGS,
      fields: [{ key: 'tag', kind: 'text', localized: false }],
    },
    { key: 'filters', kind: 'boolean' },
    { key: 'vacancyState', kind: 'choice', options: VACANCY_STATES },
    { key: 'when', kind: 'choice', options: OVERVIEW_WHEN },
    { key: 'campaignKind', kind: 'choice', options: OVERVIEW_CAMPAIGN_KINDS },
    {
      key: 'listId',
      kind: 'text',
      localized: false,
      optional: 'omit',
      when: { key: 'source', is: ['edition'] },
    },
    { key: 'order', kind: 'choice', options: OVERVIEW_ORDERS },
    { key: 'limit', kind: 'choice', options: OVERVIEW_LIMITS, initial: '6' },
    {
      key: 'pinned',
      kind: 'list',
      min: 0,
      max: OVERVIEW_MAX_SELECTION,
      fields: [{ key: 'itemId', kind: 'reference', to: 'item' }],
    },
    { key: 'resolved', kind: 'computed' },
    { key: 'layout', kind: 'choice', options: OVERVIEW_LAYOUTS },
    { key: 'archive', kind: 'boolean' },
    { key: 'width', kind: 'choice', options: OVERVIEW_WIDTHS, initial: 'wide' },
  ],
  variants: {
    source: OVERVIEW_SOURCES,
    vacancyState: VACANCY_STATES,
    when: OVERVIEW_WHEN,
    campaignKind: OVERVIEW_CAMPAIGN_KINDS,
    order: OVERVIEW_ORDERS,
    layout: OVERVIEW_LAYOUTS,
    width: OVERVIEW_WIDTHS,
  },
  localized: () => [],
  references: (p) => [
    ...(p.sectionId ? [{ type: 'section' as const, refId: p.sectionId }] : []),
    ...(p.dossierId ? [{ type: 'item' as const, refId: p.dossierId }] : []),
    ...p.pinned.map(({ itemId }) => ({ type: 'item' as const, refId: itemId })),
  ],
  examples: [
    {
      name: 'overview-articles-cards',
      note: 'The newest articles of one section, one pinned on top, with an older link.',
      props: {
        sectionId: EXAMPLE_IDS.section,
        pinned: [{ itemId: EXAMPLE_IDS.item }],
        limit: '3',
        archive: true,
      },
    },
    {
      name: 'overview-articles-list',
      props: { order: 'oldest', layout: 'list', width: 'content' },
    },
    {
      name: 'overview-editorial-opening',
      note: 'One lead story and four recent articles.',
      props: { layout: 'opening', limit: '4', pinned: [{ itemId: EXAMPLE_IDS.item }] },
    },
    { name: 'overview-open-vacancies', props: { source: 'vacancy' } },
    {
      name: 'overview-closed-vacancies',
      props: { source: 'vacancy', vacancyState: 'closed', layout: 'list' },
    },
    { name: 'overview-pages-full', props: { source: 'page', limit: '4', width: 'full' } },
    {
      name: 'overview-events-upcoming',
      note: 'An agenda: the next events, soonest first, with when and where on each card.',
      props: { source: 'event', limit: '3' },
    },
    {
      name: 'overview-events-past-list',
      props: { source: 'event', when: 'past', layout: 'list', width: 'content' },
    },
    {
      name: 'overview-dossier-members',
      note: 'The articles of one dossier, on the dossier page itself.',
      props: { dossierId: EXAMPLE_IDS.dossier, limit: '6' },
    },
    { name: 'overview-dossiers', props: { source: 'dossier', layout: 'list' } },
    {
      name: 'overview-campaigns',
      note: 'Every published petition, newest first, each with where it stands and its count.',
      props: { source: 'campaign', campaignKind: 'petition', limit: '12' },
    },
    {
      name: 'overview-signups-list',
      note: 'Every signup campaign as a list under one pinned item: a title, and the phase when it is not open.',
      props: {
        source: 'campaign',
        campaignKind: 'signup',
        pinned: [{ itemId: EXAMPLE_IDS.item }],
        layout: 'list',
        width: 'content',
      },
    },
    {
      name: 'overview-fundraisers',
      note: 'Every fundraiser, oldest first, under one pinned item.',
      props: {
        source: 'campaign',
        campaignKind: 'fundraiser',
        pinned: [{ itemId: EXAMPLE_IDS.item }],
        order: 'oldest',
      },
    },
    {
      name: 'overview-editions',
      note: 'The newsletter archive: the editions sent, newest first, as a list.',
      props: { source: 'edition', layout: 'list', archive: true, limit: '12' },
    },
    {
      name: 'overview-selection',
      note: 'A fixed selection: these items in this order, never filled up.',
      props: { source: 'selection', pinned: [{ itemId: EXAMPLE_IDS.item }] },
    },
  ],
};

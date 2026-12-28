// The public campaign projection a card and a bound form render from (ADR 033 rules 4 and 6): the
// landing page's currently published revision in one locale, the participation phase at the
// moment of reading and the public counter. One function, so the public page, the preview and the
// editor's diagnosis cannot disagree about when a card shows. An unavailable campaign says why;
// the public renderer prints nothing for it, the editor and the authorised preview print the
// reason. Rejected: resolving a card in the renderer from `campaign.get` plus `content.item.get`
// (the publication and access rules would be repeated in a front) and a projection that follows
// the host page's pinned revision (a scheduled host would show a stale count, rule 4).

import { z } from 'zod';
import { Locale } from '../i18n/locale.js';
import { defineUseCase } from '../registry.js';
import type { TransactionContext } from '../ports.js';
import { exampleId } from '../util/ids.js';
import { Block } from '../content/blocks.js';
import { ContentType, Slug } from '../content/model.js';
import { statusOf } from '../content/lifecycle.js';
import { effectiveOf } from '../content/header/effective.js';
import {
  acceptsNow,
  CampaignKind,
  FORM_KIND_OF,
  Raised,
  visibleTarget,
  type Campaign,
  type Tally,
} from './model.js';
import { tallies, tallyOf } from './tally.js';
import './ports.js';
import '../content/ports.js';
import '../theme/ports.js';

/** Why a card renders nothing publicly; the editor and the preview name it. */
export const CampaignCardReason = z.enum([
  /** No such campaign on this site: never made, or another tenant's. */
  'unknown',
  'archived',
  /** The landing page is in the trash. */
  'landing-missing',
  /** The landing page is published in no locale. */
  'draft',
  /** The landing page is published, but not in this locale. */
  'locale-unpublished',
  /** The landing page's published revision is not public (ADR 033 rule 5 keeps this rare). */
  'restricted',
]);
export type CampaignCardReason = z.infer<typeof CampaignCardReason>;

/**
 * Where participation stands for a visitor now: `upcoming` (never opened, or before `opensAt`),
 * `open` (accepts, rule 2) or `closed` (closed, or past `closesAt`).
 */
export const CampaignPhase = z.enum(['upcoming', 'open', 'closed']);
export type CampaignPhase = z.infer<typeof CampaignPhase>;

/**
 * The blocks of a landing page a full card shows as the campaign's text (ADR 038 rule 4): text
 * and pictures, nothing that acts or lists. The campaign's own form is never one of them.
 */
export const CARD_BODY_TYPES = ['heading', 'rich-text', 'quote', 'callout', 'image'] as const;
const bodyType = new Set<string>(CARD_BODY_TYPES);

/** The public count and the goal shown now, the same on card, landing page and index (MY-288). */
export const CampaignCounter = z.object({
  participants: z.number().int().nonnegative(),
  raised: Raised.nullable(),
  target: z.number().int().positive().nullable(),
});
export type CampaignCounter = z.infer<typeof CampaignCounter>;

export const CampaignCard = z.discriminatedUnion('available', [
  z.object({
    available: z.literal(false),
    campaignId: z.string().guid(),
    reason: CampaignCardReason,
  }),
  z.object({
    available: z.literal(true),
    campaignId: z.string().guid(),
    kind: CampaignKind,
    locale: Locale,
    landing: z.object({
      id: z.string().guid(),
      type: ContentType,
      slug: Slug,
      /** The published revision the card shows; part of the host page's ETag (rule 6). */
      revisionId: z.string().guid(),
      /** Where the page is featured elsewhere: its featured title, else its title. */
      title: z.string(),
      /** Its featured description, else its lead, else its first paragraph. */
      summary: z.string().nullable(),
      /** The featured image along the chain (own, hero, the site's default). */
      imageId: z.string().guid().nullable(),
      /**
       * The text blocks of the same revision, in order (ADR 038 rule 4); `more` when other blocks
       * were left out, so the card points to the page for the rest. Null when there is no text.
       */
      body: z.object({ blocks: z.array(Block), more: z.boolean() }).nullable(),
    }),
    phase: CampaignPhase,
    opensAt: z.string().datetime({ offset: true }).nullable(),
    closesAt: z.string().datetime({ offset: true }).nullable(),
    /**
     * Null when the site hides the counter (rule 8): no number anywhere, not even in the ETag. A
     * fundraiser counts `raised` against a target in minor units; `participants` is its gifts.
     */
    counter: CampaignCounter.nullable(),
    /** The bound form, only while participation is open; a closed card never offers a submit. */
    formId: z.string().guid().nullable(),
  }),
]);
export type CampaignCard = z.infer<typeof CampaignCard>;

export function phaseOf(campaign: Campaign, now: Date): CampaignPhase {
  if (acceptsNow(campaign, now)) return 'open';
  const { state, opensAt, closesAt } = campaign.participation;
  if (state === 'closed' || campaign.archivedAt) return 'closed';
  if (state === 'open' && closesAt && now.getTime() >= Date.parse(closesAt)) return 'closed';
  return 'upcoming';
}

/**
 * The card of one campaign in one locale, evaluated now (ADR 019 rule 4). Reads only: no lock,
 * so a busy campaign does not slow every page that shows it; the submit path re-reads under its
 * own lock and decides (rule 3), which makes a stale card a display delay, never a right.
 */
export async function campaignCardOf(
  ctx: TransactionContext,
  campaign: Campaign | null,
  campaignId: string,
  locale: string
): Promise<CampaignCard> {
  const unavailable = (reason: CampaignCardReason): CampaignCard => ({
    available: false,
    campaignId,
    reason,
  });
  if (!campaign) return unavailable('unknown');
  if (campaign.archivedAt) return unavailable('archived');
  const item = await ctx.content.get(campaign.landingItemId);
  if (!item) return unavailable('landing-missing');
  const live = item.publication.filter((s) => statusOf(s) === 'published');
  const state = live.find((s) => s.locale === locale);
  if (!state?.publishedRevisionId) return unavailable(live.length ? 'locale-unpublished' : 'draft');
  const revision = await ctx.content.revision(item.id, state.publishedRevisionId);
  if (!revision) return unavailable('draft');
  const doc = revision.document;
  if (doc.access.level !== 'public') return unavailable('restricted');

  const now = ctx.clock.now();
  const phase = phaseOf(campaign, now);
  const effective = effectiveOf(doc, locale, (await ctx.siteSettings.images()).value);
  const text = doc.blocks.filter((b) => bodyType.has(b.type));
  // A block placing the campaign's own form renders nothing on the page either (rule 6).
  const more = doc.blocks.some(
    (b) =>
      !bodyType.has(b.type) &&
      !((b.type === 'form' || b.type === 'signup-form') && b.props.formId === campaign.formId)
  );
  let formId: string | null = null;
  if (phase === 'open' && campaign.formId) {
    const form = await ctx.forms.findById(campaign.formId);
    if (form && FORM_KIND_OF[campaign.kind] === form.kind) formId = form.id;
  }
  return {
    available: true,
    campaignId: campaign.id,
    kind: campaign.kind,
    locale,
    landing: {
      id: item.id,
      type: item.type,
      slug: item.slug,
      revisionId: revision.id,
      title: effective.title.text,
      summary: effective.summary.text,
      imageId: effective.images.featured.mediaId,
      body: text.length ? { blocks: text, more } : null,
    },
    phase,
    opensAt: campaign.participation.opensAt,
    closesAt: campaign.participation.closesAt,
    counter: campaign.counterVisible ? await counterOf(ctx, campaign) : null,
    formId,
  };
}

/**
 * The card of the campaign a form is bound to, or null when it is bound to none: what a `form`
 * block shows instead of its fields once participation is not open (rule 2: a closed campaign
 * shows its result and no active submit).
 */
export async function formCampaignCard(
  ctx: TransactionContext,
  formId: string,
  locale: string
): Promise<CampaignCard | null> {
  const campaign = await ctx.campaigns.byForm(formId);
  return campaign ? campaignCardOf(ctx, campaign, campaign.id, locale) : null;
}

/**
 * What one campaign counts now, as its card shows it, or null where the site hides the counter
 * (ADR 033 rule 8) or has no such campaign: the number in the announcement bar (ADR 045 rule 11).
 */
export async function publicTally(
  ctx: TransactionContext,
  campaignId: string
): Promise<Tally | null> {
  const campaign = await ctx.campaigns.get(campaignId);
  return campaign?.counterVisible ? tallyOf(ctx, campaign) : null;
}

/** The public count and the goal shown now, the same on the card and the landing page (MY-288). */
async function counterOf(ctx: TransactionContext, campaign: Campaign) {
  return withTarget(campaign, await tallyOf(ctx, campaign));
}

function withTarget(campaign: Campaign, tally: Tally): CampaignCounter {
  const count = tally.raised ? tally.raised.amount : tally.participants;
  return { ...tally, target: visibleTarget(campaign.goal, count) };
}

/**
 * Where a campaign in an index stands (MY-292): its kind, the phase now and the public count, as
 * its card would show them. The index reads the landing page itself, as any overview card does.
 */
export const CampaignStanding = z.object({
  campaignId: z.string().guid(),
  kind: CampaignKind,
  phase: CampaignPhase,
  counter: CampaignCounter.nullable(),
});
export type CampaignStanding = z.infer<typeof CampaignStanding>;

/**
 * The standing of several campaigns at once, by landing item id: one count query for all of them
 * (`tallies`), never one per card. Archived campaigns are the caller's to leave out.
 */
export async function campaignStandings(
  ctx: TransactionContext,
  campaigns: readonly Campaign[]
): Promise<Map<string, CampaignStanding>> {
  const counts = await tallies(ctx, campaigns);
  const now = ctx.clock.now();
  return new Map(
    campaigns.map((c): [string, CampaignStanding] => [
      c.landingItemId,
      {
        campaignId: c.id,
        kind: c.kind,
        phase: phaseOf(c, now),
        counter: c.counterVisible ? withTarget(c, counts.get(c.id)!) : null,
      },
    ])
  );
}

/**
 * The campaign a landing page is bound to, as its campaign layout shows it (ADR 038 rules 2, 5-7):
 * kind, phase now, window, the public count and the bound form of the matching kind. The page
 * itself supplies title, lead and header image, so this reads no revision: the caller already
 * has the one it renders (the published one publicly, any one in the preview). `formId` is given
 * whatever the phase; the renderer offers it only while open, and the preview keeps it with a
 * diagnosis, as a bound form block does. Null for a page that is no campaign's landing page, or
 * whose campaign is archived (it then renders as an ordinary page).
 */
export const LandingCampaign = z.object({
  campaignId: z.string().guid(),
  kind: CampaignKind,
  phase: CampaignPhase,
  opensAt: z.string().datetime({ offset: true }).nullable(),
  counter: CampaignCounter.nullable(),
  formId: z.string().guid().nullable(),
});
export type LandingCampaign = z.infer<typeof LandingCampaign>;

export async function landingCampaignOf(
  ctx: TransactionContext,
  itemId: string
): Promise<LandingCampaign | null> {
  const campaign = await ctx.campaigns.byLandingItem(itemId);
  if (!campaign || campaign.archivedAt) return null;
  let formId: string | null = null;
  if (campaign.formId) {
    const form = await ctx.forms.findById(campaign.formId);
    if (form && FORM_KIND_OF[campaign.kind] === form.kind) formId = form.id;
  }
  return {
    campaignId: campaign.id,
    kind: campaign.kind,
    phase: phaseOf(campaign, ctx.clock.now()),
    opensAt: campaign.participation.opensAt,
    counter: campaign.counterVisible ? await counterOf(ctx, campaign) : null,
    formId,
  };
}

export const getCampaignCard = defineUseCase({
  name: 'campaign.card.get',
  kind: 'query',
  requires: 'content:read',
  description:
    "Read a campaign as a card shows it in one locale: its landing page's published title, summary and image, whether participation is open now, and the public count; or why it shows nothing.",
  input: z.object({ campaignId: z.string().guid(), locale: Locale }).strict(),
  output: CampaignCard,
  examples: [{ input: { campaignId: exampleId(0xc1), locale: 'nl' } }],
  async handler(ctx, { campaignId, locale }) {
    return campaignCardOf(ctx, await ctx.campaigns.get(campaignId), campaignId, locale);
  },
});

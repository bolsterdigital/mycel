// What moves on a campaign while someone looks (ADR 045 rule 13): the public count of ADR 033 rule 8
// with the latest acts in it, each as how long ago it was and, for a gift, its amount. The
// announcement bar reads it, for the rounded count in the page and for its live tally.
//
// It answers only for a campaign a visitor could take part in now and whose count the site shows.
// An act names nobody and has no id: a supporter cannot be found or followed through it.
// Rejected: the acts as moments (a visitor's clock can be minutes off, an age cannot), and the
// participations themselves, which name supporters.
import { z } from 'zod';
import { statusOf } from '../content/lifecycle.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { exampleId } from '../util/ids.js';
import { CampaignCounter, counterOf, phaseOf } from './card.js';
import { recentActs } from './tally.js';
import './ports.js';
import '../content/ports.js';

/** An act is recent for a quarter of an hour: what the bar calls "just now". */
export const RECENT_SECONDS = 900;
/** More acts than this in one answer are in its count only. */
const MAX_RECENT = 20;

export const LiveCampaign = CampaignCounter.extend({
  recent: z.array(
    z.object({
      /** Whole seconds between the act and this answer. */
      age: z.number().int().nonnegative(),
      /** A gift's amount, in the minor units of `raised`; null for a signature or a sign-up. */
      amount: z.number().int().positive().nullable(),
    })
  ),
});
export type LiveCampaign = z.infer<typeof LiveCampaign>;

/** Apart from its use case, so the web front can keep the answer for a moment. */
export async function liveCampaign(
  ctx: TransactionContext,
  campaignId: string
): Promise<LiveCampaign | null> {
  const campaign = await ctx.campaigns.get(campaignId);
  const now = ctx.clock.now();
  if (!campaign?.counterVisible || phaseOf(campaign, now) !== 'open') return null;
  const landing = await ctx.content.get(campaign.landingItemId);
  if (!landing?.publication.some((state) => statusOf(state) === 'published')) return null;
  // The count first: an act between the two reads is then in the list and not yet in the count,
  // so what a bar works out from both can be one behind and never one ahead.
  const counter = await counterOf(ctx, campaign);
  const from = new Date(now.getTime() - RECENT_SECONDS * 1000);
  const acts = await recentActs(ctx, campaign, from, MAX_RECENT);
  return {
    ...counter,
    recent: acts.map(({ at, amount }) => ({
      age: Math.max(0, Math.floor((now.getTime() - at.getTime()) / 1000)),
      amount,
    })),
  };
}

export const getLiveCampaign = defineUseCase({
  name: 'campaign.live.get',
  kind: 'query',
  requires: 'content:read',
  description:
    'The public count of an open campaign now, its goal, and the latest signatures, sign-ups or gifts of the past fifteen minutes: how many seconds ago each was and what a gift was worth, never who. Null when the campaign is not open, its page is not published or the site hides the count.',
  input: z.object({ campaignId: z.string().guid() }).strict(),
  output: z.object({ live: LiveCampaign.nullable() }),
  examples: [{ input: { campaignId: exampleId(0xc1) } }],
  handler: async (ctx, { campaignId }) => ({ live: await liveCampaign(ctx, campaignId) }),
});

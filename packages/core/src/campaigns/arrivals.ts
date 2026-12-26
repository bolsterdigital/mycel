// How the people in a campaign's count reached the page they signed or gave on
// (`campaign.arrival.get`, ADR 044 rules 1, 2 and 6): numbers per class that add up to the public
// count. What has no arrival is `unknown`: acts from before the site recorded them, a starting
// count, erased people, imports, a page reached from another page of the site, and later charges
// of a recurring gift.
//
// The numbers are of the whole campaign, never of a day or a period, and only once `MINIMUM`
// acts have an arrival. Someone who may also read the participants with their moment of signing
// could otherwise read off how one of them arrived, and the class is stored for numbers only.
//
// A use case of its own. Rejected: a field on `campaign.result.get` (that answer is mailed, and
// its figures travel in the outbox, where an automation or a connector could read them), and a
// refusal without the right to the source (the total is readable with `content:read` everywhere,
// so `parts` stays away as `course` does).

import { z } from 'zod';
import { ArrivalClass } from '../analytics/arrival.js';
import '../analytics/ports.js';
import { notFound } from '../errors.js';
import { can } from '../principal.js';
import { defineUseCase } from '../registry.js';
import { exampleId } from '../util/ids.js';
import { arrivalCountsOf, tallyOf } from './tally.js';
import './ports.js';

/** So many acts must have an arrival before their classes are shown. */
export const ARRIVALS_MINIMUM = 10;

const Count = z.number().int().nonnegative();

export const CampaignArrivals = z.object({
  campaignId: z.string().guid(),
  /** The total now, as the public count: people, or a fundraiser's paid gifts. */
  participants: Count,
  /** Whether the site records arrivals now; what was stored before counts either way. */
  recording: z.boolean(),
  /**
   * `shown`: `parts` adds up to `participants`. `few`: fewer than `minimum` acts have an arrival.
   * `not-allowed`: the caller may not read the source, `supporters:read`, or `donations:read` for
   * a fundraiser.
   */
  status: z.enum(['shown', 'few', 'not-allowed']),
  minimum: Count,
  /** Every class in a fixed order, also those without anyone, then `unknown`; empty unless shown. */
  parts: z.array(z.object({ class: z.enum([...ArrivalClass.options, 'unknown']), count: Count })),
});
export type CampaignArrivals = z.infer<typeof CampaignArrivals>;

export const getCampaignArrivals = defineUseCase({
  name: 'campaign.arrival.get',
  kind: 'query',
  requires: 'content:read',
  description:
    "Read how the people in a campaign's count reached the page they signed on, or a fundraiser's givers the page they gave on: a number per class (`edition` of the site's own newsletter, `search`, `social`, `website`, `tagged` campaign link, `direct` or not given, `unknown`), adding up to the public count. Of the whole campaign only, and only once `minimum` acts have an arrival (`status` is `few` before that). `not-allowed` without `supporters:read` (a fundraiser: `donations:read`). Numbers only.",
  input: z.object({ campaignId: z.string().guid() }).strict(),
  output: CampaignArrivals,
  examples: [{ input: { campaignId: exampleId(0xc1) } }],
  async handler(ctx, { campaignId }): Promise<CampaignArrivals> {
    const campaign = await ctx.campaigns.get(campaignId);
    if (!campaign) throw notFound('campaign');
    const { participants } = await tallyOf(ctx, campaign);
    const recording = (await ctx.analyticsSettings.get()).value.arrivals;
    const answer = { campaignId, participants, recording, minimum: ARRIVALS_MINIMUM };
    const source = campaign.kind === 'fundraiser' ? 'donations:read' : 'supporters:read';
    if (!can(ctx.principal, source)) return { ...answer, status: 'not-allowed', parts: [] };
    const counts = await arrivalCountsOf(ctx, campaign);
    const known = [...counts.values()].reduce((sum, n) => sum + n, 0);
    if (known < ARRIVALS_MINIMUM) return { ...answer, status: 'few', parts: [] };
    return {
      ...answer,
      status: 'shown',
      parts: [
        ...ArrivalClass.options.map((c) => ({ class: c, count: counts.get(c) ?? 0 })),
        // Never negative: a signature between the two reads would otherwise show as minus one.
        { class: 'unknown' as const, count: Math.max(0, participants - known) },
      ],
    };
  },
});

// A campaign (ADR 033) is a participation entity beside one landing page: it holds what the page
// cannot (kind, form, participation state and window, goal, archive) and none of the copy, which
// the page owns. Rejected: a third stored content type with its own revisions and read route
// (ADR 033, rejected alternatives), and copy on this row next to the page (two sources drift).
import { z } from 'zod';

export const CampaignKind = z.enum(['petition', 'signup', 'fundraiser']);
export type CampaignKind = z.infer<typeof CampaignKind>;

/**
 * The form kind each campaign kind binds (ADR 033 rule 3): a fundraiser binds a donation form,
 * whose accepted submission opens a payment for the campaign (amendment 2026-11-17).
 */
export const FORM_KIND_OF: Record<CampaignKind, 'petition' | 'signup' | 'donation'> = {
  petition: 'petition',
  signup: 'signup',
  fundraiser: 'donation',
};

const At = z.string().datetime({ offset: true });

/** When participation may start and end; both optional, and an end is after its start. */
export const ParticipationWindow = z
  .object({ opensAt: At.nullable().default(null), closesAt: At.nullable().default(null) })
  .strict()
  .refine((w) => !w.opensAt || !w.closesAt || Date.parse(w.opensAt) < Date.parse(w.closesAt), {
    message: 'campaign.window.closes-before-opens',
    path: ['closesAt'],
  });
export type ParticipationWindow = z.infer<typeof ParticipationWindow>;

/**
 * Participation is separate from publication (ADR 033 rule 2): `draft` has never been opened,
 * `open` accepts when the window and the landing page allow, `closed` accepts nothing.
 */
export const ParticipationState = z.enum(['draft', 'open', 'closed']);
export type ParticipationState = z.infer<typeof ParticipationState>;

export const Participation = z
  .object({ state: ParticipationState, opensAt: At.nullable(), closesAt: At.nullable() })
  .strict();
export type Participation = z.infer<typeof Participation>;

/**
 * A target and milestones in the unit of the kind (ADR 033 rule 8): people for a petition or a
 * signup, minor units of the tenant currency for a fundraiser.
 */
export const CampaignGoal = z
  .object({
    target: z.number().int().positive().max(1_000_000_000_000),
    milestones: z
      .array(z.number().int().positive())
      .max(20)
      .refine((m) => m.every((v, i) => i === 0 || v > m[i - 1]!), 'campaign.goal.milestones-order')
      .default([]),
  })
  .strict()
  .refine((g) => g.milestones.every((m) => m < g.target), {
    message: 'campaign.goal.milestone-above-target',
    path: ['milestones'],
  });
export type CampaignGoal = z.infer<typeof CampaignGoal>;

/**
 * The goal a visitor sees now (MY-288, after Dreamkit's milestone manager): with milestones the
 * goal grows with the count, each step shown until the count reaches 95 % of it, then the next;
 * one jump can pass several steps, and past the last milestone the target stays. Without
 * milestones the target is the goal throughout. `count` is in the unit of the kind: people, or a
 * fundraiser's raised minor units. Integer arithmetic, so 95 of 100 advances exactly.
 * Rejected: a threshold per campaign (Dreamkit's editors never changed the default; a field
 * nobody uses is a question in every panel) and advancing only on reaching a step (the bar then
 * sits full for days before the next goal shows).
 */
export const GOAL_ADVANCE_PERCENT = 95;
export function visibleTarget(goal: CampaignGoal | null, count: number): number | null {
  if (!goal) return null;
  for (const step of goal.milestones) if (count * 100 < step * GOAL_ADVANCE_PERCENT) return step;
  return goal.target;
}

/**
 * How much of a goal is reached, in whole percents, the one place that says so (MY-391): the
 * result in the admin, its use case and the mails about it. Rounded down, so nothing reads as
 * reached before it is, and multiplied before it is divided: `29 / 100 * 100` is just under 29 in
 * floating point and would read as 28. Exact for every goal the schema allows.
 */
export const percentOf = (count: number, target: number): number =>
  Math.floor((count * 100) / target);

/** An earlier count in people, set as a whole number, never incremented (MY-288). */
export const StartingCount = z.number().int().nonnegative().max(100_000_000);

export const Campaign = z.object({
  id: z.string().guid(),
  kind: CampaignKind,
  landingItemId: z.string().guid(),
  /** Null until a form is bound; a petition or signup cannot open without one. */
  formId: z.string().guid().nullable(),
  participation: Participation,
  goal: CampaignGoal.nullable(),
  /** A tenant may hide the counter (ADR 033 rule 8); the projection then shows no number. */
  counterVisible: z.boolean(),
  /** Confirmed participations of erased supporters, without any identifier (ADR 033 rule 8). */
  erasedCount: z.number().int().nonnegative(),
  /**
   * An earlier count a petition or signup starts from (MY-288, ADR 033 rule 8 amendment
   * 2026-11-22): a fixed number added to the public count, apart from participations. Always 0
   * for a fundraiser, whose count is money from the ledger.
   */
  startingCount: StartingCount,
  archivedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Campaign = z.infer<typeof Campaign>;

/** Money a fundraiser raised: paid amounts in minor units of the tenant currency (rule 8). */
export const Raised = z.object({
  amount: z.number().int().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export type Raised = z.infer<typeof Raised>;

/**
 * What a campaign counts now (ADR 033 rule 8). A petition or signup counts people: active
 * participations plus the anonymous erased ones plus its starting count. A fundraiser counts money in `raised`, and
 * `participants` is then the number of paid gifts; its goal is in minor units, like `raised`.
 */
export interface Tally {
  participants: number;
  raised: Raised | null;
}

/**
 * What a reader of a campaign sees (ADR 033 rule 8): the public total, active participations plus
 * the anonymous erased ones, never `erasedCount` on its own. Review point 3 of PR #400: the split
 * says how many people were erased from this campaign, which no `content:read` needs to know.
 */
export const CampaignView = Campaign.omit({ erasedCount: true }).extend({
  participants: z.number().int().nonnegative(),
  /** Set for a fundraiser only: what its paid gifts add up to. */
  raised: Raised.nullable(),
});
export type CampaignView = z.infer<typeof CampaignView>;

export const toView = (campaign: Campaign, tally: Tally): CampaignView => {
  const { erasedCount: _erased, ...rest } = campaign;
  return { ...rest, participants: tally.participants, raised: tally.raised };
};

/**
 * One confirmed participation per campaign and supporter (ADR 033 rule 7). `withdrawnAt` set means
 * it no longer counts; signing again clears it.
 */
export interface CampaignParticipation {
  campaignId: string;
  supporterId: string;
  submissionId: string;
  confirmedAt: string;
  withdrawnAt: string | null;
}

/**
 * Whether a campaign accepts participation now (ADR 033 rule 2), apart from its landing page, which
 * the caller checks: open, not archived and inside its window, evaluated at the moment of use.
 */
export function acceptsNow(campaign: Campaign, now: Date): boolean {
  const { state, opensAt, closesAt } = campaign.participation;
  if (state !== 'open' || campaign.archivedAt) return false;
  if (opensAt && now.getTime() < Date.parse(opensAt)) return false;
  return !(closesAt && now.getTime() >= Date.parse(closesAt));
}

/** What a write may change; kind and landing page are fixed at creation. */
export const CampaignFields = z
  .object({
    formId: z.string().guid().nullable().optional(),
    goal: CampaignGoal.nullable().optional(),
    counterVisible: z.boolean().optional(),
    startingCount: StartingCount.optional(),
    window: ParticipationWindow.optional(),
  })
  .strict();

/** Whether two windows differ; a changed window changes the public effect (ADR 033 rule 10). */
export const windowChanged = (
  stored: Pick<Participation, 'opensAt' | 'closesAt'>,
  next: ParticipationWindow
): boolean =>
  !sameInstant(stored.opensAt, next.opensAt) || !sameInstant(stored.closesAt, next.closesAt);

const sameInstant = (a: string | null, b: string | null) =>
  a === b || (a !== null && b !== null && Date.parse(a) === Date.parse(b));

// Storage of campaigns (ADR 033). Binding takes the lock of the landing item and of the form
// first, so two requests binding one page or one form run one after the other and the second
// sees the first; the unique keys stay as the store's backstop. Rejected: uniqueness only in the
// use case (a race passes it twice) and only in the store (an unlocked race aborts the
// transaction with a constraint error instead of a typed refusal).
import type { Campaign, CampaignKind, CampaignParticipation } from './model.js';
import type { ParticipationChange } from '../supporters/activity.js';
import type { ParticipantPage, ParticipantPosition } from './participants.js';

export interface CampaignFilter {
  kind?: CampaignKind | undefined;
  /** The archived campaigns, or the others; never both. */
  archived: boolean;
}

/** The first and last moment something was counted. */
export interface CourseSpan {
  first: Date;
  last: Date;
}

export interface CampaignRepository {
  get(id: string): Promise<Campaign | null>;
  /** The campaign, locked for the rest of the transaction. */
  lock(id: string): Promise<Campaign | null>;
  /** The campaign whose landing page this item is, archived or not. */
  byLandingItem(itemId: string): Promise<Campaign | null>;
  /** The same for several pages in one read, by landing item id; a page without one is absent. */
  byLandingItems(itemIds: readonly string[]): Promise<Map<string, Campaign>>;
  /** The campaign this form is bound to, archived or not. */
  byForm(formId: string): Promise<Campaign | null>;
  /**
   * The same, with a share lock for the rest of the transaction: a submission holds it while it
   * decides, so `campaign.close` (which locks for update) waits for it or it sees the close. Shared,
   * so submissions do not queue behind each other, and taken after the supporter and admission
   * locks, the order the erasure and the ingest also take them in.
   */
  shareByForm(formId: string): Promise<Campaign | null>;
  /** Newest first. */
  list(filter: CampaignFilter, offset: number, limit: number): Promise<Campaign[]>;
  /** False: the landing page or the form is already bound; the caller refuses, it does not go on. */
  insert(campaign: Campaign): Promise<boolean>;
  /**
   * Writes `campaign` only while the stored row still has `baseUpdatedAt` (ADR 027); false when
   * it changed in between or is gone.
   */
  update(campaign: Campaign, baseUpdatedAt: string): Promise<boolean>;
  /**
   * Record a confirmed participation once per supporter (ADR 033 rule 7): `inserted` for the first,
   * `renewed` when a withdrawn one is signed again (the new submission and time replace the old),
   * `unchanged` for a repost or a second confirmation.
   */
  recordParticipation(
    p: Omit<CampaignParticipation, 'withdrawnAt'>
  ): Promise<'inserted' | 'renewed' | 'unchanged'>;
  /** Set the withdrawal time of an active participation; false when none is active. */
  withdrawParticipation(campaignId: string, supporterId: string, at: string): Promise<boolean>;
  participation(campaignId: string, supporterId: string): Promise<CampaignParticipation | null>;
  /** Active (confirmed, not withdrawn) participations per campaign; absent ids count 0. */
  activeCounts(campaignIds: readonly string[]): Promise<Map<string, number>>;
  /**
   * Active participations confirmed from `from` up to and including `until`, oldest first
   * (`supporters/activity.ts`).
   */
  participationsSince(from: Date, until: Date): Promise<ParticipationChange[]>;
  /** The first and last confirmation among the active participations of a campaign, or null. */
  participationSpan(campaignId: string): Promise<CourseSpan | null>;
  /**
   * Active participations of a campaign per step: step `i` runs from `bounds[i]` up to, not
   * including, `bounds[i + 1]`; one number per step. The caller sets the bounds, so what a day is
   * in a time zone is decided in core and not a second time by the database.
   */
  participationSteps(campaignId: string, bounds: readonly Date[]): Promise<number[]>;
  /** When the latest active participations from `from` on were confirmed, newest first. */
  recentParticipations(campaignId: string, from: Date, limit: number): Promise<Date[]>;
  /**
   * The participations of one campaign with each supporter's address, withdrawn ones included,
   * newest confirmation first and the higher supporter id first within one moment
   * (`participants.ts`); `total` and `active` count the whole campaign, whatever the page.
   */
  participants(
    campaignId: string,
    page: { after: ParticipantPosition | null; limit: number }
  ): Promise<ParticipantPage>;
}

declare module '../ports.js' {
  interface TransactionContext {
    campaigns: CampaignRepository;
  }
}

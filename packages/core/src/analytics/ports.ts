// The analytics module's port (docs/reference/analytics.md): the tenant's setting, a versioned
// value under the same RLS boundary as the other site settings. There is no transport: the
// visitor's browser posts the pageview, and Mycel itself sends the counter nothing (ADR 044 rule 3).

import type { Arrival, ArrivalClass } from './arrival.js';
import type { AnalyticsSettings } from './model.js';

export interface AnalyticsSettingsRepository {
  get(): Promise<{ version: number; value: AnalyticsSettings }>;
  /** Compare-and-set: the next version, or null when the stored version is not `baseVersion`. */
  update(baseVersion: number, value: AnalyticsSettings): Promise<number | null>;
}

/** How many acts have each class; a class without any is absent, and an act without one is not here. */
export type ArrivalCounts = ReadonlyMap<ArrivalClass, number>;

/**
 * The arrivals of acts (ADR 044 rule 4), kept beside the rows they belong to. Apart from those
 * rows' own repositories on purpose: whoever reads a submission, payment, subscription or
 * participation does not get an arrival with it, so a surface built later cannot show one by
 * accident (rule 6). `arrival-boundary.test.ts` holds the list of files that use this port.
 * Rejected: a field on those four types, which every list, connector and profile already reads.
 */
export interface ArrivalRepository {
  /**
   * Keep the arrival with a stored submission, with the payment it opened, if any, and with that
   * payment's subscription.
   */
  record(submissionId: string, arrival: Arrival): Promise<void>;
  /** The stored arrivals of these rows by id; a row without one is absent. */
  of(
    kind: 'submission' | 'payment' | 'subscription',
    ids: readonly string[]
  ): Promise<Map<string, Arrival>>;
  /** Those of one supporter's participations, by campaign id. */
  ofParticipations(supporterId: string): Promise<Map<string, Arrival>>;
  /** Set or clear the arrival of a participation: a renewed one has that of its new signature. */
  setParticipation(campaignId: string, supporterId: string, arrival: Arrival | null): Promise<void>;
  /** Of a campaign's active participations. */
  participationCounts(campaignId: string): Promise<ArrivalCounts>;
  /** Of the paid payments that name a fundraiser. */
  giftCounts(campaignId: string, currency: string): Promise<ArrivalCounts>;
}

declare module '../ports.js' {
  interface TransactionContext {
    arrivals: ArrivalRepository;
    analyticsSettings: AnalyticsSettingsRepository;
  }
}

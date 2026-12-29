// The analytics module's port (docs/reference/analytics.md): the tenant's setting, a versioned
// value under the same RLS boundary as the other site settings. There is no transport: the
// visitor's browser posts the pageview, and Mycel itself sends the counter nothing (ADR 044 rule 3).
// `VisitCounter` reads back what the counter saw (rule 9; the use case is in `visits.ts`).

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

/** The first and the last day, both counted, as `YYYY-MM-DD` in `DEFAULT_TIME_ZONE`. */
export interface VisitPeriod {
  from: string;
  to: string;
}

export interface VisitCounts {
  /** Every day of the period in order, also those without a visitor. */
  days: { day: string; visitors: number }[];
  /** The most visited pages first, at most `VISIT_PAGES`. */
  pages: { path: string; visitors: number }[];
  /** By reported class; a visit without one, or with one Mycel does not report, is `null`. */
  classes: ReadonlyMap<ArrivalClass | null, number>;
}

/** So many pages at most in one answer. */
export const VISIT_PAGES = 50;

/** The counter gave no usable answer. The message is for the log: no key, no address, no body. */
export class VisitsUnavailable extends Error {}

/** The outside counter. Throws `VisitsUnavailable` for anything but a complete answer. */
export interface VisitCounter {
  read(site: { name: string; key: string }, period: VisitPeriod): Promise<VisitCounts>;
}

/** What the platform may know of a tenant's connection: everything but the key. */
export interface VisitConnectionView {
  site: string;
  connectedAt: string;
}

/** This tenant's connection to the counter. The key stays behind this port. */
export interface VisitConnection {
  /** The name of the connected site in the counter, or null without a connection. */
  site(): Promise<string | null>;
  /** What the counter saw for that site. Throws `VisitsUnavailable`. */
  read(site: string, period: VisitPeriod): Promise<VisitCounts>;
}

declare module '../ports.js' {
  interface TransactionContext {
    arrivals: ArrivalRepository;
    analyticsSettings: AnalyticsSettingsRepository;
    visits: VisitConnection;
  }
}

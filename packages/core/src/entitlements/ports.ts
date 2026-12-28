// Usage, measured on demand inside the tenant's transaction (ADR 015 rule 6): the limit checks
// and `tenant.usage.get` read the same numbers. Rejected: a materialized view, which buys nothing at
// these counts and adds a refresh to reason about.

export interface UsageReader {
  /** Supporters of this tenant (rows of the projection). */
  supporters(): Promise<number>;
  /** Mails with `sent_at` in the current UTC calendar month. */
  mailsThisMonth(): Promise<number>;
  storageBytes(): Promise<number>;
  /** Custom hostnames, verified or not; the platform hostname does not count. */
  customHostnames(): Promise<number>;
  /** Members, pending invitations included: an invitation holds a seat. */
  operators(): Promise<number>;
}

/** What left for visitors: sound the site sent itself, and video the video provider sent. */
export type TrafficKind = 'audio' | 'video';

/** The first day of the UTC calendar month of `at`, as `YYYY-MM-01`: the key of a month. */
export const trafficMonth = (at: Date): string => `${at.toISOString().slice(0, 7)}-01`;

/** The month before `month`, in the same form. */
export const monthBefore = (month: string): string => {
  const first = new Date(`${month}T00:00:00Z`);
  return trafficMonth(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1)));
};

/**
 * From this many bytes of sound and video in one month the hoster hears of a site, once. A
 * decimal terabyte, as a provider bills it. Nothing is slowed down or refused.
 */
export const TRAFFIC_SIGNAL_BYTES = 1000 ** 4;

/**
 * Bytes sent per site and calendar month: two sums and nothing about who asked for them. Sound is
 * added as it leaves; video is the provider's own total for the month, written over the last.
 * Rejected: a row per download (a visit is nobody's to keep, and the sum is all a hoster pays for).
 */
export interface TrafficLedger {
  add(month: string, kind: TrafficKind, bytes: number): Promise<void>;
  set(month: string, kind: TrafficKind, bytes: number): Promise<void>;
  month(month: string): Promise<Record<TrafficKind, number>>;
  /**
   * True once per month: when the month has reached `threshold` and no signal was claimed yet.
   * The claim is stored, so a restart gives no second one.
   */
  claimSignal(month: string, threshold: number, at: Date): Promise<boolean>;
}

declare module '../ports.js' {
  interface TransactionContext {
    usage: UsageReader;
    traffic: TrafficLedger;
  }
}

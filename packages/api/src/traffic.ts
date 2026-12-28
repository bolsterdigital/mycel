// How the bytes of sound and video a site sends reach its month (`media_traffic`, 0116).
//
// Sound leaves through the web process, a range at a time: a player asks for an episode in tens
// of parts. So the web process adds up in memory and writes one sum per site a minute, in that
// site's own transaction (ADR 011 rule 1). What a process held when it was killed is lost, at
// most a minute of it; the figure is a measure for the hoster, not an invoice.
//
// Video leaves from the video provider, which counts it itself: the worker asks for the month's
// total per site and writes it over the last one (`videoTraffic`).
//
// Rejected: a write per request (a busy episode would cost a transaction per range), a line in
// the access log to add up later (that keeps the address of each listener, which the sum does
// not need), and Prometheus as the only place (an installation without it would not know).

import {
  errorFields,
  monthBefore,
  systemPrincipal,
  trafficMonth,
  TRAFFIC_SIGNAL_BYTES,
  type Clock,
  type Logger,
  type UnitOfWork,
} from '@mycel/core';

/** What a route that sends sound tells: this site sent this many bytes. */
export interface TrafficCounter {
  count(tenantId: string, bytes: number): void;
}

export interface TrafficMeter extends TrafficCounter {
  /** Write what was counted; what cannot be written is kept for the next time. */
  flush(): Promise<void>;
  /** Stop the timer and write what is left. */
  stop(): Promise<void>;
}

export const TRAFFIC_FLUSH_MS = 60 * 1000;

export function trafficMeter(deps: {
  uow: UnitOfWork;
  clock: Clock;
  log: Logger;
  intervalMs?: number;
  /**
   * Whether the site is still there, asked only after a write failed: the sum of a removed site
   * (ADR 015 rule 7) is let go instead of tried again every minute until the process restarts.
   */
  exists?: ((tenantId: string) => Promise<boolean>) | undefined;
}): TrafficMeter {
  const counted = new Map<string, number>();
  let timer: NodeJS.Timeout | undefined;
  let writing: Promise<void> = Promise.resolve();
  const flush = () =>
    (writing = writing.then(async () => {
      const month = trafficMonth(deps.clock.now());
      for (const [tenantId, bytes] of [...counted]) {
        counted.delete(tenantId);
        try {
          await deps.uow.run(systemPrincipal(tenantId, 'traffic'), (ctx) =>
            ctx.traffic.add(month, 'audio', bytes)
          );
        } catch (e) {
          // Unknown counts as there: a database that is down answers neither question.
          if ((await deps.exists?.(tenantId).catch(() => true)) === false) {
            deps.log.info('traffic of a removed site let go', { tenantId });
            continue;
          }
          counted.set(tenantId, (counted.get(tenantId) ?? 0) + bytes);
          deps.log.warn('traffic of a site not written', { tenantId, ...errorFields(e) });
        }
      }
    }));
  return {
    count(tenantId, bytes) {
      if (bytes <= 0) return;
      counted.set(tenantId, (counted.get(tenantId) ?? 0) + bytes);
      // Only a process that sends sound gets the timer, and it never keeps that process alive.
      timer ??= setInterval(() => void flush(), deps.intervalMs ?? TRAFFIC_FLUSH_MS).unref();
    },
    flush,
    async stop() {
      clearInterval(timer);
      timer = undefined;
      await flush();
    },
  };
}

/** The bytes the video provider sent for one site between two moments, or null when unknown. */
export type VideoTrafficReader = (tenantId: string, from: Date, to: Date) => Promise<number | null>;

const monthSpan = (month: string): [Date, Date] => {
  const from = new Date(`${month}T00:00:00Z`);
  return [from, new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1) - 1)];
};

/**
 * One look at one site's month, in its own transaction: take over the provider's total for video
 * (on the first day also last month's, whose last hours the look before missed), and say whether
 * the hoster hears of this month now. `null` means no signal.
 */
export const siteTraffic =
  (deps: { uow: UnitOfWork; clock: Clock; video?: VideoTrafficReader | undefined }) =>
  async (tenantId: string): Promise<{ audio: number; video: number } | null> => {
    const now = deps.clock.now();
    const month = trafficMonth(now);
    const months = now.getUTCDate() === 1 ? [monthBefore(month), month] : [month];
    const video = new Map<string, number>();
    if (deps.video)
      for (const m of months) {
        const bytes = await deps.video(tenantId, ...monthSpan(m));
        if (bytes !== null) video.set(m, bytes);
      }
    return deps.uow.run(systemPrincipal(tenantId, 'signals'), async (ctx) => {
      for (const [m, bytes] of video) await ctx.traffic.set(m, 'video', bytes);
      return (await ctx.traffic.claimSignal(month, TRAFFIC_SIGNAL_BYTES, now))
        ? ctx.traffic.month(month)
        : null;
    });
  };

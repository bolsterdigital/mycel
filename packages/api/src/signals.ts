// Tells the hoster before a limit is reached (docs/reference/capacity.md): mail that waits longer
// than five minutes, a site at 80% of its supporters or 70% of its mail for the month and again
// when it is over either, which only a soft limit allows, the
// installation at 70% of what the mail provider's account may send, and a site that sent a
// terabyte of sound and video in a month (`traffic.ts`). A signal goes where failures
// go, the `ErrorReporter`: a log line always, and the tracker when there is one, which mails it.
//
// Once per episode: a signal is given when its condition begins and again only after it ended, so
// "it went off twice" means two busy moments and not two minutes of one. That memory is the
// process's own; a restart may repeat a signal, and the tracker groups it with the first.
//
// Rejected: a recurring job (a queue that stands still would hold up the message that says so),
// a signal only through /metrics (an installation without Prometheus hears nothing) and a count
// over all sites in one query (ADR 011 rule 1: reports use a transaction per tenant).

import {
  LIMIT_WARN_SHARE,
  MAIL_WARN_SHARE,
  errorFields,
  nearLimit,
  systemPrincipal,
  type ErrorReporter,
  type IdentityStore,
  type Logger,
  type UnitOfWork,
} from '@mycel/core';
import type { QueueLag } from '@mycel/db';

/** Mail that waits longer than this gives a signal. */
export const MAIL_WAIT_SECONDS = 5 * 60;
/**
 * From this many offered mails: one time-out always waits a quarter of an hour for its look in the
 * provider's list, and says nothing about the rest.
 */
export const MAIL_WAIT_COUNT = 3;
const BACKLOG_INTERVAL_MS = 60 * 1000;
/** The counts per site read whole tables; once an hour is early enough for a share of a limit. */
const LIMITS_EVERY = 60;

interface Used {
  used: number;
  max: number;
}
export interface SiteUse {
  supporters: Used;
  mail: Used;
}

export interface SignalDeps {
  lag(): Promise<Pick<QueueLag, 'outboxLagSeconds'>>;
  /** Mails offered to the provider and unsent for longer than `MAIL_WAIT_SECONDS`. */
  mailWaiting(): Promise<number>;
  sites(): Promise<string[]>;
  use(tenantId: string): Promise<SiteUse>;
  /**
   * Bring one site's month of traffic up to date; the sums when the hoster hears of it now, which
   * is once a month (`siteTraffic`). Left out, nothing looks at traffic.
   */
  traffic?(tenantId: string): Promise<{ audio: number; video: number } | null>;
  /** MAIL_MONTHLY_QUOTA. */
  mailQuota?: number | undefined;
  errors: ErrorReporter;
  log: Logger;
}

/** A limit that comes near. The message holds no numbers, so a tracker keeps it one issue. */
export class CapacityWarning extends Error {
  override name = 'CapacityWarning';
}

/** How much one site uses, in a transaction of its own under RLS. */
export const siteUse =
  (uow: UnitOfWork, identity: Pick<IdentityStore, 'tenantAccess'>) =>
  async (tenantId: string): Promise<SiteUse> => {
    const access = await identity.tenantAccess(tenantId);
    return uow.run(systemPrincipal(tenantId, 'signals', access), async (ctx) => ({
      supporters: {
        used: await ctx.usage.supporters(),
        max: access.entitlements['supporters.max'],
      },
      mail: {
        used: await ctx.usage.mailsThisMonth(),
        max: access.entitlements['mail.monthly_max'],
      },
    }));
  };

export function signals(deps: SignalDeps) {
  const on = new Set<string>();
  const signal = (
    key: string,
    active: boolean,
    message: string,
    tags: Record<string, number>,
    tenantId?: string
  ) => {
    if (!active) return void on.delete(key);
    if (on.has(key)) return;
    on.add(key);
    deps.errors.capture(new CapacityWarning(message), {
      job: 'signals',
      tenantId,
      tags: Object.fromEntries(Object.entries(tags).map(([k, v]) => [k, String(v)])),
    });
  };
  /** A limit of 0 is a switch turned off, not a limit that comes near. */
  const near = ({ used, max }: Used, share: number) => max > 0 && nearLimit(used, max, share);
  const over = ({ used, max }: Used) => max > 0 && used > max;

  return {
    async backlog(): Promise<void> {
      const [{ outboxLagSeconds }, waiting] = await Promise.all([deps.lag(), deps.mailWaiting()]);
      signal(
        'mail-wait',
        outboxLagSeconds >= MAIL_WAIT_SECONDS || waiting >= MAIL_WAIT_COUNT,
        'mail has been waiting for more than five minutes',
        { outboxLagSeconds, waiting }
      );
    },
    async limits(): Promise<void> {
      let sent = 0;
      for (const id of await deps.sites())
        try {
          const { supporters, mail } = await deps.use(id);
          sent += mail.used;
          signal(
            `supporters:${id}`,
            near(supporters, LIMIT_WARN_SHARE),
            `site ${id} is near its supporter limit`,
            { ...supporters },
            id
          );
          // Only a soft limit can be passed (ADR 015 rule 9); the hoster moves the site on by hand.
          signal(
            `supporters-over:${id}`,
            over(supporters),
            `site ${id} is over its supporter limit`,
            { ...supporters },
            id
          );
          signal(
            `mail-over:${id}`,
            over(mail),
            `site ${id} is over its mail limit for this month`,
            { ...mail },
            id
          );
          signal(
            `mail:${id}`,
            near(mail, MAIL_WARN_SHARE),
            `site ${id} is near its mail limit for this month`,
            { ...mail },
            id
          );
        } catch (e) {
          deps.log.warn('limits of a site not read', { tenantId: id, ...errorFields(e) });
        }
      for (const id of deps.traffic ? await deps.sites() : [])
        try {
          const sent = await deps.traffic!(id);
          // Not through `signal`: the month's row remembers it, so a restart repeats nothing.
          if (sent)
            deps.errors.capture(
              new CapacityWarning(`site ${id} sent more than a terabyte of sound and video`),
              {
                job: 'signals',
                tenantId: id,
                tags: { audio: String(sent.audio), video: String(sent.video) },
              }
            );
        } catch (e) {
          deps.log.warn('traffic of a site not read', { tenantId: id, ...errorFields(e) });
        }
      const max = deps.mailQuota;
      if (max)
        signal(
          'mail-quota',
          near({ used: sent, max }, MAIL_WARN_SHARE),
          "the installation is near the mail provider's quota for this month",
          { used: sent, max }
        );
    },
  };
}

/** Look every minute, at the limits every hour, until stopped; awaits the last look. */
export function startSignals(deps: SignalDeps): () => Promise<void> {
  const { backlog, limits } = signals(deps);
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  let n = 0;
  const look = () => {
    running = backlog()
      .then(() => (n++ % LIMITS_EVERY === 0 ? limits() : undefined))
      // The loops report a database that is gone; a second report a minute adds nothing.
      .catch((e: unknown) => deps.log.warn('capacity not read', errorFields(e)))
      .then(() => {
        if (!stopped) timer = setTimeout(look, BACKLOG_INTERVAL_MS);
      });
  };
  // Not at once: a start after an update finds mail that waited for that update.
  timer = setTimeout(look, BACKLOG_INTERVAL_MS);
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}

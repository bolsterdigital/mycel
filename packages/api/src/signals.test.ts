// The signals before a limit (signals.ts): at which moment one is given, that it is given once per
// episode, and that one site that cannot be read does not silence the rest. What the readings
// count in the database is in packages/db/src/operations/jobs.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { noopLogger } from '@mycel/core';
import { CapacityWarning, MAIL_WAIT_COUNT, MAIL_WAIT_SECONDS, signals } from './signals.js';

describe('signals', () => {
  let given: { message: string; tenantId?: string | undefined; tags?: Record<string, string> }[];
  let state: {
    lag: number;
    waiting: number;
    sites: Record<string, { supporters: number; mail: number } | Error>;
    traffic: Record<string, { audio: number; video: number } | Error | null>;
  };
  let s: ReturnType<typeof signals>;

  beforeEach(() => {
    given = [];
    state = { lag: 0, waiting: 0, sites: {}, traffic: {} };
    s = signals({
      lag: async () => ({ outboxLagSeconds: state.lag }),
      mailWaiting: async () => state.waiting,
      sites: async () => Object.keys(state.sites),
      use: async (id) => {
        const site = state.sites[id]!;
        if (site instanceof Error) throw site;
        return {
          supporters: { used: site.supporters, max: 1000 },
          mail: { used: site.mail, max: 1000 },
        };
      },
      traffic: async (id) => {
        const sent = state.traffic[id] ?? null;
        if (sent instanceof Error) throw sent;
        return sent;
      },
      mailQuota: 1500,
      errors: {
        capture: (e, context) => {
          expect(e).toBeInstanceOf(CapacityWarning);
          given.push({ message: (e as Error).message, ...context });
        },
      },
      log: noopLogger,
    });
  });

  it('says once that mail waits, and again only after it stopped waiting', async () => {
    state.lag = MAIL_WAIT_SECONDS - 1;
    state.waiting = MAIL_WAIT_COUNT - 1;
    await s.backlog();
    expect(given).toEqual([]);
    state.lag = MAIL_WAIT_SECONDS;
    await s.backlog();
    await s.backlog();
    expect(given).toHaveLength(1);
    // The provider refuses: the outbox is empty and the mail still waits, so it is one episode.
    Object.assign(state, { lag: 0, waiting: MAIL_WAIT_COUNT });
    await s.backlog();
    expect(given).toHaveLength(1);
    state.waiting = 0;
    await s.backlog();
    state.waiting = MAIL_WAIT_COUNT;
    await s.backlog();
    expect(given).toHaveLength(2);
  });

  it('warns per site at 80% of supporters and 70% of mail, with the numbers beside it', async () => {
    state.sites = { a: { supporters: 799, mail: 699 }, b: { supporters: 800, mail: 0 } };
    await s.limits();
    expect(given).toEqual([
      expect.objectContaining({
        message: 'site b is near its supporter limit',
        tenantId: 'b',
        tags: { used: '800', max: '1000' },
      }),
    ]);
    state.sites['a'] = { supporters: 799, mail: 700 };
    await s.limits();
    expect(given.slice(1).map((g) => g.message)).toEqual([
      'site a is near its mail limit for this month',
    ]);
  });

  it('says once that a site is over a limit, which only a soft limit allows', async () => {
    state.sites = { a: { supporters: 1001, mail: 1001 }, b: { supporters: 1000, mail: 1000 } };
    await s.limits();
    await s.limits();
    expect(given.filter((g) => g.tenantId === 'a').map((g) => g.message)).toEqual([
      'site a is near its supporter limit',
      'site a is over its supporter limit',
      'site a is over its mail limit for this month',
      'site a is near its mail limit for this month',
    ]);
    expect(given.filter((g) => g.tenantId === 'b').map((g) => g.message)).toEqual([
      'site b is near its supporter limit',
      'site b is near its mail limit for this month',
    ]);
  });

  it('adds up the mail of all sites against the quota of the account', async () => {
    state.sites = {
      a: { supporters: 0, mail: 525 },
      gone: new Error('no answer'),
      b: { supporters: 0, mail: 525 },
    };
    await s.limits();
    expect(given).toEqual([
      expect.objectContaining({
        message: "the installation is near the mail provider's quota for this month",
        tags: { used: '1050', max: '1500' },
      }),
    ]);
  });

  it('passes on that a site sent a terabyte, and a site that cannot be read silences no other', async () => {
    state.sites = { a: { supporters: 0, mail: 0 }, b: { supporters: 0, mail: 0 } };
    state.traffic = { a: new Error('provider down'), b: { audio: 4, video: 6 } };
    await s.limits();
    expect(given).toEqual([
      {
        message: 'site b sent more than a terabyte of sound and video',
        job: 'signals',
        tenantId: 'b',
        tags: { audio: '4', video: '6' },
      },
    ]);
    // The month's row remembers the signal: the next look is told nothing.
    state.traffic = {};
    await s.limits();
    expect(given).toHaveLength(1);
  });
});

// Reading visits back (ADR 044 rules 9 and 10): a site reads only a connected name of its own, and
// every way of not knowing has a reason and no number.

import { describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import type { Principal } from '../principal.js';
import { anonymousPrincipal, systemPrincipal } from '../principal.js';
import { FakeClock, MemoryUnitOfWork } from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { VisitsUnavailable, type VisitCounter } from './ports.js';
import { requireOwnVisitSite } from './visits.js';

const SITE = '01900000-0000-7000-8000-0000000000a1';
const OTHER = '01900000-0000-7000-8000-0000000000a2';
const KEY = 'a-key-that-reads-one-site';

function setup(answer?: () => never) {
  const asked: { name: string; key: string; from: string; to: string }[] = [];
  const visitCounter: VisitCounter = {
    async read(site, period) {
      asked.push({ ...site, ...period });
      answer?.();
      return {
        days: [{ day: period.to, visitors: 3 }],
        pages: [{ path: '/', visitors: 3 }],
        classes: new Map([
          ['search', 2],
          [null, 1],
        ] as const),
      };
    },
  };
  // 23:30 UTC on the 28th is the 29th in the time zone the days are counted in.
  const uow = new MemoryUnitOfWork({
    visitCounter,
    clock: new FakeClock(new Date('2026-12-28T23:30:00Z')),
  });
  const connect = (tenantId: string, site: string, verifiedAt: Date | null = new Date()) => {
    const store = uow.store.for(tenantId);
    store.visitConnection = { site, key: `${KEY}-${tenantId}` };
    store.hostnames.set(site, {
      hostname: site,
      kind: 'custom',
      primary: true,
      verifiedAt,
    } as never);
    return store;
  };
  const invoker = new Invoker(buildRegistry(), uow);
  const read = (tenantId = SITE, input: { days?: number } = {}, who?: Principal) =>
    invoker.run(useCases.getSiteVisits, who ?? systemPrincipal(tenantId, 'test'), input);
  return { asked, connect, read };
}

describe('analytics.visit.get', () => {
  it('answers the days, pages and every class, for the last days up to today', async () => {
    const { asked, connect, read } = setup();
    connect(SITE, 'example.org');
    expect(await read(SITE, { days: 7 })).toEqual({
      available: true,
      from: '2026-12-23',
      to: '2026-12-29',
      days: [{ day: '2026-12-29', visitors: 3 }],
      pages: [{ path: '/', visitors: 3 }],
      classes: [
        { class: 'edition', visitors: 0 },
        { class: 'search', visitors: 2 },
        { class: 'social', visitors: 0 },
        { class: 'website', visitors: 0 },
        { class: 'tagged', visitors: 0 },
        { class: 'direct', visitors: 0 },
        { class: 'none', visitors: 1 },
      ],
    });
    expect(asked).toEqual([
      { name: 'example.org', key: `${KEY}-${SITE}`, from: '2026-12-23', to: '2026-12-29' },
    ]);
  });

  it("asks for each tenant's own site with its own key", async () => {
    const { asked, connect, read } = setup();
    connect(SITE, 'example.org');
    connect(OTHER, 'other.example.org');
    await read(OTHER);
    expect(asked.map(({ name, key }) => [name, key])).toEqual([
      ['other.example.org', `${KEY}-${OTHER}`],
    ]);
  });

  it('says why there is nothing, without a number, and asks nothing for a name not its own', async () => {
    const { asked, connect, read } = setup();
    expect(await read()).toMatchObject({ available: false, reason: 'not-connected' });
    connect(SITE, 'example.org', null);
    const lost = await read();
    expect(lost).toMatchObject({ available: false, reason: 'not-own-site' });
    expect(Object.keys(lost).sort()).toEqual(['available', 'from', 'reason', 'to']);
    // A name that another tenant holds is as foreign as one nobody holds.
    connect(OTHER, 'other.example.org');
    connect(SITE, 'example.org').visitConnection = { site: 'other.example.org', key: KEY };
    expect(await read()).toMatchObject({ available: false, reason: 'not-own-site' });
    expect(asked).toEqual([]);
  });

  it('is unavailable when the counter gives no answer, and does not hide another failure', async () => {
    const silent = setup(() => {
      throw new VisitsUnavailable('the counter answered 401');
    });
    silent.connect(SITE, 'example.org');
    expect(await silent.read()).toMatchObject({ available: false, reason: 'no-answer' });
    const broken = setup(() => {
      throw new Error('a bug');
    });
    broken.connect(SITE, 'example.org');
    await expect(broken.read()).rejects.toThrow('a bug');
  });

  it('is for an administrator only, and takes no site name', async () => {
    const { connect, read } = setup();
    connect(SITE, 'example.org');
    await expect(
      read(SITE, {}, anonymousPrincipal(SITE, ['content:read', 'supporters:read']))
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(read(SITE, { site: 'other.example.org' } as never)).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });
});

describe('requireOwnVisitSite', () => {
  const platform = { hostname: 'demo.mycel.site', kind: 'platform' as const, verifiedAt: null };
  const pending = { hostname: 'example.org', kind: 'custom' as const, verifiedAt: null };

  it('takes the platform address and a verified domain, and refuses the rest', () => {
    expect(() => requireOwnVisitSite('demo.mycel.site', [platform, pending])).not.toThrow();
    expect(() => requireOwnVisitSite('example.org', [platform, pending])).toThrow(/hostname/);
    expect(() =>
      requireOwnVisitSite('example.org', [{ ...pending, verifiedAt: new Date() }])
    ).not.toThrow();
  });
});

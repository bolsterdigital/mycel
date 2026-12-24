// The result of a campaign (`result.ts`, ADR 044 rules 1 and 2) over the memory adapter: who may
// read which part, what a period holds and leaves out, how it is cut into steps, and money by the
// moment it moved. That every surface shows one number is `packages/mcp/src/campaign-result.test.ts`;
// that Postgres counts the same is `packages/db/src/campaigns/participants-rule.ts` and
// `packages/db/src/money/fundraiser.test.ts`.

import fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { systemPrincipal, type Principal } from '../principal.js';
import { SupporterEvent } from '../supporters/events.js';
import { ingest } from '../supporters/service.js';
import { FakeClock, MemoryUnitOfWork, TENANT, expectCode } from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { percentOf } from './model.js';
import { courseDays, type CampaignResult } from './result.js';

const admin = systemPrincipal(TENANT, 'test');
const as = (...capabilities: Principal['capabilities']): Principal => ({ ...admin, capabilities });

describe('percentOf', () => {
  it('rounds down, and never below the whole percent that was reached', () => {
    for (const [count, target, percent] of [
      [29, 100, 29],
      [57, 100, 57],
      [58, 100, 58],
      [145, 500, 29],
      [999, 1000, 99],
      [1000, 1000, 100],
      [1500, 1000, 150],
    ] as const)
      expect(percentOf(count, target), `${count} of ${target}`).toBe(percent);
    for (let percent = 0; percent <= 100; percent++)
      expect(percentOf(percent * 5, 500)).toBe(percent);
  });
});

describe('campaign.result.get', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let campaignId: string;
  let n: number;

  const campaignOn = async (slug: string, kind: 'petition' | 'fundraiser', startingCount = 0) => {
    const { item } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: slug },
        blocks: [],
      } as never,
    });
    const campaign = await invoker.run(useCases.createCampaign, admin, {
      kind,
      landingItemId: item.id,
      startingCount,
      goal: { target: 100, milestones: [20] },
    });
    return campaign.id;
  };
  const sign = (at: string) => {
    const ref = `01930000-0000-7000-8000-0000000000${(0x10 + n).toString(16)}`;
    return uow.run(admin, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `result-${ref}`,
          type: 'petition.signed',
          email: `signer-${n++}@example.org`,
          occurred_at: at,
          source: 'mycel',
          source_site: 'urn:mycel:test',
          source_ref: `submission:${ref}`,
          props: { campaign_id: campaignId },
        })
      )
    );
  };
  const result = (period: { from?: string; until?: string; timeZone?: string } = {}, by = admin) =>
    invoker.run(useCases.getCampaignResult, by, { campaignId, ...period });
  const counted = (r: CampaignResult) =>
    r.course!.steps.filter((s) => s.participants).map((s) => [s.from, s.participants]);

  beforeEach(async () => {
    n = 0;
    clock = new FakeClock(new Date('2026-12-10T12:00:00Z'));
    uow = new MemoryUnitOfWork({ clock });
    invoker = new Invoker(buildRegistry(), uow);
    campaignId = await campaignOn('teken', 'petition', 10);
  });

  it('shows the total to a reader of content and the course only with the right to its source', async () => {
    await sign('2026-12-01T10:00:00Z');
    expect(await result({}, as('content:read'))).toMatchObject({
      kind: 'petition',
      participants: 11,
      raised: null,
      goal: { target: 100, milestones: [20] },
      goalPercent: 11,
      shownTarget: 20,
      course: null,
    });
    // Money's right does not open a petition, nor a supporter's right a fundraiser.
    expect((await result({}, as('content:read', 'donations:read'))).course).toBeNull();
    expect((await result({}, as('content:read', 'supporters:read'))).course).toMatchObject({
      participants: 1,
      undated: 10,
    });
    campaignId = await campaignOn('geef', 'fundraiser');
    expect((await result({}, as('content:read', 'supporters:read'))).course).toBeNull();
    expect((await result({}, as('content:read', 'donations:read'))).course).toMatchObject({
      money: { net: 0, returned: 0, currency: 'EUR' },
      undated: 0,
    });
    await expectCode(result({}, as('supporters:read', 'donations:read')), 'forbidden');
  });

  it("starts and ends a period on the caller's days, both included", async () => {
    // 23:30 UTC on the 30th is the 1st in Amsterdam; 23:30 UTC on the 3rd is the 4th there.
    for (const at of ['2026-11-30T23:30:00Z', '2026-12-03T22:30:00Z', '2026-12-03T23:30:00Z'])
      await sign(at);
    const amsterdam = await result({ from: '2026-12-01', until: '2026-12-03' });
    expect(counted(amsterdam)).toEqual([
      ['2026-12-01', 1],
      ['2026-12-03', 1],
    ]);
    expect(amsterdam).toMatchObject({ participants: 13, course: { participants: 2, undated: 10 } });
    const utc = await result({ from: '2026-12-01', until: '2026-12-03', timeZone: 'UTC' });
    expect(counted(utc)).toEqual([['2026-12-03', 2]]);
  });

  it('gives the whole course without a period, up to the last act once closed', async () => {
    expect((await result()).course).toMatchObject({ from: '2026-12-10', until: '2026-12-10' });
    await sign('2026-12-01T10:00:00Z');
    await sign('2026-12-04T10:00:00Z');
    expect((await result()).course).toMatchObject({ from: '2026-12-01', until: '2026-12-10' });
    const { updatedAt } = await invoker.run(useCases.getCampaign, admin, { campaignId });
    await invoker.run(useCases.closeCampaign, admin, { campaignId, baseUpdatedAt: updatedAt });
    expect((await result()).course).toMatchObject({
      from: '2026-12-01',
      until: '2026-12-04',
      participants: 2,
    });
  });

  it('refuses a period in the wrong order, one too long and a day that does not exist', async () => {
    await expectCode(
      result({ from: '2026-12-03', until: '2026-12-01' }),
      'invalid_input',
      'campaign.result.period.order'
    );
    await expectCode(
      result({ from: '1900-01-01' }),
      'invalid_input',
      'campaign.result.period.too-long'
    );
    await expectCode(result({ from: '2026-02-30' }), 'invalid_input');
    campaignId = '01930000-0000-7000-8000-00000000ffff';
    await expectCode(result(), 'not_found');
  });
});

describe('courseDays', () => {
  it('cuts by day, by week from Monday and by month', () => {
    expect(courseDays('2026-12-01', '2026-12-03')).toMatchObject({
      step: 'day',
      starts: ['2026-12-01', '2026-12-02', '2026-12-03'],
      end: '2026-12-04',
    });
    // 2026-07-01 is a Wednesday; the first week is short.
    expect(courseDays('2026-07-01', '2026-12-31')).toMatchObject({ step: 'week' });
    expect(courseDays('2026-07-01', '2026-12-31').starts.slice(0, 3)).toEqual([
      '2026-07-01',
      '2026-07-06',
      '2026-07-13',
    ]);
    expect(courseDays('2024-11-15', '2026-12-31').starts.slice(0, 3)).toEqual([
      '2024-11-15',
      '2024-12-01',
      '2025-01-01',
    ]);
  });

  it('covers any period in ascending steps, never more than a chart can show', () => {
    const day = fc.integer({ min: 0, max: 20_000 });
    const iso = (d: number) => new Date(d * 86_400_000).toISOString().slice(0, 10);
    fc.assert(
      fc.property(day, fc.integer({ min: 0, max: 3_659 }), (start, length) => {
        const { starts, end } = courseDays(iso(start), iso(start + length));
        expect(starts[0]).toBe(iso(start));
        expect(end).toBe(iso(start + length + 1));
        expect([...starts, end]).toEqual([...new Set([...starts, end])].sort());
        expect(starts.length).toBeLessThanOrEqual(122);
      })
    );
  });
});

// `results.mails` over the memory adapter: every site in a transaction of its own under
// its own status, so a suspended site reports nothing and one that fails does not keep the others
// from theirs. When a campaign is reported and to whom is core's
// `packages/core/src/results/closing.test.ts`.

import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_CLOSING_REPORTED,
  DEFAULT_ACCESS,
  Invoker,
  buildRegistry,
  systemPrincipal,
  useCases,
  type TenantAccess,
} from '@mycel/core';
import { FakeClock, MemoryUnitOfWork, TENANT } from '@mycel/core/testing';
import { RECURRING_JOBS, reportAllClosings } from './jobs.js';

const SUSPENDED = '01900000-0000-7000-8000-00000000bbbb';
const BROKEN = '01900000-0000-7000-8000-00000000cccc';

describe('results.mails', () => {
  it('runs hourly and reports per site, whatever happens to another', async () => {
    expect(RECURRING_JOBS).toContainEqual({ type: 'results.mails', cadence: 'hourly' });
    const clock = new FakeClock(new Date('2026-12-10T11:00:00Z'));
    const uow = new MemoryUnitOfWork({ clock });
    const invoker = new Invoker(buildRegistry(), uow);
    for (const tenant of [TENANT, SUSPENDED]) {
      const admin = systemPrincipal(tenant, 'test');
      const { item } = await invoker.run(useCases.createItem, admin, {
        slug: 'teken',
        document: {
          type: 'page',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: { nl: 'Teken' },
          blocks: [],
        } as never,
      });
      const { id } = await invoker.run(useCases.createCampaign, admin, {
        kind: 'petition',
        landingItemId: item.id,
        startingCount: 10,
      });
      await uow.run(admin, async (ctx) => {
        const c = (await ctx.campaigns.get(id))!;
        await ctx.campaigns.update(
          {
            ...c,
            participation: { ...c.participation, state: 'closed' },
            updatedAt: clock.now().toISOString(),
          },
          c.updatedAt
        );
      });
      // One erased participant: something was counted, and nobody has to sign here.
      uow.store.for(tenant).campaigns.get(id)!.erasedCount = 1;
    }
    clock.current = new Date('2026-12-11T09:00:00Z');
    const identity = {
      async tenantAccess(id: string): Promise<TenantAccess> {
        if (id === BROKEN) throw new Error('no answer');
        return { ...DEFAULT_ACCESS, status: id === SUSPENDED ? 'suspended' : 'active' };
      },
    };
    const run = () => reportAllClosings(uow, identity, async () => [BROKEN, SUSPENDED, TENANT]);
    await expect(run()).rejects.toThrow('results.mails failed for 1 tenant(s)');
    await expect(run()).rejects.toThrow('results.mails failed for 1 tenant(s)');
    expect(
      uow.store.outbox.filter((e) => e.type === CAMPAIGN_CLOSING_REPORTED).map((e) => e.tenantId)
    ).toEqual([TENANT]);
  });
});

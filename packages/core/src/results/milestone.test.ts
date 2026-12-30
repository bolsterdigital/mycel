// The milestone mail in memory: one report per step, also when runs repeat, the count drops and
// climbs or several steps come at once; none for a step that is old or that an editor moved under
// the count; its figures are those of `campaign.result.get` and it reads nothing that could hold a
// visit (ADR 044 rule 10). Who gets a result mail at all is `closing.test.ts`; two workers at once
// against Postgres is packages/db/src/results/results.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import type { CampaignGoal } from '../campaigns/model.js';
import { Invoker } from '../invoke.js';
import { systemPrincipal, type Capability } from '../principal.js';
import { operatorPrincipal } from '../operators/authenticate.js';
import type { TransactionContext } from '../ports.js';
import { SupporterEvent } from '../supporters/events.js';
import { ingest } from '../supporters/service.js';
import {
  FakeClock,
  FakePaymentProvider,
  MemoryIdentityStore,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  probeTenant,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import {
  CAMPAIGN_MILESTONE_REACHED,
  MilestoneReport,
  milestoneMailSubscriber,
  reportMilestones,
} from './milestone.js';

const admin = systemPrincipal(TENANT, 'test');
const NOW = '2026-12-10T11:00:00Z';
const LATELY = '2026-12-10T10:30:00Z';
const LONG_AGO = '2026-12-01T10:00:00Z';

describe('the milestone report', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let provider: FakePaymentProvider;
  let invoker: Invoker;
  let campaignId: string;
  let n: number;
  let pages = 0;

  beforeEach(async () => {
    n = 0;
    clock = new FakeClock(new Date(NOW));
    provider = new FakePaymentProvider();
    uow = new MemoryUnitOfWork({ clock, paymentProvider: provider });
    invoker = new Invoker(buildRegistry(), uow);
    campaignId = await petition({ target: 10, milestones: [2, 5] });
  });

  const petition = async (goal: CampaignGoal | null, startingCount = 0) => {
    const { item } = await invoker.run(useCases.createItem, admin, {
      slug: `red-het-bos-${pages++}`,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Red het bos' },
        blocks: [],
      } as never,
    });
    const { id } = await invoker.run(useCases.createCampaign, admin, {
      kind: 'petition',
      landingItemId: item.id,
      goal,
      startingCount,
    });
    await state('open', id);
    return id;
  };
  /** Put the participation state on the stored campaign; opening asks for a form otherwise. */
  const state = (to: 'draft' | 'open' | 'closed', id = campaignId) =>
    uow.run(admin, async (ctx) => {
      const c = (await ctx.campaigns.get(id))!;
      await ctx.campaigns.update(
        { ...c, participation: { ...c.participation, state: to } },
        c.updatedAt
      );
    });
  /** `count` new signers; the numbers of the signers, so one can sign again. */
  const sign = (count: number, at = LATELY, from = n) =>
    uow.run(admin, async (ctx) => {
      for (let i = from; i < from + count; i++) {
        const ref = `01930000-0000-7000-8000-${(0x1000 + n++).toString(16).padStart(12, '0')}`;
        await ingest(
          ctx,
          SupporterEvent.parse({
            schema: 'wings.supporter-event.v1',
            id: `milestone-${ref}`,
            type: 'petition.signed',
            email: `signer-${i}@example.org`,
            occurred_at: at,
            source: 'mycel',
            source_site: 'urn:mycel:test',
            source_ref: `submission:${ref}`,
            props: { campaign_id: campaignId },
          })
        );
      }
    });
  const withdraw = async (signer: number) => {
    const { id } = await invoker.run(useCases.getSupporter, admin, {
      email: `signer-${signer}@example.org`,
    });
    await uow.run(admin, (ctx) => ctx.campaigns.withdrawParticipation(campaignId, id, NOW));
  };
  const change = async (fields: { goal?: CampaignGoal | null; startingCount?: number }) => {
    const { updatedAt } = await invoker.run(useCases.getCampaign, admin, { campaignId });
    await invoker.run(useCases.updateCampaign, admin, {
      campaignId,
      baseUpdatedAt: updatedAt,
      ...fields,
    });
  };
  const run = (principal = admin) => uow.run(principal, reportMilestones);
  const reports = () =>
    uow.store.outbox
      .filter((e) => e.type === CAMPAIGN_MILESTONE_REACHED)
      .map((e) => MilestoneReport.parse(e.props));
  const steps = () => reports().map((r) => [r.step, r.next]);

  it('reports each step once, the goal last', async () => {
    await sign(1);
    expect(await run(), 'under the first step').toBe(0);
    await sign(1);
    expect(await run()).toBe(1);
    expect(await run(), 'the next hour').toBe(0);
    await sign(3);
    await run();
    await sign(6);
    await run();
    expect(await run()).toBe(0);
    expect(steps()).toEqual([
      [2, 5],
      [5, 10],
      [10, null],
    ]);
  });

  it('reports the highest of several steps in one run, and never the lower ones', async () => {
    await sign(6);
    expect(await run()).toBe(1);
    expect(await run()).toBe(0);
    expect(steps()).toEqual([[5, 10]]);
  });

  it('is silent when the count drops and climbs over the same step', async () => {
    await sign(2);
    await run();
    await withdraw(0);
    expect(await run()).toBe(0);
    await sign(1, NOW, 0); // the same person again
    await sign(1);
    expect(await run()).toBe(0);
    expect(steps()).toEqual([[2, 5]]);
  });

  it('marks what was reached before a week ago without a mail, and reports what comes after', async () => {
    await sign(3, LONG_AGO);
    expect(await run({ ...admin, tenantStatus: 'suspended' })).toBe(0);
    expect(uow.store.for(TENANT).resultMails.size, 'a suspended site marks nothing').toBe(0);
    expect(await run()).toBe(0);
    await withdraw(0);
    await withdraw(1);
    await sign(2);
    expect(await run(), 'the old step again').toBe(0);
    await sign(2);
    expect(await run()).toBe(1);
    expect(steps()).toEqual([[5, 10]]);
  });

  it('counts a starting count as old', async () => {
    campaignId = await petition({ target: 100, milestones: [50, 60] }, 55);
    await sign(1);
    expect(await run()).toBe(0);
    await sign(4);
    expect(await run()).toBe(1);
    expect(steps()).toEqual([[60, 100]]);
  });

  it('does not celebrate a step an editor moves under the count, and keeps one that was earned', async () => {
    await sign(6);
    // 2 and 5 were reached a moment ago and no run has seen it; 6 is new and under the count.
    await change({ goal: { target: 20, milestones: [2, 5, 6] } });
    expect(await run()).toBe(1);
    expect(steps()).toEqual([[5, 20]]);
    await change({ startingCount: 14 });
    expect(await run(), 'the goal, by a correction').toBe(0);

    campaignId = await petition(null);
    await sign(3);
    expect(await run(), 'no goal').toBe(0);
    await change({ goal: { target: 5, milestones: [3] } });
    expect(await run(), 'a first goal over an existing count').toBe(0);
    await sign(2);
    expect(await run()).toBe(1);
    expect(steps().at(-1)).toEqual([5, null]);
  });

  it('waits for the opening, and still reports what the last hour before closing brought', async () => {
    await state('draft');
    await sign(2);
    expect(await run()).toBe(0);
    await state('closed');
    expect(await run()).toBe(1);
  });

  it('states the figures of campaign.result.get, without the course', async () => {
    await sign(5);
    await run();
    const result = await invoker.run(useCases.getCampaignResult, admin, { campaignId });
    expect(reports()[0]).toEqual({
      title: { nl: 'Red het bos' },
      day: '2026-12-10',
      timeZone: 'Europe/Amsterdam',
      step: 5,
      next: 10,
      result: { ...result, course: null },
    });
  });

  it('reads participations and payments only, so a visit cannot reach a milestone', async () => {
    await sign(2);
    const read = new Set<string>();
    const watched = await uow.run(admin, (ctx) =>
      reportMilestones(
        new Proxy(ctx, {
          get(target, key) {
            read.add(String(key));
            return Reflect.get(target, key) as unknown;
          },
        }) as TransactionContext
      )
    );
    expect(watched).toBe(1);
    // A repository that is added here must hold acts or the campaign itself: a visit is an
    // estimate anyone can post (ADR 044 rule 10).
    expect([...read].sort()).toEqual([
      'campaigns',
      'clock',
      'content',
      'events',
      'ids',
      'principal',
      'resultMails',
      'siteSettings',
    ]);
  });

  it('measures a fundraiser in money, by what stayed', async () => {
    let campaign = await invoker.run(useCases.composeCampaign, admin, {
      kind: 'fundraiser',
      title: { nl: 'Geef' },
      defaultLocale: 'nl',
      locales: ['nl'],
      goal: { target: 20_000, milestones: [5_000] },
    });
    const { item } = await invoker.run(useCases.getItem, admin, { itemId: campaign.landingItemId });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: item.latestRevisionId,
      locale: 'nl',
    });
    campaign = await invoker.run(useCases.openCampaign, admin, {
      campaignId: campaign.id,
      baseUpdatedAt: campaign.updatedAt,
    });
    const give = async (email: string, amount: string) => {
      const sent = await invoker.run(useCases.submitForm, admin, {
        formId: campaign.formId!,
        values: { email, amount },
        locale: 'nl',
        returnUrl: 'http://localhost:5173/probe/donation/{token}',
      });
      if (sent.status !== 'accepted') throw new Error(`not accepted: ${sent.status}`);
      const { donations } = await invoker.run(useCases.listDonations, admin, {});
      const gift = donations.find((d) => d.submissionId === sent.submissionId)!;
      provider.settle(gift.providerRef, 'paid');
      await invoker.run(useCases.checkDonation, admin, { paymentId: gift.id, cause: 'webhook' });
    };
    await give('een@example.org', '25');
    expect(await run(), '€ 25 of € 50').toBe(0);
    await give('twee@example.org', '50');
    expect(await run()).toBe(1);
    expect(reports()[0]).toMatchObject({
      step: 5_000,
      next: 20_000,
      result: { participants: 2, raised: { amount: 7_500 }, goalPercent: 37 },
    });
  });

  describe('the mail', () => {
    let mailer: MemoryMailer;
    let identity: MemoryIdentityStore;
    const tenants = new MemoryTenants([probeTenant(TENANT)]);

    const subscriber = () =>
      milestoneMailSubscriber({
        mailer,
        signer: uow.signer,
        clock,
        tenants,
        uow,
        from: { email: 'noreply@example.org' },
        platform: uow.platform,
        preferencesOf: (id: string) => identity.preferencesOf(id),
      });
    const member = async (email: string, capabilities: Capability[]) => {
      await invoker.run(useCases.inviteMember, admin, { email, capabilities });
      const { id } = (await identity.login({
        issuer: 'https://idp.example',
        subject: `sub-${email}`,
        email,
        emailVerified: true,
        name: null,
      }))!;
      return (await operatorPrincipal(identity, { operatorId: id }, TENANT))!;
    };
    beforeEach(() => {
      mailer = new MemoryMailer();
      identity = new MemoryIdentityStore(uow.store, tenants, clock, uow.ids);
    });

    it('goes once to who may read it and did not switch it off, with the step and the next', async () => {
      await member('writer@example.org', ['content:read']);
      await member('media@example.org', ['media:read']);
      const quiet = await member('quiet@example.org', ['content:read']);
      const other = await member('other@example.org', ['content:read']);
      await invoker.run(useCases.updateResultMails, quiet, {
        closing: true,
        milestone: false,
        month: true,
      });
      await invoker.run(useCases.updateResultMails, other, {
        closing: false,
        milestone: true,
        month: true,
      });
      await sign(2);
      await run();
      const [event] = uow.store.outbox.filter((e) => e.type === CAMPAIGN_MILESTONE_REACHED);
      await uow.drain([subscriber()]);
      await subscriber().handle(event!);

      expect(mailer.sent.map((m) => m.to.email).sort()).toEqual([
        'other@example.org',
        'writer@example.org',
      ]);
      const mail = mailer.sent[0]!;
      expect(mail.subject).toBe('Tussendoel van 2 gehaald: Red het bos');
      expect(mail.text).toContain('heeft het tussendoel van 2 gehaald');
      expect(mail.text).toContain('de stand op 10 december 2026');
      expect(mail.text).toContain(
        '- 2 handtekeningen\n- 20% van het doel van 10\n- Volgende tussendoel: 5\n'
      );
      expect(mail.text).toContain(`/admin/probe/campaigns/${campaignId}/result`);
      expect(mail.text).toContain('/admin/probe/profiel');
      expect(JSON.stringify(event)).not.toContain('@');
    });

    it('names the goal as what comes next, and as what was reached', async () => {
      const writer = await member('writer@example.org', ['content:read']);
      await identity.setPreferences(
        writer.actor.kind === 'operator' ? writer.actor.operatorId : '',
        { uiLocale: 'en', timeZone: null, dateFormat: 'relative' }
      );
      await sign(5);
      await run();
      await sign(6);
      await run();
      await uow.drain([subscriber()]);
      expect(mailer.sent.map((m) => m.subject)).toEqual([
        'Milestone of 5 reached: Red het bos',
        'Goal of 10 reached: Red het bos',
      ]);
      expect(mailer.sent[0]!.text).toContain('- Next step: the goal itself');
      expect(mailer.sent[1]!.text).toContain('- 11 signatures\n- 110% of the goal of 10\n\n');
    });
  });
});

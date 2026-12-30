// The month report in memory: when it is made and that it is made once, that a month runs from
// midnight to midnight on the site's clock, that its figures are those of the result use cases, and
// that each reader gets only the figures whose source they may read. Two workers at once against
// Postgres is packages/db/src/results/results.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { LedgerEntry, type Payment, type PaymentStatus } from '../money/model.js';
import type { Subscription, SubscriptionLedgerEntry } from '../money/subscription-model.js';
import { operatorPrincipal } from '../operators/authenticate.js';
import { systemPrincipal, type Capability, type Principal } from '../principal.js';
import { SupporterEvent } from '../supporters/events.js';
import { ingest } from '../supporters/service.js';
import {
  FakeClock,
  MemoryIdentityStore,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  probeTenant,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { exampleId } from '../util/ids.js';
import { MONTH_REPORTED, MonthReport, monthMailSubscriber, reportMonth } from './month.js';

const admin = systemPrincipal(TENANT, 'test');
const MID = '2026-12-10T10:00:00Z';
/** Eight in the morning of 1 January in Amsterdam, the zone of a site that chose none. */
const MORNING = '2027-01-01T07:00:00Z';

describe('the month report', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let n: number;

  beforeEach(() => {
    n = 0;
    clock = new FakeClock(new Date(MID));
    uow = new MemoryUnitOfWork({ clock });
    invoker = new Invoker(buildRegistry(), uow);
  });

  const at = (iso: string) => {
    clock.current = new Date(iso);
  };
  const campaign = async (title: string, kind: 'petition' | 'fundraiser' = 'petition') => {
    const { item } = await invoker.run(useCases.createItem, admin, {
      slug: `campagne-${n++}`,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: title },
        blocks: [],
      } as never,
    });
    const { id } = await invoker.run(useCases.createCampaign, admin, {
      kind,
      landingItemId: item.id,
      startingCount: kind === 'petition' ? 10 : 0,
    });
    return id;
  };
  const act = (type: SupporterEvent['type'], when: string, props: object, who = n) =>
    uow.run(admin, (ctx) => {
      const ref = exampleId(0x1000 + n++);
      return ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `month-${ref}`,
          type,
          email: `person-${who}@example.org`,
          occurred_at: when,
          source: 'mycel',
          source_site: 'urn:mycel:test',
          source_ref: `submission:${ref}`,
          props,
        })
      );
    });
  const sign = (campaignId: string, when = MID) =>
    act('petition.signed', when, { campaign_id: campaignId });
  const join = (when = MID, who?: number) =>
    act('newsletter.subscribed', when, { list: 'nieuws' }, who);
  const leave = (when: string, who: number) =>
    act('newsletter.unsubscribed', when, { list: 'nieuws' }, who);

  /** A payment as its ledger tells it: each status with its moment, the last one is where it is. */
  const payment = (
    amount: number,
    moves: [PaymentStatus, string][],
    campaignId: string | null = null
  ) =>
    uow.run(admin, async (ctx) => {
      const id = exampleId(0x2000 + n++);
      uow.store.for(TENANT).payments.set(id, {
        id,
        amount,
        currency: 'EUR',
        status: moves.at(-1)![0],
        campaignId,
      } as Payment);
      for (const [to, when] of moves)
        await ctx.payments.appendLedger(
          LedgerEntry.parse({
            id: exampleId(0x3000 + n++),
            paymentId: id,
            from: null,
            to,
            cause: 'webhook',
            providerStatus: to,
            amount,
            currency: 'EUR',
            at: when,
            actor: { kind: 'system', job: 'test' },
          })
        );
    });
  const subscription = (
    kind: Subscription['kind'],
    status: 'active' | 'cancelled',
    when: string,
    from: SubscriptionLedgerEntry['from']
  ) =>
    uow.run(admin, async (ctx) => {
      const id = exampleId(0x4000 + n++);
      const money = { amount: 1200, currency: 'EUR' as const };
      await ctx.subscriptions.insert({
        ...money,
        id,
        kind,
        status,
        interval: 'month',
      } as Subscription);
      await ctx.subscriptions.appendLedger({
        ...money,
        id: exampleId(0x5000 + n++),
        subscriptionId: id,
        step: status === 'active' ? 'activated' : 'cancelled',
        at: when,
        from,
        to: status,
        cause: 'donor',
        paidThrough: null,
        failedAttempts: 0,
        actor: { kind: 'system', job: 'test' },
      });
    });

  const run = (principal: Principal = admin) => uow.run(principal, reportMonth);
  const events = () => uow.store.outbox.filter((e) => e.type === MONTH_REPORTED);
  const reports = () => events().map((e) => MonthReport.parse(e.props));

  it('comes on the first morning of the next month, once', async () => {
    await join();
    at('2026-12-31T20:00:00Z');
    expect(await run(), 'the month still runs; November was no news').toBe(0);
    at('2027-01-01T06:59:00Z');
    expect(await run(), 'before eight in Amsterdam').toBe(0);
    at(MORNING);
    expect(await run()).toBe(1);
    expect(await run(), 'the next hour').toBe(0);
    at('2027-01-02T09:00:00Z');
    expect(await run(), 'the next day').toBe(0);
    expect(reports()).toHaveLength(1);
    expect(reports()[0]).toMatchObject({ month: '2026-12', day: '2027-01-01' });
  });

  it('still comes within a week when the first morning was missed, and not after', async () => {
    await join();
    at('2027-01-05T09:00:00Z');
    expect(await run({ ...admin, tenantStatus: 'suspended' })).toBe(0);
    expect(uow.store.for(TENANT).resultMails.size, 'a suspended site marks nothing').toBe(0);
    at('2027-01-08T09:00:00Z');
    expect(await run()).toBe(0);
    at('2027-01-05T09:00:00Z');
    expect(await run()).toBe(1);
  });

  it('is silent about a month in which nothing happened, and looks at it once', async () => {
    const id = await campaign('Red het bos'); // a starting count is no act
    await sign(id, '2026-11-20T10:00:00Z');
    await payment(500, [['open', MID]]);
    at(MORNING);
    expect(await run()).toBe(0);
    expect(uow.store.for(TENANT).resultMails.size).toBe(1);
    await sign(id, '2026-12-31T10:00:00Z'); // arrives late
    expect(await run()).toBe(0);
    expect(events()).toEqual([]);
  });

  it.each([
    // [zone, the first and last second of December there, eight in the morning of 1 January]
    ['Europe/Amsterdam', '2026-11-30T23:00:00Z', '2026-12-31T22:59:59Z', '2027-01-01T07:00:00Z'],
    ['America/New_York', '2026-12-01T05:00:00Z', '2027-01-01T04:59:59Z', '2027-01-01T13:00:00Z'],
  ])('runs from midnight to midnight in %s', async (timeZone, first, last, morning) => {
    await invoker.run(useCases.updateSiteGeneral, admin, { baseVersion: 0, general: { timeZone } });
    const second = (iso: string, by: number) => new Date(Date.parse(iso) + by * 1000).toISOString();
    const petition = await campaign('Red het bos');
    const fund = await campaign('Dak erop', 'fundraiser');
    for (const when of [second(first, -1), first, last, second(last, 1)]) {
      await sign(petition, when);
      await join(when);
      await payment(1000, [['paid', when]], fund);
      await subscription('donation', 'active', when, 'pending');
    }
    at(second(morning, -60));
    expect(await run()).toBe(0);
    at(morning);
    expect(await run()).toBe(1);
    const [report] = reports();
    expect(report!.campaigns.map((c) => c.result.course?.participants)).toEqual([2, 2]);
    expect(report!.lists).toEqual([{ list: 'nieuws', joined: 2, left: 0, members: 4 }]);
    expect(report!.money).toEqual({
      received: [{ currency: 'EUR', net: 2000, returned: 0, gifts: 2 }],
      donations: { started: 2, stopped: 0, running: 4 },
      memberships: { started: 0, stopped: 0, running: 0 },
    });
  });

  /** A December with something of everything; the ids of its campaigns. */
  const december = async () => {
    const petition = await campaign('Red het bos');
    const quiet = await campaign('Stil');
    const fund = await campaign('Dak erop', 'fundraiser');
    await sign(petition, '2026-11-20T10:00:00Z');
    for (let i = 0; i < 3; i++) await sign(petition);
    await sign(quiet, '2026-11-20T10:00:00Z');
    await join('2026-11-20T10:00:00Z', 900);
    await join(MID, 901);
    await join('2026-12-11T10:00:00Z', 901); // the same person again
    await join(MID, 902);
    await leave('2026-12-12T10:00:00Z', 900);
    await payment(5000, [['paid', MID]], fund);
    await payment(
      1500,
      [
        ['paid', '2026-11-20T10:00:00Z'],
        ['refunded', MID],
      ],
      fund
    );
    await payment(2500, [['paid', MID]]);
    await subscription('donation', 'active', MID, 'pending');
    await subscription('membership', 'cancelled', MID, 'active');
    return { petition, quiet, fund };
  };

  it('states the figures of the result use cases', async () => {
    const { petition, quiet, fund } = await december();
    const { updatedAt } = await invoker.run(useCases.getCampaign, admin, { campaignId: petition });
    await invoker.run(useCases.archiveCampaign, admin, {
      campaignId: petition,
      baseUpdatedAt: updatedAt,
    });
    at(MORNING);
    await run();
    const [report] = reports();
    const result = (campaignId: string) =>
      invoker.run(useCases.getCampaignResult, admin, {
        campaignId,
        from: '2026-12-01',
        until: '2026-12-31',
      });
    expect(report!.campaigns).toEqual([
      { title: { nl: 'Red het bos' }, result: await result(petition) },
      { title: { nl: 'Dak erop' }, result: await result(fund) },
    ]);
    expect((await result(quiet)).course?.participants).toBe(0);

    const money = await invoker.run(useCases.getDonationSummary, admin, {});
    expect(report!.money.received).toEqual(
      money.currencies.map((c) => ({ currency: c.currency, ...c.previousMonth }))
    );
    expect(report!.money.received).toEqual([
      { currency: 'EUR', net: 6000, returned: 1500, gifts: 2 },
    ]);
    expect(report!.money.donations).toEqual({
      started: money.activity.previousMonth.donation.started,
      stopped: 0,
      running: money.running.donations,
    });
    expect(report!.money.memberships).toEqual({ started: 0, stopped: 1, running: 0 });

    // The dashboard's thirty days, ending where they hold the same acts as the month.
    const { lists } = await invoker.run(useCases.getSupporterActivity, admin, {
      until: '2026-12-30T12:00:00Z',
    });
    expect(report!.lists).toEqual(
      lists.map(({ list, joined, left, members }) => ({ list, joined, left, members }))
    );
    expect(report!.lists).toEqual([{ list: 'nieuws', joined: 2, left: 1, members: 2 }]);
  });

  describe('the mail', () => {
    let mailer: MemoryMailer;
    let identity: MemoryIdentityStore;
    const tenants = new MemoryTenants([probeTenant(TENANT)]);

    beforeEach(() => {
      mailer = new MemoryMailer();
      identity = new MemoryIdentityStore(uow.store, tenants, clock, uow.ids);
    });
    const subscriber = () =>
      monthMailSubscriber({
        mailer,
        signer: uow.signer,
        clock,
        tenants,
        uow,
        from: { email: 'noreply@example.org' },
        platform: uow.platform,
        preferencesOf: (id: string) => identity.preferencesOf(id),
      });
    const member = async (name: string, capabilities: Capability[]) => {
      const email = `${name}@example.org`;
      await invoker.run(useCases.inviteMember, admin, { email, capabilities });
      const { id } = (await identity.login({
        issuer: 'https://idp.example',
        subject: `sub-${name}`,
        email,
        emailVerified: true,
        name: null,
      }))!;
      return (await operatorPrincipal(identity, { operatorId: id }, TENANT))!;
    };
    const text = (name: string) =>
      mailer.sent.find((m) => m.to.email === `${name}@example.org`)?.text.replace(/\u00a0/g, ' ');

    it('holds what each member may read, and goes to nobody without any of it', async () => {
      await member('all', ['content:read', 'supporters:read', 'donations:read']);
      await member('people', ['content:read', 'supporters:read']);
      await member('money', ['content:read', 'donations:read']);
      await member('writer', ['content:read', 'content:write']);
      const quiet = await member('quiet', ['tenant:admin']);
      await invoker.run(useCases.updateResultMails, quiet, {
        closing: true,
        milestone: true,
        month: false,
      });
      const { petition } = await december();
      at(MORNING);
      await run();
      const [event] = events();
      await uow.drain([subscriber()]);
      await subscriber().handle(event!);

      expect(mailer.sent.map((m) => m.to.email).sort()).toEqual([
        'all@example.org',
        'money@example.org',
        'people@example.org',
      ]);
      expect(mailer.sent[0]!.subject).toBe('Probe in december 2026: wat erbij kwam en wegging');
      const people = ['Campagnes', '- Red het bos: 3 handtekeningen (14 in totaal)'];
      const fund = [
        '- Dak erop: € 35 opgehaald met 1 gift (€ 50 in totaal)',
        '- Dak erop: € 15 is terugbetaald; dat is er al af',
      ];
      const lists = ['', 'Maillijsten', '- nieuws: 2 erbij, 1 weg (nu 2 leden)'];
      const money = [
        '',
        'Giften en lidmaatschappen',
        '- € 60 ontvangen met 2 betalingen',
        '- € 15 is terugbetaald; dat is er al af',
        '- Giften aan campagnes zijn hierin meegeteld',
        '- Vaste giften: 1 begonnen, 0 gestopt (nu 1 actief)',
        '- Lidmaatschappen: 0 begonnen, 1 gestopt (nu 0 actief)',
      ];
      const intro =
        'Dit kwam er in december 2026 op Probe bij en dit ging weg. De totalen zijn van 1 januari 2027.\n\n';
      const button = '\n\nOpen het dashboard: ';
      expect(text('all')).toContain(
        intro + [...people, ...fund, ...lists, ...money].join('\n') + button
      );
      expect(text('people')).toContain(intro + [...people, ...lists].join('\n') + button);
      expect(text('money')).toContain(intro + ['Campagnes', ...fund, ...money].join('\n') + button);
      expect(text('all')).toMatch(/\/admin\/probe\n/);
      expect(text('all')).toContain('/admin/probe/profiel');
      expect(JSON.stringify(event)).not.toContain('@');
      expect(JSON.stringify(event)).toContain(petition);
    });

    it('shows each campaign as bars to who may read its course, the largest five', async () => {
      await member('all', ['content:read', 'supporters:read', 'donations:read']);
      await member('people', ['content:read', 'supporters:read']);
      await member('money', ['content:read', 'donations:read']);
      const fund = await campaign('Dak erop', 'fundraiser');
      for (const [i, when] of [MID, '2026-12-12T10:00:00Z', '2026-12-13T10:00:00Z'].entries())
        await payment(1000 * (i + 1), [['paid', when]], fund);
      for (let i = 0; i < 5; i++) {
        const id = await campaign(`Petitie ${i}`);
        await sign(id);
        await sign(id, '2026-12-20T10:00:00Z');
      }
      at(MORNING);
      await run();
      await uow.drain([subscriber()]);
      const shown = (name: string) =>
        [
          ...mailer.sent
            .find((m) => m.to.email === `${name}@example.org`)!
            .html.matchAll(/font-weight:600">([^<]+)<\/p><p[^>]*>Per dag/g),
        ].map((m) => m[1]);
      expect(shown('money')).toEqual(['Dak erop']);
      expect(shown('people')).toHaveLength(5);
      expect(shown('people')).not.toContain('Dak erop');
      expect(shown('all')).toHaveLength(5);
      expect(shown('all')[0]).toBe('Dak erop');
      expect(text('all')).toContain('- Petitie 4: 2 handtekeningen');
    });

    it('names a refund on its own when nothing came in, in the member’s language', async () => {
      const { actor } = await member('all', ['tenant:admin']);
      await identity.setPreferences(actor.kind === 'operator' ? actor.operatorId : '', {
        uiLocale: 'en',
        timeZone: null,
        dateFormat: 'relative',
      });
      const fund = await campaign('Dak <erop>', 'fundraiser');
      await payment(
        1500,
        [
          ['paid', '2026-11-20T10:00:00Z'],
          ['refunded', MID],
        ],
        fund
      );
      at(MORNING);
      await run();
      await uow.drain([subscriber()]);
      expect(mailer.sent[0]!.subject).toBe('Probe in December 2026: what came in and went');
      expect(text('all')).toContain(
        [
          'Campaigns',
          '- Dak <erop>: €15 refunded',
          '',
          'Gifts and memberships',
          '- €15 refunded',
          '- Gifts to campaigns are included here',
          '',
          'Open the dashboard: ',
        ].join('\n')
      );
      expect(mailer.sent[0]!.html).toContain('<li>Dak &lt;erop&gt;: €15 refunded</li>');
      expect(mailer.sent[0]!.html).toContain('Campaigns</h2>');
    });
  });
});

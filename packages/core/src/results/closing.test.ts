// The closing report in memory: when it is made, that it is made once per closing, that
// its figures are those of `campaign.result.get`, and who gets it in which words. That Postgres
// lets one of two workers through, and RLS on the table, is packages/db/src/results/results.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { systemPrincipal, type Capability, type Principal } from '../principal.js';
import { operatorPrincipal } from '../operators/authenticate.js';
import { SupporterEvent } from '../supporters/events.js';
import { ingest } from '../supporters/service.js';
import {
  FakeClock,
  MemoryIdentityStore,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  expectCode,
  probeTenant,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import {
  CAMPAIGN_CLOSING_REPORTED,
  ClosingReport,
  closingMailSubscriber,
  reportClosings,
} from './closing.js';
import { renderClosingMail } from './closing-mail.js';

const admin = systemPrincipal(TENANT, 'test');

describe('the closing report', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let identity: MemoryIdentityStore;
  let invoker: Invoker;
  let mailer: MemoryMailer;
  let campaignId: string;
  let n: number;

  // 10 December, noon in Amsterdam (the zone of a site that chose none).
  beforeEach(async () => {
    n = 0;
    clock = new FakeClock(new Date('2026-12-10T11:00:00Z'));
    uow = new MemoryUnitOfWork({ clock });
    identity = new MemoryIdentityStore(
      uow.store,
      new MemoryTenants([probeTenant(TENANT)]),
      clock,
      uow.ids
    );
    invoker = new Invoker(buildRegistry(), uow);
    mailer = new MemoryMailer();
    campaignId = await campaign('red-het-bos');
  });

  const campaign = async (slug: string) => {
    const { item } = await invoker.run(useCases.createItem, admin, {
      slug,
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
      startingCount: 10,
      goal: { target: 100, milestones: [20] },
    });
    return id;
  };
  const sign = (at: string, count = 1) =>
    uow.run(admin, async (ctx) => {
      for (let i = 0; i < count; i++) {
        const ref = `01930000-0000-7000-8000-0000000000${(0x10 + n).toString(16)}`;
        await ingest(
          ctx,
          SupporterEvent.parse({
            schema: 'wings.supporter-event.v1',
            id: `closing-${ref}`,
            type: 'petition.signed',
            email: `signer-${n++}@example.org`,
            occurred_at: at,
            source: 'mycel',
            source_site: 'urn:mycel:test',
            source_ref: `submission:${ref}`,
            props: { campaign_id: campaignId },
          })
        );
      }
    });
  /** Put the participation window and state on the stored campaign, written at `now`. */
  const participation = (
    state: 'open' | 'closed',
    closesAt: string | null = null,
    id = campaignId
  ) =>
    uow.run(admin, async (ctx) => {
      const c = (await ctx.campaigns.get(id))!;
      await ctx.campaigns.update(
        {
          ...c,
          participation: { state, opensAt: null, closesAt },
          updatedAt: ctx.clock.now().toISOString(),
        },
        c.updatedAt
      );
    });
  const at = (iso: string) => {
    clock.current = new Date(iso);
  };
  const run = (principal: Principal = admin) => uow.run(principal, reportClosings);
  const reports = () =>
    uow.store.outbox
      .filter((e) => e.type === CAMPAIGN_CLOSING_REPORTED)
      .map((e) => ClosingReport.parse(e.props));
  const deps = () => ({
    mailer,
    signer: uow.signer,
    clock,
    tenants: new MemoryTenants([probeTenant(TENANT)]),
    uow,
    from: { email: 'noreply@example.org' },
    platform: uow.platform,
    preferencesOf: (id: string) => identity.preferencesOf(id),
  });
  const deliver = () => uow.drain([closingMailSubscriber(deps())]);
  const member = async (email: string, capabilities: Capability[]) => {
    await invoker.run(useCases.inviteMember, admin, { email, capabilities });
    const operator = (await identity.login({
      issuer: 'https://idp.example',
      subject: `sub-${email}`,
      email,
      emailVerified: true,
      name: null,
    }))!;
    return (await operatorPrincipal(identity, { operatorId: operator.id }, TENANT))!;
  };
  const sentTo = () => mailer.sent.map((m) => m.to.email).sort();

  it('waits for the morning after the closing, and is made once', async () => {
    await sign('2026-12-09T10:00:00Z');
    expect(await run(), 'still open').toBe(0);
    await participation('closed');
    expect(await run(), 'the same day').toBe(0);
    at('2026-12-11T06:59:00Z');
    expect(await run(), 'before eight in Amsterdam').toBe(0);
    at('2026-12-11T07:00:00Z');
    expect(await run()).toBe(1);
    expect(await run(), 'the next hour').toBe(0);
    expect(reports()).toHaveLength(1);
    expect(reports()[0]).toMatchObject({ title: { nl: 'Red het bos' }, day: '2026-12-11' });
  });

  it('states the figures of campaign.result.get', async () => {
    await sign('2026-12-08T10:00:00Z', 2);
    await sign('2026-12-09T10:00:00Z', 17);
    await participation('closed');
    at('2026-12-11T08:00:00Z');
    await run();
    const { result } = reports()[0]!;
    expect(result).toEqual(await invoker.run(useCases.getCampaignResult, admin, { campaignId }));
    expect(result).toMatchObject({ participants: 29, goalPercent: 29, phase: 'closed' });
  });

  it('counts from the end of the window, not from a later edit', async () => {
    await sign('2026-12-09T10:00:00Z');
    await participation('open', '2026-12-10T23:30:00Z'); // half past midnight on the 11th
    at('2026-12-11T09:00:00Z');
    expect(await run(), 'closed today, in Amsterdam').toBe(0);
    at('2026-12-12T09:00:00Z');
    await participation('open', '2026-12-10T23:30:00Z'); // another write, this morning
    expect(await run()).toBe(1);
  });

  it('reports again after the campaign took part again, and not for a slip the same day', async () => {
    await sign('2026-12-09T10:00:00Z');
    await participation('closed');
    await participation('open');
    at('2026-12-11T09:00:00Z');
    expect(await run(), 'reopened the same day').toBe(0);
    await participation('closed');
    at('2026-12-12T09:00:00Z');
    expect(await run()).toBe(1);
    await participation('open');
    expect(await run()).toBe(0);
    await participation('closed');
    at('2026-12-13T09:00:00Z');
    expect(await run()).toBe(1);
  });

  it('stays silent about old, empty and suspended ones, also later', async () => {
    const empty = await campaign('leeg');
    await participation('closed', null, empty);
    await sign('2026-12-09T10:00:00Z');
    await participation('closed');
    at('2026-12-11T09:00:00Z');
    expect(await run({ ...admin, tenantStatus: 'suspended' })).toBe(0);
    at('2026-12-18T12:00:00Z');
    expect(await run(), 'eight days after').toBe(0);
    at('2026-12-19T09:00:00Z');
    expect(await run()).toBe(0);
    expect(uow.store.for(TENANT).resultMails.size).toBe(2);
  });

  it('mails each member with the right to read it, the course only with the right to its source', async () => {
    const full = await member('admin@example.org', ['tenant:admin']);
    await member('writer@example.org', ['content:read', 'content:write']);
    await member('media@example.org', ['media:read']);
    const quiet = await member('quiet@example.org', ['content:read']);
    await invoker.run(useCases.inviteMember, admin, {
      email: 'pending@example.org',
      capabilities: ['content:read'],
    });
    await invoker.run(useCases.updateResultMails, quiet, {
      closing: false,
      milestone: true,
      month: true,
    });
    await identity.setPreferences(full.actor.kind === 'operator' ? full.actor.operatorId : '', {
      uiLocale: 'en',
      timeZone: null,
      dateFormat: 'relative',
    });
    await sign('2026-12-08T10:00:00Z', 2);
    await sign('2026-12-09T10:00:00Z', 17);
    await participation('closed');
    at('2026-12-11T09:00:00Z');
    await run();
    const [event] = uow.store.outbox.filter((e) => e.type === CAMPAIGN_CLOSING_REPORTED);
    await deliver();

    expect(sentTo()).toEqual(['admin@example.org', 'writer@example.org']);
    const text = (email: string) => mailer.sent.find((m) => m.to.email === email)!.text;
    const origin = new URL(uow.platform.platformOrigin).origin;
    expect(mailer.sent[0]?.stream).toBe('transactional');
    expect(text('admin@example.org')).toContain('29 signatures\n- 29% of the goal of 100');
    expect(text('admin@example.org')).toContain('From December 8, 2026 to December 9, 2026');
    expect(text('admin@example.org')).toContain('Best day: 17 on December 9, 2026');
    expect(text('admin@example.org')).toContain(
      `${origin}/admin/probe/campaigns/${campaignId}/result`
    );
    expect(text('writer@example.org')).toContain('29 handtekeningen');
    expect(text('writer@example.org')).toContain('de stand op 11 december 2026');
    expect(text('writer@example.org')).toContain(`${origin}/admin/probe/profiel`);
    expect(text('writer@example.org')).not.toMatch(/Beste dag|tot en met/);
    const html = (email: string) => mailer.sent.find((m) => m.to.email === email)!.html;
    expect(html('admin@example.org')).toContain('Per day. The tallest bar is 17.');
    expect(html('writer@example.org')).not.toMatch(/staaf|bgcolor/);

    // The outbox delivers it again: every intent is sent, so nothing more goes out.
    await closingMailSubscriber(deps()).handle(event!);
    expect(mailer.sent).toHaveLength(2);
    expect(JSON.stringify(event)).not.toContain('@');
  });

  it('lets a member choose for themselves only', async () => {
    const one = await member('one@example.org', ['content:read']);
    const two = await member('two@example.org', ['content:read']);
    const read = (by: Principal) => invoker.run(useCases.getResultMails, by, {});
    expect(await read(one)).toEqual({ closing: true, milestone: true, month: true });
    await invoker.run(useCases.updateResultMails, one, {
      closing: false,
      milestone: true,
      month: true,
    });
    expect(await read(one)).toEqual({ closing: false, milestone: true, month: true });
    expect(await read(two)).toEqual({ closing: true, milestone: true, month: true });
    await expectCode(read(admin), 'forbidden');
  });
});

describe('the closing mail of a fundraiser', () => {
  const steps = [
    {
      from: '2026-11-02',
      until: '2026-11-08',
      participants: 3,
      money: { net: 12_550, returned: 0, currency: 'EUR' },
    },
    {
      from: '2026-11-09',
      until: '2026-11-15',
      participants: 1,
      money: { net: -500, returned: 1_500, currency: 'EUR' },
    },
  ];
  const mail = (
    locale: string,
    title: Record<string, string> = { nl: 'Dak <erop>' },
    period = { from: '2026-11-02', until: '2026-11-15' }
  ) =>
    renderClosingMail({
      report: ClosingReport.parse({
        title,
        day: '2026-11-20',
        timeZone: 'Europe/Amsterdam',
        result: {
          campaignId: '01930000-0000-7000-8000-000000000001',
          kind: 'fundraiser',
          landingItemId: '01930000-0000-7000-8000-000000000002',
          phase: 'closed',
          participants: 4,
          raised: { amount: 12_050, currency: 'EUR' },
          goal: { target: 50_000, milestones: [] },
          goalPercent: 24,
          shownTarget: 50_000,
          course: {
            ...period,
            timeZone: 'Europe/Amsterdam',
            step: 'week',
            participants: 4,
            money: { net: 12_050, returned: 1_500, currency: 'EUR' },
            steps,
            undated: 0,
          },
        },
      }),
      locale,
      defaultLocale: 'nl',
      tenantName: 'Probe',
      resultUrl: 'https://mycel.test/r',
      settingsUrl: 'https://mycel.test/s',
      from: { email: 'noreply@example.org' },
      to: 'a@example.org',
    });

  it('speaks of money, with what went back, and escapes the title', () => {
    const { text, html, subject } = mail('nl');
    const plain = text.replace(/\u00a0/g, ' ');
    expect(subject).toBe('Eindstand: Dak <erop>');
    expect(html).toContain('Dak &lt;erop&gt;');
    expect(plain).toContain('€ 120,50 opgehaald met 4 giften');
    expect(plain).toContain('24% van het doel van € 500');
    expect(plain).toContain('€ 15 is terugbetaald');
    expect(plain).toMatch(/Beste week: € 125,50 in 2.*8 november 2026/);
  });

  it('shows the weeks as bars under the figures, the refund under the line', () => {
    const { html, text } = mail('nl');
    expect(html.indexOf('Beste week')).toBeLessThan(html.indexOf('Per week. De hoogste staaf'));
    expect(html.match(/<td height="\d+" bgcolor/g)).toHaveLength(2);
    expect(text).not.toContain('staaf');
  });

  it('names one day when everything came in on it', () => {
    const { text } = mail('nl', { nl: 'Dak' }, { from: '2026-11-02', until: '2026-11-02' });
    expect(text).toContain('- Binnengekomen op 2 november 2026');
    expect(text).not.toContain('tot en met');
  });

  it('falls back to another language of the title, and to words without one', () => {
    expect(mail('en').subject).toBe('Final result: Dak <erop>');
    expect(mail('en', {}).subject).toBe('Final result: your campaign');
  });
});

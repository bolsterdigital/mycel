// Measurement: the tenant opt-in, the pageview decision and what is never sent. The setting is an
// administrator's, per tenant and versioned; the public read returns the identifier alone; the
// pageview decision refuses everything the privacy contract names; an accepted signup on a
// measuring site leaves nothing for the counter (ADR 044 rule 3).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Invoker } from '../invoke.js';
import { anonymousPrincipal, systemPrincipal } from '../principal.js';
import { MemoryUnitOfWork } from '../testing/memory.js';
import {
  FakeClock,
  TENANT,
  hostedPlatform,
  principal,
  probeForm,
  probeTenant,
  solveProof,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { issueProofChallenge } from '../forms/proof.js';
import { signConfirmToken } from '../mailing/confirmation.js';
import { PlausibleDomain } from './model.js';
import { isSafeSlug, pageviewDecision, type PageviewRequest } from './eligibility.js';

const OTHER = '01900000-0000-7000-8000-00000000bb12';

function setup() {
  const uow = new MemoryUnitOfWork({ platform: hostedPlatform });
  uow.store.addPlatformHostname(probeTenant(TENANT), hostedPlatform.domain);
  return { uow, invoker: new Invoker(buildRegistry(), uow) };
}

/** A custom domain of `tenantId`; verified unless `verifiedAt` is null. */
async function ownDomain(
  uow: MemoryUnitOfWork,
  tenantId: string,
  hostname: string,
  verifiedAt: Date | null = new Date()
) {
  await uow.run(systemPrincipal(tenantId, 'test'), (ctx) =>
    ctx.hostnames.insert({
      hostname,
      kind: 'custom',
      verificationToken: 'token',
      verifiedAt,
      createdAt: new Date(),
    })
  );
}

describe('analytics settings', () => {
  it('is off by default, set and cleared by an administrator, and versioned', async () => {
    const { invoker } = setup();
    const admin = principal();
    expect(await invoker.run(useCases.getAnalyticsSettings, admin, {})).toEqual({
      version: 0,
      value: { plausibleDomain: null, arrivals: false },
      counting: false,
      primaryHostname: 'probe.mycel.site',
      hostnameMismatch: false,
    });
    expect(
      await invoker.run(useCases.updateAnalyticsSettings, admin, {
        baseVersion: 0,
        settings: { plausibleDomain: ' Probe.Mycel.Site ', arrivals: false },
      })
    ).toEqual({ version: 1, value: { plausibleDomain: 'probe.mycel.site', arrivals: false } });
    await expect(
      invoker.run(useCases.updateAnalyticsSettings, admin, {
        baseVersion: 0,
        settings: { plausibleDomain: 'www.probe.mycel.site', arrivals: false },
      })
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(
      await invoker.run(
        useCases.getAnalyticsTracker,
        anonymousPrincipal(TENANT, ['content:read']),
        {}
      )
    ).toEqual({ plausibleDomain: 'probe.mycel.site', arrivals: false });
    await invoker.run(useCases.updateAnalyticsSettings, admin, {
      baseVersion: 1,
      settings: { plausibleDomain: null, arrivals: false },
    });
    expect(
      await invoker.run(
        useCases.getAnalyticsTracker,
        anonymousPrincipal(TENANT, ['content:read']),
        {}
      )
    ).toEqual({ plausibleDomain: null, arrivals: false });
  });

  it('tells the public site to report arrivals only while it counts', async () => {
    const { invoker } = setup();
    const tracker = async (baseVersion: number, plausibleDomain: string | null) => {
      await invoker.run(useCases.updateAnalyticsSettings, principal(), {
        baseVersion,
        settings: { plausibleDomain, arrivals: true },
      });
      return invoker.run(
        useCases.getAnalyticsTracker,
        anonymousPrincipal(TENANT, ['content:read']),
        {}
      );
    };
    const domain = 'probe.mycel.site';
    expect(await tracker(0, domain)).toEqual({ plausibleDomain: domain, arrivals: true });
    expect(await tracker(1, null)).toEqual({ plausibleDomain: null, arrivals: false });
  });

  it('counts under an own domain that is not the primary one, and shows the mismatch', async () => {
    const { uow, invoker } = setup();
    const admin = principal();
    await ownDomain(uow, TENANT, 'old-campaign.example');
    await invoker.run(useCases.updateAnalyticsSettings, admin, {
      baseVersion: 0,
      settings: { plausibleDomain: 'old-campaign.example', arrivals: false },
    });
    expect(await invoker.run(useCases.getAnalyticsSettings, admin, {})).toMatchObject({
      value: { plausibleDomain: 'old-campaign.example' },
      counting: true,
      primaryHostname: 'probe.mycel.site',
      hostnameMismatch: true,
    });
    await invoker.run(useCases.updateAnalyticsSettings, admin, {
      baseVersion: 1,
      settings: { plausibleDomain: 'www.probe.mycel.site', arrivals: false },
    });
    expect(await invoker.run(useCases.getAnalyticsSettings, admin, {})).toMatchObject({
      counting: true,
      hostnameMismatch: false,
    });
  });

  it('refuses a name that is not a verified hostname of this site, and names no owner', async () => {
    const { uow, invoker } = setup();
    uow.store.addPlatformHostname({ ...probeTenant(OTHER), slug: 'other' }, hostedPlatform.domain);
    await ownDomain(uow, OTHER, 'victim.example');
    await ownDomain(uow, TENANT, 'pending.example', null);
    const refusals = [];
    for (const plausibleDomain of [
      'victim.example', // Another tenant's verified domain.
      'www.victim.example',
      'other.mycel.site', // Another tenant's platform hostname.
      'mycel.site', // The platform's own domain.
      'sub.probe.mycel.site', // Below an own hostname is not that hostname.
      'pending.example', // This tenant's own, not verified yet.
      'nobody.example', // A name no site holds.
    ]) {
      const refusal = await invoker
        .run(useCases.updateAnalyticsSettings, principal(), {
          baseVersion: 0,
          settings: { plausibleDomain, arrivals: false },
        })
        .catch((e: unknown) => e);
      expect(refusal, plausibleDomain).toMatchObject({
        code: 'invalid_input',
        issues: [{ path: 'settings.plausibleDomain', message: 'analytics.domain.not-own' }],
      });
      refusals.push(String(refusal));
    }
    // One answer for a taken and a free name: the refusal is no directory of other sites.
    expect(new Set(refusals).size).toBe(1);
    expect(await invoker.run(useCases.getAnalyticsSettings, principal(), {})).toMatchObject({
      version: 0,
      value: { plausibleDomain: null, arrivals: false },
    });
  });

  it('stops counting when the domain is removed or loses its verification, and keeps the setting', async () => {
    const { uow, invoker } = setup();
    const admin = principal();
    const visitor = anonymousPrincipal(TENANT, ['content:read']);
    const state = async () => ({
      counted: (await invoker.run(useCases.getAnalyticsTracker, visitor, {})).plausibleDomain,
      setting: await invoker.run(useCases.getAnalyticsSettings, admin, {}),
    });
    await ownDomain(uow, TENANT, 'campaign.example');
    await invoker.run(useCases.updateAnalyticsSettings, admin, {
      baseVersion: 0,
      settings: { plausibleDomain: 'www.campaign.example', arrivals: false },
    });
    expect(await state()).toMatchObject({
      counted: 'www.campaign.example',
      setting: { counting: true },
    });
    const stopped = {
      counted: null,
      setting: {
        version: 1,
        value: { plausibleDomain: 'www.campaign.example' },
        counting: false,
        hostnameMismatch: true,
      },
    };
    const system = systemPrincipal(TENANT, 'test');
    await uow.run(system, (ctx) => ctx.hostnames.setVerified('campaign.example', null));
    expect(await state()).toMatchObject(stopped);
    await uow.run(system, (ctx) => ctx.hostnames.setVerified('campaign.example', new Date()));
    expect(await state()).toMatchObject({ counted: 'www.campaign.example' });
    await invoker.run(useCases.removeHostname, admin, { hostname: 'campaign.example' });
    // Also when another tenant holds the domain from here on.
    await ownDomain(uow, OTHER, 'campaign.example');
    expect(await state()).toMatchObject(stopped);
    await invoker.run(useCases.updateAnalyticsSettings, admin, {
      baseVersion: 1,
      settings: { plausibleDomain: null, arrivals: false },
    });
    expect((await state()).setting).toMatchObject({ counting: false, hostnameMismatch: false });
  });

  it('refuses identifiers that could be read as a place to fetch from', async () => {
    const { invoker } = setup();
    for (const plausibleDomain of [
      'https://example.org',
      'example.org:8080',
      'example.org/path',
      'example.org?x=1',
      'example.org#x',
      'exa mple.org',
      'user@example.org',
      'localhost',
      '-example.org',
      'example-.org',
      'example..org',
      '',
      `${'a'.repeat(64)}.org`,
      `${'a.'.repeat(127)}org`,
    ]) {
      expect(PlausibleDomain.safeParse(plausibleDomain).success, plausibleDomain).toBe(false);
      await expect(
        invoker.run(useCases.updateAnalyticsSettings, principal(), {
          baseVersion: 0,
          settings: { plausibleDomain, arrivals: false },
        }),
        plausibleDomain
      ).rejects.toMatchObject({ code: 'invalid_input' });
    }
    await expect(
      invoker.run(useCases.updateAnalyticsSettings, principal(), {
        baseVersion: 0,
        settings: {
          plausibleDomain: 'example.org',
          script: 'https://evil.example/x.js',
          arrivals: false,
        } as never,
      })
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('is an administrator decision: editors and keys without tenant:admin are refused', async () => {
    const { invoker } = setup();
    for (const capabilities of [
      ['content:read', 'content:write', 'content:publish'],
      ['forms:read', 'supporters:read'],
    ] as const) {
      const p = principal({ capabilities: [...capabilities] });
      await expect(invoker.run(useCases.getAnalyticsSettings, p, {})).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(
        invoker.run(useCases.updateAnalyticsSettings, p, {
          baseVersion: 0,
          settings: { plausibleDomain: 'example.org', arrivals: false },
        })
      ).rejects.toMatchObject({ code: 'forbidden' });
    }
    const key = principal({
      actor: { kind: 'api-key', keyId: 'key-1' },
      capabilities: ['tenant:admin'],
    });
    await expect(
      invoker.run(useCases.updateAnalyticsSettings, key, {
        baseVersion: 0,
        settings: { plausibleDomain: 'probe.mycel.site', arrivals: false },
      })
    ).resolves.toMatchObject({ version: 1 });
  });

  it('keeps tenants apart and records who changed the setting', async () => {
    const { uow, invoker } = setup();
    await invoker.run(useCases.updateAnalyticsSettings, principal(), {
      baseVersion: 0,
      settings: { plausibleDomain: 'probe.mycel.site', arrivals: false },
    });
    expect(
      await invoker.run(
        useCases.getAnalyticsTracker,
        anonymousPrincipal(OTHER, ['content:read']),
        {}
      )
    ).toEqual({ plausibleDomain: null, arrivals: false });
    expect(
      await invoker.run(useCases.getAnalyticsSettings, principal({ tenantId: OTHER }), {})
    ).toMatchObject({ version: 0, value: { plausibleDomain: null } });
    const rows = uow.store
      .for(TENANT)
      .audit.filter((r) => r.operation === 'analytics.settings.update');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ result: 'ok', actorKind: 'system' });
    expect(uow.store.for(OTHER).audit).toHaveLength(0);
  });

  it('lets a suspended tenant read but not change the setting', async () => {
    const { invoker } = setup();
    await invoker.run(useCases.updateAnalyticsSettings, principal(), {
      baseVersion: 0,
      settings: { plausibleDomain: 'probe.mycel.site', arrivals: false },
    });
    const suspended = principal({ tenantStatus: 'suspended' });
    await expect(
      invoker.run(useCases.updateAnalyticsSettings, suspended, {
        baseVersion: 1,
        settings: { plausibleDomain: null, arrivals: false },
      })
    ).rejects.toMatchObject({ code: 'suspended' });
    expect(await invoker.run(useCases.getAnalyticsSettings, suspended, {})).toMatchObject({
      value: { plausibleDomain: 'probe.mycel.site' },
    });
  });
});

describe('a signup on a site that measures', () => {
  const FORM = '01900000-0000-7000-8000-00000000f000';
  afterEach(() => vi.unstubAllGlobals());

  // The outbox is the only way out of a use case, so its exact list of types is the proof: the
  // subscribers of these events are the supporter log and the mails, never a counter.
  it('publishes no intent and makes no request, when accepted nor when confirmed', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const clock = new FakeClock();
    const uow = new MemoryUnitOfWork({ clock, platform: hostedPlatform });
    uow.store.addPlatformHostname(probeTenant(TENANT), hostedPlatform.domain);
    const invoker = new Invoker(buildRegistry(), uow);
    const system = systemPrincipal(TENANT, 'test');
    await uow.run(system, (ctx) => ctx.forms.insert(probeForm(FORM)));
    await invoker.run(useCases.updateAnalyticsSettings, principal(), {
      baseVersion: 0,
      settings: { plausibleDomain: 'probe.mycel.site', arrivals: false },
    });
    const reader = anonymousPrincipal(TENANT, ['content:read', 'forms:read']);
    const visitor = anonymousPrincipal(TENANT, ['forms:write'], 'ip-1');
    // The site does count: the pageview script would be on the page of this form.
    expect(await invoker.run(useCases.getAnalyticsTracker, reader, {})).toEqual({
      plausibleDomain: 'probe.mycel.site',
      arrivals: false,
    });
    const { form, startedToken } = await invoker.run(useCases.getForm, reader, { id: FORM });
    expect(form.kind).toBe('signup');
    const challenge = await uow.run(system, (ctx) =>
      issueProofChallenge(ctx.signer, FORM, clock.now(), 20)
    );
    clock.advance(4000);
    uow.store.outbox.length = 0;
    const result = await invoker.run(useCases.submitForm, visitor, {
      formId: FORM,
      values: { email: 'ada@example.org', consent: true },
      locale: 'nl',
      pageUrl: 'https://probe.mycel.site/aanmelden',
      spam: { startedToken, honeypot: '', proof: await solveProof(challenge) },
    });
    if (result.status !== 'accepted') throw new Error(result.status);
    expect(uow.store.outbox.map((event) => event.type)).toEqual(['newsletter.subscribed']);

    uow.store.outbox.length = 0;
    const token = await signConfirmToken(
      uow.signer,
      { tenantId: TENANT, submissionId: result.submissionId, list: 'newsletter' },
      clock.now()
    );
    await invoker.run(useCases.confirmSubscription, visitor, { token });
    expect(uow.store.outbox.map((event) => event.type)).toEqual(['consent.given']);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('pageview decision', () => {
  const page: PageviewRequest = {
    method: 'GET',
    status: 200,
    contentType: 'text/html; charset=utf-8',
    pathname: '/en/articles/hello',
    search: '',
    representation: 'published',
    published: {
      type: 'article',
      slug: 'hello',
      access: 'public',
      locale: 'en',
      defaultLocale: 'nl',
    },
  };

  it('counts a published public page under its canonical, queryless path', () => {
    expect(pageviewDecision(page)).toEqual({
      eligible: true,
      path: '/en/articles/hello',
      aggregated: false,
    });
    expect(
      pageviewDecision({
        ...page,
        pathname: '/probe/articles/hello',
        search: '?utm_source=x',
        published: { ...page.published!, locale: 'nl' },
      })
    ).toEqual({ eligible: true, path: '/articles/hello', aggregated: false });
    expect(
      pageviewDecision({
        ...page,
        published: { ...page.published!, type: 'page', slug: 'index', locale: 'nl' },
      })
    ).toMatchObject({ eligible: true, path: '/' });
    expect(pageviewDecision({ ...page, contentType: null })).toMatchObject({ eligible: true });
  });

  it('refuses everything that is not a successful GET of published public HTML', () => {
    const refused = (change: Partial<PageviewRequest>) => pageviewDecision({ ...page, ...change });
    expect(refused({ method: 'POST' })).toEqual({ eligible: false, reason: 'method' });
    expect(refused({ method: 'HEAD' })).toEqual({ eligible: false, reason: 'method' });
    for (const status of [201, 204, 301, 303, 304, 404, 410, 500])
      expect(refused({ status })).toEqual({ eligible: false, reason: 'status' });
    for (const contentType of [
      'application/json',
      'text/markdown',
      'application/rss+xml',
      'image/webp',
    ])
      expect(refused({ contentType })).toEqual({ eligible: false, reason: 'not-html' });
    for (const representation of [
      'admin',
      'reader',
      'callback',
      'preview',
      'media',
      'api',
      'internal',
      'form-action',
      'error',
      'redirect',
      'other',
    ] as const)
      expect(refused({ representation }), representation).toEqual({
        eligible: false,
        reason: 'representation',
      });
    expect(refused({ published: null })).toEqual({ eligible: false, reason: 'representation' });
    expect(refused({ published: { ...page.published!, access: 'restricted' } })).toEqual({
      eligible: false,
      reason: 'restricted',
    });
  });

  it('refuses confirm routes and any token in the query, whatever the representation says', () => {
    for (const pathname of ['/confirm', '/probe/confirm/abc', '/en/Confirm', '/%63onfirm/x'])
      expect(pageviewDecision({ ...page, pathname }), pathname).toEqual({
        eligible: false,
        reason: 'confirm',
      });
    expect(pageviewDecision({ ...page, pathname: '/%E0%A4%A' })).toEqual({
      eligible: false,
      reason: 'malformed-path',
    });
    for (const search of [
      '?token=abc',
      'token',
      '?a=1&token=',
      '?a=1;Token=x',
      '?access_token=x',
      '?%74oken=x',
      '?TOKEN=1',
    ])
      expect(pageviewDecision({ ...page, search }), search).toEqual({
        eligible: false,
        reason: 'token',
      });
    expect(pageviewDecision({ ...page, search: '?a=%E0%A4%A' })).toEqual({
      eligible: true,
      path: '/en/articles/hello',
      aggregated: false,
    });
    expect(pageviewDecision({ ...page, search: '?%E0%A4%A=1' })).toEqual({
      eligible: false,
      reason: 'malformed-query',
    });
  });

  it('counts a slug shaped like a personal or secret identifier under its content type', () => {
    for (const slug of [
      '0193b0a2-5f1e-7a00-8000-0000000000aa',
      '0193b0a25f1e7a0080000000000000aa',
      'call-0612345678',
      'reset-a8f3k2l9q0w7e6r5t4y3',
    ]) {
      expect(isSafeSlug(slug), slug).toBe(false);
      expect(pageviewDecision({ ...page, published: { ...page.published!, slug } })).toEqual({
        eligible: true,
        path: '/en/articles/-',
        aggregated: true,
      });
    }
    expect(
      pageviewDecision({
        ...page,
        published: { ...page.published!, type: 'page', slug: 'jan@example.org', locale: 'nl' },
      })
    ).toEqual({ eligible: true, path: '/-', aggregated: true });
    for (const slug of ['2026-11-18-nieuws', 'over-ons', 'a', 'verkiezingen-2027'])
      expect(isSafeSlug(slug), slug).toBe(true);
  });
});

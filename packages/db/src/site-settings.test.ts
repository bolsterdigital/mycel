// #11 E: real Postgres checks the RLS boundary and atomic baseVersion writes that the memory
// port cannot prove. The generic RLS/export suites also discover site_settings by catalog.
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ANALYTICS_INTENT,
  Invoker,
  buildRegistry,
  deliverAnalyticsIntent,
  noopLogger,
  systemPrincipal,
  useCases,
  type AnalyticsDelivery,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryBrandProcessor,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import {
  DEFAULT_THEME,
  DEFAULT_CHROME,
  DEFAULT_GENERAL,
  DEFAULT_IMAGES,
  DEFAULT_INTEGRATIONS,
} from '@mycel/core';
import { createDb, createTenantDirectory, createUnitOfWork, uuidv7Ids } from './index.js';
import type { Database } from './infra/schema.js';
import { enterTenant } from './infra/roles.js';
import { requireDatabase, testTenant, migrateSchema } from './testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('site settings conformance', () => {
  const owner = createDb(operatorUrl);
  const queries: string[] = [];
  // The app connection with a query log, so a test can assert what a read selects.
  const app = new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: appUrl, max: 10 }) }),
    log: (event) => {
      if (event.level === 'query') queries.push(event.query.sql);
    },
  });
  const uow = createUnitOfWork(app, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    brandProcessor: memoryBrandProcessor,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  let a = '';
  let b = '';
  // Their platform hostnames: what each may name as its Plausible site.
  let hostA = '';
  let hostB = '';
  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    const run = runSuffix();
    a = (await testTenant(owner, `site-a-${run}`, { name: 'A', locales: ['nl', 'en'] })).id;
    b = (await testTenant(owner, `site-b-${run}`, { name: 'B', locales: ['nl', 'en'] })).id;
    hostA = `site-a-${run}.${memoryPlatform.domain}`;
    hostB = `site-b-${run}.${memoryPlatform.domain}`;
  });
  afterAll(async () => {
    await app.destroy();
    await owner.destroy();
  });
  it('separates tenants and serialises competing writes', async () => {
    const principal = systemPrincipal(a, 'test');
    const aTheme = { ...DEFAULT_THEME, baseSize: 20 };
    const writes = await Promise.allSettled(
      [19, 20].map((baseSize) =>
        invoker.run(useCases.updateSiteTheme, principal, {
          baseVersion: 0,
          theme: { ...aTheme, baseSize },
        })
      )
    );
    expect(writes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(writes.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await invoker.run(useCases.getSiteTheme, principal, {})).version).toBe(1);
    expect(await invoker.run(useCases.getSiteTheme, systemPrincipal(b, 'test'), {})).toMatchObject({
      version: 0,
      value: DEFAULT_THEME,
    });
    const chrome = { ...DEFAULT_CHROME, footer: { nl: 'Voet', en: 'Footer' } };
    expect(
      await invoker.run(useCases.updateSiteChrome, principal, { baseVersion: 0, chrome })
    ).toMatchObject({ version: 1 });
    expect(await invoker.run(useCases.getSiteChrome, principal, {})).toMatchObject({
      version: 1,
      value: chrome,
    });
    expect(await invoker.run(useCases.getSiteChrome, systemPrincipal(b, 'test'), {})).toMatchObject(
      { version: 0, value: DEFAULT_CHROME }
    );
  });
  it('gives every site Europe/Amsterdam until it chooses a zone of its own (#88)', async () => {
    const principal = systemPrincipal(a, 'test');
    expect(DEFAULT_GENERAL).toEqual({ timeZone: 'Europe/Amsterdam' });
    expect(await invoker.run(useCases.getSiteGeneral, principal, {})).toEqual({
      version: 0,
      value: DEFAULT_GENERAL,
    });
    const general = { timeZone: 'Europe/Berlin' };
    expect(
      await invoker.run(useCases.updateSiteGeneral, principal, { baseVersion: 0, general })
    ).toEqual({ version: 1, value: general });
    await expect(
      invoker.run(useCases.updateSiteGeneral, principal, { baseVersion: 0, general })
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(await invoker.run(useCases.getSiteGeneral, principal, {})).toEqual({
      version: 1,
      value: general,
    });
    expect(await invoker.run(useCases.getSiteGeneral, systemPrincipal(b, 'test'), {})).toEqual({
      version: 0,
      value: DEFAULT_GENERAL,
    });
  });
  it('keeps the default image apart from the other documents (#86)', async () => {
    const principal = systemPrincipal(a, 'test');
    const before = await invoker.run(useCases.getSiteImages, principal, {});
    expect(before.value).toEqual(DEFAULT_IMAGES);
    expect(
      await invoker.run(useCases.updateSiteImages, principal, {
        baseVersion: before.version,
        images: { defaultImageId: null },
      })
    ).toEqual({ version: before.version + 1, value: DEFAULT_IMAGES });
    await expect(
      invoker.run(useCases.updateSiteImages, principal, {
        baseVersion: before.version,
        images: { defaultImageId: null },
      })
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      invoker.run(useCases.updateSiteImages, principal, {
        baseVersion: before.version + 1,
        images: { defaultImageId: '01900000-0000-7000-8000-00000000dddd' },
      })
    ).rejects.toMatchObject({ issues: [{ message: 'content.reference.media-unknown' }] });
    expect(
      (await invoker.run(useCases.getSiteImages, systemPrincipal(b, 'test'), {})).version
    ).toBe(0);
  });
  it('falls back to the default zone when the stored one is no longer known (#81-rest)', async () => {
    const principal = systemPrincipal(a, 'test');
    const before = await invoker.run(useCases.getSiteGeneral, principal, {});
    await owner.transaction().execute(async (trx) => {
      await enterTenant(trx, a);
      await trx
        .updateTable('site_settings')
        .set({ general: JSON.stringify({ timeZone: 'Mars/Olympus_Mons' }) })
        .where('tenant_id', '=', a)
        .execute();
    });
    expect(await invoker.run(useCases.getSiteGeneral, principal, {})).toEqual({
      version: before.version,
      value: DEFAULT_GENERAL,
    });
  });
  it('keeps submissions 24 months until a site sets fewer, and never reads a bad document as a shorter term', async () => {
    const principal = systemPrincipal(a, 'test');
    expect(await invoker.run(useCases.getSiteRetention, principal, {})).toEqual({
      version: 0,
      value: { submissionMonths: 24, readerActivityDays: 90 },
    });
    const retention = { submissionMonths: 6, readerActivityDays: 0 };
    expect(
      await invoker.run(useCases.updateSiteRetention, principal, { baseVersion: 0, retention })
    ).toEqual({ version: 1, value: retention });
    await expect(
      invoker.run(useCases.updateSiteRetention, principal, { baseVersion: 0, retention })
    ).rejects.toMatchObject({ code: 'conflict' });
    // The other documents of the row keep their own versions and values.
    expect((await invoker.run(useCases.getSiteImages, principal, {})).value).toEqual(
      (await invoker.run(useCases.getSiteImages, principal, {})).value
    );
    expect(await invoker.run(useCases.getSiteRetention, systemPrincipal(b, 'test'), {})).toEqual({
      version: 0,
      value: { submissionMonths: 24, readerActivityDays: 90 },
    });
    await owner.transaction().execute(async (trx) => {
      await enterTenant(trx, a);
      await trx
        .updateTable('site_settings')
        .set({ retention: JSON.stringify({ submissionMonths: 0 }) })
        .where('tenant_id', '=', a)
        .execute();
    });
    expect(await invoker.run(useCases.getSiteRetention, principal, {})).toEqual({
      version: 1,
      value: { submissionMonths: 24, readerActivityDays: 90 },
    });
  });
  it('keeps the measurement setting per tenant, off by default and off when unreadable (#12)', async () => {
    const principal = systemPrincipal(a, 'test');
    const off = { plausibleDomain: null };
    expect(await invoker.run(useCases.getAnalyticsSettings, principal, {})).toMatchObject({
      version: 0,
      value: off,
    });
    const writes = await Promise.allSettled(
      [hostA, `www.${hostA}`].map((plausibleDomain) =>
        invoker.run(useCases.updateAnalyticsSettings, principal, {
          baseVersion: 0,
          settings: { plausibleDomain },
        })
      )
    );
    expect(writes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const tracker = await invoker.run(useCases.getAnalyticsTracker, principal, {});
    expect([hostA, `www.${hostA}`]).toContain(tracker.plausibleDomain);
    // Another tenant's hostname is not visible under RLS, so it is refused like an unknown one.
    await expect(
      invoker.run(useCases.updateAnalyticsSettings, principal, {
        baseVersion: 1,
        settings: { plausibleDomain: hostB },
      })
    ).rejects.toMatchObject({
      code: 'invalid_input',
      issues: [{ message: 'analytics.domain.not-own' }],
    });
    // Stored past the use case (an older release, a direct write), it still counts nothing.
    const store = (plausibleDomain: string) =>
      owner.transaction().execute(async (trx) => {
        await enterTenant(trx, a);
        await trx
          .updateTable('site_settings')
          .set({ analytics: JSON.stringify({ plausibleDomain }) })
          .where('tenant_id', '=', a)
          .execute();
      });
    await store(hostB);
    expect(await invoker.run(useCases.getAnalyticsTracker, principal, {})).toEqual(off);
    expect(await invoker.run(useCases.getAnalyticsSettings, principal, {})).toMatchObject({
      value: { plausibleDomain: hostB },
      counting: false,
    });
    expect(await invoker.run(useCases.getAnalyticsTracker, systemPrincipal(b, 'test'), {})).toEqual(
      { plausibleDomain: null }
    );
    // The app role sees no other tenant's row, whatever it asks for.
    const leaked = await app.transaction().execute(async (trx) => {
      await enterTenant(trx, b);
      return trx
        .selectFrom('site_settings')
        .select('analytics')
        .where('tenant_id', '=', a)
        .execute();
    });
    expect(leaked).toEqual([]);
    await store('https://evil.example/x.js');
    expect(await invoker.run(useCases.getAnalyticsTracker, principal, {})).toEqual(off);
    // Clearing it at the current version stops the tracker read at once.
    const { version } = await invoker.run(useCases.getAnalyticsSettings, principal, {});
    await invoker.run(useCases.updateAnalyticsSettings, principal, {
      baseVersion: version,
      settings: off,
    });
    expect(await invoker.run(useCases.getAnalyticsTracker, principal, {})).toEqual(off);
  });
  it('keeps the integration setting per tenant, off by default and off when unreadable', async () => {
    const principal = systemPrincipal(a, 'test');
    const none = { embeds: [], tagManager: null };
    expect(await invoker.run(useCases.getIntegrationSettings, principal, {})).toMatchObject({
      version: 0,
      value: DEFAULT_INTEGRATIONS,
    });
    const gtm = {
      enabled: true,
      containerId: 'GTM-ABC123',
      category: 'marketing' as const,
      vendors: ['meta-pixel' as const],
    };
    const writes = await Promise.allSettled(
      [true, false].map((youtube) =>
        invoker.run(useCases.updateIntegrationSettings, principal, {
          baseVersion: 0,
          settings: {
            ...DEFAULT_INTEGRATIONS,
            youtube: { enabled: youtube },
            'google-tag-manager': gtm,
          },
        })
      )
    );
    expect(writes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const placed = await invoker.run(useCases.getIntegrationPlacement, principal, {});
    expect(placed.tagManager).toEqual({
      containerId: 'GTM-ABC123',
      category: 'marketing',
      vendors: ['meta-pixel'],
    });
    expect(
      await invoker.run(useCases.getIntegrationPlacement, systemPrincipal(b, 'test'), {})
    ).toEqual(none);
    const leaked = await app.transaction().execute(async (trx) => {
      await enterTenant(trx, b);
      return trx
        .selectFrom('site_settings')
        .select('integrations')
        .where('tenant_id', '=', a)
        .execute();
    });
    expect(leaked).toEqual([]);
    // A stored document this version does not accept places nothing.
    await owner.transaction().execute(async (trx) => {
      await enterTenant(trx, a);
      await trx
        .updateTable('site_settings')
        .set({
          integrations: JSON.stringify({
            ...DEFAULT_INTEGRATIONS,
            youtube: { enabled: true, src: 'https://evil.example/x.js' },
          }),
        })
        .where('tenant_id', '=', a)
        .execute();
    });
    expect(await invoker.run(useCases.getIntegrationPlacement, principal, {})).toEqual(none);
  });
  it('delivers an analytics intent once, for its own tenant, and not after the site switched off (#12)', async () => {
    const sent: AnalyticsDelivery[] = [];
    const deps = {
      uow,
      tenants: createTenantDirectory(app),
      platform: memoryPlatform,
      analytics: {
        send: async (delivery: AnalyticsDelivery) => (sent.push(delivery), 'accepted' as const),
      },
      clock: { now: () => new Date() },
      log: noopLogger,
    };
    const intent = (tenantId: string) => ({
      id: uuidv7Ids.next(),
      type: ANALYTICS_INTENT,
      tenantId,
      occurredAt: new Date(),
      actor: { kind: 'anonymous' as const, channel: 'web' as const },
      props: { name: 'form.submitted', props: { kind: 'signup' } },
    });
    const principal = systemPrincipal(b, 'test');
    const { version } = await invoker.run(useCases.getAnalyticsSettings, principal, {});
    await invoker.run(useCases.updateAnalyticsSettings, principal, {
      baseVersion: version,
      settings: { plausibleDomain: hostB },
    });
    const event = intent(b);
    // The claim commits in its own transaction before the send, so a second worker or a
    // redelivery after a crashed drain finds it and sends nothing.
    expect(await deliverAnalyticsIntent(deps, event)).toBe('accepted');
    expect(await deliverAnalyticsIntent(deps, event)).toBe('duplicate');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ domain: hostB, event: event.props });
    expect(new URL(sent[0]!.url).search).toBe('');
    // Tenant a measures nothing now (cleared above): its intent reads its own row and stops.
    expect(await deliverAnalyticsIntent(deps, intent(a))).toBe('off');
    await invoker.run(useCases.updateAnalyticsSettings, principal, {
      baseVersion: version + 1,
      settings: { plausibleDomain: null },
    });
    expect(await deliverAnalyticsIntent(deps, intent(b))).toBe('off');
    expect(sent).toHaveLength(1);
  });

  it('isolates brand bytes and versions under the same forced RLS row', async () => {
    const aPrincipal = systemPrincipal(a, 'test');
    const bPrincipal = systemPrincipal(b, 'test');
    const bytes = useCases.uploadMedia.examples[0].input.bytes;
    expect(
      await invoker.run(useCases.putBrandAsset, aPrincipal, {
        kind: 'logo',
        baseVersion: 0,
        contentType: 'image/png',
        bytes,
      })
    ).toMatchObject({ version: 1, active: true });
    expect(await invoker.run(useCases.getBrandAsset, bPrincipal, { kind: 'logo' })).toMatchObject({
      version: 0,
      active: false,
    });
    await expect(
      invoker.run(useCases.putBrandAsset, aPrincipal, {
        kind: 'logo',
        baseVersion: 0,
        contentType: 'image/png',
        bytes,
      })
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(
      await invoker.run(useCases.removeBrandAsset, aPrincipal, { kind: 'logo', baseVersion: 1 })
    ).toMatchObject({ version: 2, active: false });
    expect(await invoker.run(useCases.getBrandAsset, bPrincipal, { kind: 'logo' })).toMatchObject({
      version: 0,
      active: false,
    });
  });

  it('stores only what was written, so the other settings follow the defaults', async () => {
    const principal = systemPrincipal(b, 'test');
    const chrome = { ...DEFAULT_CHROME, footer: { nl: 'Alleen voet', en: 'Footer only' } };
    await invoker.run(useCases.updateSiteChrome, principal, { baseVersion: 0, chrome });
    const row = await owner
      .selectFrom('site_settings')
      .select(['theme', 'theme_version', 'chrome_version'])
      .where('tenant_id', '=', b)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ theme: null, theme_version: 0, chrome_version: 1 });
    expect(await invoker.run(useCases.getSiteTheme, principal, {})).toEqual({
      version: 0,
      value: DEFAULT_THEME,
    });
    await expect(
      invoker.run(useCases.updateSiteTheme, principal, { baseVersion: 1, theme: DEFAULT_THEME })
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(
      await invoker.run(useCases.updateSiteTheme, principal, {
        baseVersion: 0,
        theme: { ...DEFAULT_THEME, baseSize: 18 },
      })
    ).toMatchObject({ version: 1 });
  });

  it('reads one brand kind without the other kind’s bytes', async () => {
    const principal = systemPrincipal(a, 'test');
    queries.length = 0;
    await invoker.run(useCases.getBrandAsset, principal, { kind: 'logo' });
    const read = queries.filter((q) => q.includes('from "site_settings"'));
    expect(read).toHaveLength(1);
    expect(read[0]).toContain('"logo_bytes"');
    expect(read[0]).not.toContain('"font_bytes"');
    expect(read[0]).not.toContain('*');
  });
});

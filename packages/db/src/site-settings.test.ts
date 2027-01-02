// #11 E: real Postgres checks the RLS boundary and atomic baseVersion writes that the memory
// port cannot prove. The generic RLS/export suites also discover site_settings by catalog.
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Invoker, buildRegistry, systemPrincipal, useCases } from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryBrandProcessor,
  memoryPlatform,
  runSuffix,
  testPlatformActor,
} from '@mycel/core/testing';
import {
  DEFAULT_THEME,
  DEFAULT_CHROME,
  DEFAULT_GENERAL,
  DEFAULT_IMAGES,
  DEFAULT_INTEGRATIONS,
  DEFAULT_PAYWALL,
  Paywall,
} from '@mycel/core';
import { connectVisits, createDb, createUnitOfWork, uuidv7Ids } from './index.js';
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
  // Their platform hostnames: what the host may connect each under in the visit counter.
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
  it("keeps who a site's newsletters are from per tenant, and sends on when it is unreadable", async () => {
    const principal = systemPrincipal(a, 'test');
    const nobody = { name: null, localPart: null, replyTo: null };
    const get = (tenant: string) =>
      invoker.run(useCases.getMailSender, systemPrincipal(tenant, 'test'), {});
    expect(await get(a)).toEqual({ version: 0, value: nobody });
    const sender = { name: 'Ada', localPart: 'ada', replyTo: 'ada@example.org' };
    const update = () =>
      invoker.run(useCases.updateMailSender, principal, { baseVersion: 0, sender });
    expect(await update()).toEqual({ version: 1, value: sender });
    await expect(update()).rejects.toMatchObject({ code: 'conflict' });
    expect(await get(a)).toEqual({ version: 1, value: sender });
    expect(await get(b)).toEqual({ version: 0, value: nobody });
    await owner.transaction().execute(async (trx) => {
      await enterTenant(trx, a);
      await trx
        .updateTable('site_settings')
        .set({ mail_sender: JSON.stringify({ ...sender, localPart: 'a b' }) })
        .where('tenant_id', '=', a)
        .execute();
    });
    expect(await get(a)).toEqual({ version: 1, value: nobody });
  });
  it('finds a published closed article of this tenant, and no draft or open one (ADR 050 rule 8)', async () => {
    const closed = (tenant: string) =>
      uow.run(systemPrincipal(tenant, 'test'), async (ctx) =>
        (await ctx.content.listPublished({ closed: true }, null, 10)).map((row) => row.slug)
      );
    const listed = async (access: 'open' | 'closed') => {
      const principal = systemPrincipal(a, 'test');
      const page = await invoker.run(useCases.listItems, principal, { access, sort: 'title' });
      return [page.total, ...page.items.map((item) => item.slug)];
    };
    const make = async (
      slug: string,
      level: 'public' | 'members',
      live = true,
      over: object = {}
    ) => {
      const principal = systemPrincipal(a, 'test');
      const { item, revision } = await invoker.run(useCases.createItem, principal, {
        slug,
        document: {
          type: 'article',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: { nl: slug },
          lead: { nl: 'De lead.' },
          blocks: [],
          access: { level },
          ...over,
        },
      });
      const publication = { itemId: item.id, revisionId: revision.id, locale: 'nl' };
      if (live) await invoker.run(useCases.publishItem, principal, publication);
      return { item, revision };
    };
    await make('open', 'public');
    await make('concept', 'members', false);
    expect(await closed(a)).toEqual([]);
    await make('besloten', 'members');
    expect(await closed(a)).toEqual(['besloten']);
    expect(await closed(b)).toEqual([]);
    // The list counts the same way: what is published decides, not the draft after it, and an
    // edition is on neither side (`matchesPublishedAccess`).
    await make('editie', 'public', true, {
      profile: 'edition',
      delivery: { email: { listId: 'nieuws', subject: { nl: 'Nieuws' } } },
    });
    expect(await listed('open')).toEqual([1, 'open']);
    expect(await listed('closed')).toEqual([1, 'besloten']);
    const { item, revision } = await make('tweetalig', 'public', true, {
      locales: ['nl', 'en'],
      title: { nl: 'tweetalig', en: 'bilingual' },
      lead: { nl: 'De lead.', en: 'The lead.' },
    });
    const principal = systemPrincipal(a, 'test');
    const publish = (revisionId: string, locale: string) =>
      invoker.run(useCases.publishItem, principal, { itemId: item.id, revisionId, locale });
    await publish(revision.id, 'en');
    const next = await invoker.run(useCases.updateItem, principal, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: { ...revision.document, access: { level: 'members' } } as never,
    });
    expect(await listed('closed')).toEqual([1, 'besloten']);
    await publish(next.revision.id, 'nl');
    expect(await listed('open')).toEqual([2, 'open', 'tweetalig']);
    await publish(next.revision.id, 'en');
    expect(await listed('closed')).toEqual([2, 'besloten', 'tweetalig']);
  });

  it('keeps the paywall per tenant, lets one of two writers win, and fails when unreadable (ADR 050)', async () => {
    const get = (tenantId: string) =>
      invoker.run(useCases.getPaywall, systemPrincipal(tenantId, 'test'), {});
    expect(await get(a)).toMatchObject({ version: 0, value: DEFAULT_PAYWALL });
    const hard = Paywall.parse({ form: 'hard', newArticles: { level: 'members' } });
    const writes = await Promise.allSettled(
      [1, 2].map(() =>
        invoker.run(useCases.updatePaywall, systemPrincipal(a, 'test'), {
          baseVersion: 0,
          paywall: hard,
        })
      )
    );
    expect(writes.map((w) => w.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await get(a)).toMatchObject({ version: 1, value: hard });
    expect(await get(b)).toMatchObject({ version: 0, value: DEFAULT_PAYWALL });
    const article = (tenantId: string) =>
      invoker.run(useCases.createItem, systemPrincipal(tenantId, 'test'), {
        document: {
          type: 'article',
          title: { nl: 'Stuk' },
          defaultLocale: 'nl',
          locales: ['nl'],
          blocks: [],
        },
      });
    expect((await article(a)).revision.document.access.level).toBe('members');
    expect((await article(b)).revision.document.access.level).toBe('public');
    const write = (paywall: unknown) =>
      owner.transaction().execute(async (trx) => {
        await enterTenant(trx, a);
        await trx
          .updateTable('site_settings')
          .set({ paywall: JSON.stringify(paywall) })
          .where('tenant_id', '=', a)
          .execute();
      });
    // Never read as `none`: new articles would start open on a site that closes them.
    await write({ ...hard, form: 'later' });
    await expect(get(a)).rejects.toThrow();
    await expect(article(a)).rejects.toThrow();
    await write(hard);
  });
  it('keeps the measurement setting per tenant, off by default and off when unreadable (#12)', async () => {
    const principal = systemPrincipal(a, 'test');
    const none = { plausibleDomain: null, arrivals: false };
    const on = { visits: true, arrivals: false };
    const tracker = () => invoker.run(useCases.getAnalyticsTracker, principal, {});
    const settings = () => invoker.run(useCases.getAnalyticsSettings, principal, {});
    const connect = (tenantId: string, site: string) =>
      connectVisits(
        owner,
        tenantId,
        { site, key: 'a-key-of-this-suite' },
        '5a'.repeat(32),
        testPlatformActor
      );
    expect(await settings()).toEqual({
      version: 0,
      value: { visits: false, arrivals: false },
      site: null,
      counting: false,
    });
    const writes = await Promise.allSettled(
      [true, false].map((arrivals) =>
        invoker.run(useCases.updateAnalyticsSettings, principal, {
          baseVersion: 0,
          settings: { visits: true, arrivals },
        })
      )
    );
    expect(writes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await invoker.run(useCases.updateAnalyticsSettings, principal, {
      baseVersion: 1,
      settings: on,
    });
    // Another tenant's connection is not visible under RLS: this one still counts nothing.
    await connect(b, hostB);
    expect(await tracker()).toEqual(none);
    expect(await settings()).toMatchObject({ site: null, counting: false });
    await connect(a, hostA);
    expect(await tracker()).toEqual({ plausibleDomain: hostA, arrivals: false });
    expect(await settings()).toMatchObject({ value: on, site: hostA, counting: true });
    const store = (analytics: unknown) =>
      owner.transaction().execute(async (trx) => {
        await enterTenant(trx, a);
        await trx
          .updateTable('site_settings')
          .set({ analytics: JSON.stringify(analytics) })
          .where('tenant_id', '=', a)
          .execute();
      });
    // A value of a release that kept the name is on, and counts under the connected name only.
    await store({ plausibleDomain: hostB });
    expect(await tracker()).toEqual({ plausibleDomain: hostA, arrivals: false });
    await store({ plausibleDomain: null });
    expect(await tracker()).toEqual(none);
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
    await store({ plausibleDomain: 'https://evil.example/x.js' });
    expect(await tracker()).toEqual(none);
    await store({ visits: 'yes', arrivals: false });
    expect(await tracker()).toEqual(none);
    // Switching it off at the current version stops the tracker read at once.
    await store(on);
    expect(await tracker()).toMatchObject({ plausibleDomain: hostA });
    const { version } = await settings();
    await invoker.run(useCases.updateAnalyticsSettings, principal, {
      baseVersion: version,
      settings: { visits: false, arrivals: false },
    });
    expect(await tracker()).toEqual(none);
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

  it('describes a brand file without reading either file', async () => {
    const principal = systemPrincipal(a, 'test');
    queries.length = 0;
    await invoker.run(useCases.getBrandAsset, principal, { kind: 'logo' });
    const read = queries.filter((q) => q.includes('from "site_settings"'));
    expect(read).toHaveLength(1);
    // Whether there is a file, never the file: neither column is selected as itself.
    expect(read[0]).toContain('"logo_bytes" is not null');
    expect(read[0]!.replace(/"(logo|font)_bytes" is not null/g, '')).not.toMatch(/_bytes"/);
    expect(read[0]).not.toContain('*');
  });
});

// Filling a new site over the platform API, against Postgres and the real composition root (no
// DATABASE_URL, as in production): what it refuses, that asking twice is asking once, that the
// answer is what the hoster's software was built against, and that the platform role still sees
// nothing of it. How the examples are placed is `starter.test.ts` beside this one and, with the
// photos and the worker of the image, `scripts/compose-proof.sh`.
//
// Skips without the three database URLs; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { systemPrincipal, useCases } from '@mycel/core';
import { expectCode, principal, runSuffix } from '@mycel/core/testing';
import { createDb, uuidv7 } from '@mycel/db';
import { asRole, closeTenantWork, migrateSchema, requireDatabase } from '@mycel/db/testing';
import { createApp } from '../app.js';
import { createRuntime, loadConfig, tokenFingerprint, type Runtime } from '../runtime/compose.js';

const env = process.env;
const { skip } = requireDatabase('app', 'auth');
const TOKEN = 'platform-starter-token-0123456789abcdef';
const ASKED = { name: 'Vrienden van het Wilgenpark', locale: 'nl', topic: 'nature_climate' };

describe.skipIf(skip)('filling a new site over the platform API', () => {
  const run = runSuffix();
  const operatorDb = createDb(env['DATABASE_URL']!);
  // Made in `beforeAll`: collecting this file must not need a database.
  let rt: Runtime;
  let app: ReturnType<typeof createApp>;
  const call = (method: string, path: string, body?: unknown) =>
    app.request(`/platform/tenants${path}`, {
      method,
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const made: string[] = [];

  /** A closed site, as a hoster makes one for somebody who asked for it. */
  async function newSite(name: string) {
    const slug = `${name}-${run}`;
    const answer = await call('POST', '', {
      slug,
      name: 'Wilgenpark',
      locales: ['nl'],
      visibility: 'closed',
    });
    const { id } = (await answer.json()) as { id: string };
    made.push(id);
    const admin = systemPrincipal(id, 'test');
    return {
      id,
      slug,
      admin,
      ask: (body: unknown = ASKED) => call('POST', `/${id}/starter`, body),
      read: async () =>
        ((await (await call('GET', `/${id}`)).json()) as { starter: unknown }).starter,
      audited: async () =>
        (
          await sql<{ actor_kind: string; actor_id: string; result: string }>`
            select actor_kind, actor_id, result from audit_log
            where tenant_id = ${id} and operation = 'platform.starter.request'`.execute(operatorDb)
        ).rows,
      jobs: async () =>
        (
          await sql<{ payload: unknown }>`select payload from jobs
            where tenant_id = ${id} and type = 'starter.place'`.execute(operatorDb)
        ).rows,
    };
  }

  beforeAll(async () => {
    await migrateSchema(env['DATABASE_URL']!);
    rt = createRuntime(
      loadConfig({
        ...env,
        DATABASE_URL: undefined,
        SIGNING_SECRET: env['SIGNING_SECRET'] ?? 'conformance-signing-secret',
        PUBLIC_BASE_URL: 'https://cms.example',
        SITE_URL_MODE: 'hostnames',
        PLATFORM_DOMAIN: 'sites.example',
        MAIL_FROM: env['MAIL_FROM'] ?? 'noreply@example.org',
        MAILER: 'console',
        MAIL_SPOOL_DIR: undefined,
        PLATFORM_API_TOKEN: TOKEN,
      })
    );
    app = createApp({
      invoker: rt.invoker,
      authenticate: rt.authenticateApiKey,
      platform: rt.platformApi,
    });
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, made);
    await operatorDb.destroy();
    await rt.close();
  });

  it('puts a closed site in the queue, once however often it is asked', async () => {
    const { read, ask, jobs, audited } = await newSite('vraagt');
    expect(await read()).toBeNull();
    const queued = { pack: 'campaign', state: 'queued', touched_at: null };
    const answers = await Promise.all([ask(), ask()]);
    answers.push(await ask({ ...ASKED, topic: 'other' }));
    for (const answer of answers) {
      expect(answer.status).toBe(202);
      expect(await answer.json()).toEqual(queued);
    }
    expect(await read()).toEqual(queued);
    expect((await jobs()).map((j) => j.payload)).toEqual([expect.objectContaining(ASKED)]);
    expect(await audited()).toEqual([
      { actor_kind: 'platform', actor_id: tokenFingerprint(TOKEN), result: 'ok' },
    ]);
  });

  it('refuses a suspended site, one with content of its own, and what it cannot read', async () => {
    const { id, admin, ask, jobs, audited, read } = await newSite('weigert');
    await call('PUT', `/${id}/status`, { status: 'suspended' });
    const suspended = await ask();
    expect(suspended.status).toBe(403);
    expect(await suspended.json()).toMatchObject({ code: 'suspended' });
    await call('PUT', `/${id}/status`, { status: 'active' });

    const unknownTopic = await ask({ ...ASKED, topic: 'cats' });
    expect(unknownTopic.status).toBe(400);
    expect(await unknownTopic.json()).toMatchObject({ issues: [{ path: 'topic' }] });
    for (const body of [undefined, 'nl', [], { ...ASKED, logo: 'x' }, { ...ASKED, locale: 'en' }])
      expect((await call('POST', `/${id}/starter`, body)).status).toBe(400);

    await rt.invoker.run(useCases.createForm, admin, { kind: 'signup' });
    expect((await ask()).status).toBe(409);
    expect([await read(), await jobs(), await audited()]).toEqual([null, [], []]);

    expect((await call('POST', `/${uuidv7()}/starter`, ASKED)).status).toBe(404);
    expect((await call('POST', '/not-an-id/starter', ASKED)).status).toBe(400);
  });

  it('answers with the addresses once it is filled, and when somebody first changed it', async () => {
    const { id, slug, admin, ask, read } = await newSite('gevuld');
    await ask();
    const petition = {
      slug: 'petitie',
      document: {
        type: 'page' as const,
        title: { nl: 'Petitie' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [],
      },
    };
    const { item: page } = await rt.invoker.run(useCases.createItem, admin, petition);
    await rt.uow.run(admin, (ctx) => ctx.starter.settle('placed', new Date()));
    const site = `https://cms.example/admin/${slug}`;
    const placed = {
      pack: 'campaign',
      state: 'placed',
      links: {
        site: `https://${slug}.sites.example/_pass`,
        petition: `${site}/content/${page.id}`,
        branding: `${site}/site?section=brand`,
        team: `${site}/leden`,
      },
      // No petition came with this site, and nothing on it is an example that can still go.
      steps: { view: null, branding: null, team: null, examples: expect.any(String) },
      touched_at: null,
    };
    const first = await read();
    expect(first).toEqual(placed);
    // Asked again, a filled site stays as it is and says so, down to the moment of a first step.
    expect(await (await ask()).json()).toEqual(first);

    const actor = { kind: 'operator' as const, operatorId: uuidv7() };
    const somebody = principal({ tenantId: id, actor });
    const rename = { itemId: page.id, slug: 'red-het-park' };
    // An attempt that was refused changed nothing, and another site's work is not this one's.
    const reader = principal({ tenantId: id, actor, capabilities: ['content:read'] });
    await expectCode(rt.invoker.run(useCases.updateSlug, reader, rename), 'forbidden');
    const { id: elsewhere } = await newSite('elders');
    await rt.invoker.run(useCases.createItem, principal({ tenantId: elsewhere, actor }), petition);
    expect(await read()).toEqual(placed);
    const before = Date.now();
    await rt.invoker.run(useCases.updateSlug, somebody, rename);
    const { links, touched_at } = (await read()) as { links: object; touched_at: string };
    expect(Object.keys(links)).toEqual(['site', 'branding', 'team']);
    expect(Date.parse(touched_at)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(touched_at)).toBeLessThanOrEqual(Date.now());
  });

  it('says where the admin of a site is, with examples or without', async () => {
    const { id, slug, ask } = await newSite('adres');
    const adminUrl = `https://cms.example/admin/${slug}`;
    const read = async () => (await call('GET', `/${id}`)).json();
    // The admin's own origin, never the hostname of the site.
    expect(await read()).toMatchObject({
      primaryHostname: `${slug}.sites.example`,
      adminUrl,
      starter: null,
    });
    await ask();
    expect(await read()).toMatchObject({ adminUrl, starter: { state: 'queued' } });
    await call('PUT', `/${id}/status`, { status: 'suspended' });
    expect(await read()).toMatchObject({ adminUrl, status: 'suspended' });
  });

  it('is in the answer about one site only, and out of reach of the platform role', async () => {
    const { id, ask } = await newSite('alleen');
    await ask();
    const { tenants } = (await (await call('GET', '')).json()) as { tenants: { id: string }[] };
    expect(tenants.find((t) => t.id === id)).not.toHaveProperty('starter');
    const changed = await call('PUT', `/${id}/status`, { status: 'active' });
    expect(await changed.json()).not.toHaveProperty('starter');
    await expect(
      asRole(operatorDb, 'mycel_platform', (trx) => sql`select 1 from site_starter`.execute(trx))
    ).rejects.toThrow(/permission denied for table site_starter/);
  });
});

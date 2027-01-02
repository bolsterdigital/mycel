// The hoster's software fills a new site with a key of that site (ADR 002 rule 7), over HTTP
// against Postgres and the real composition root: an empty, closed site gets a photo, a form, a
// published page and a menu, and the same key is refused on another site, after its end, once
// revoked and for anything of the administrator. What the token must never reach is read back raw.
//
// Skips without the three database URLs; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { systemPrincipal, useCases, type Clock } from '@mycel/core';
import { runSuffix } from '@mycel/core/testing';
import { createDb, uuidv7 } from '@mycel/db';
import { asRole, closeTenantWork, migrateSchema, requireDatabase } from '@mycel/db/testing';
import { createApp } from '../app.js';
import { createAuthenticator } from '../auth.js';
import { createRuntime, loadConfig, tokenFingerprint, type Runtime } from '../runtime/compose.js';

const env = process.env;
const { skip } = requireDatabase('app', 'auth');
const TOKEN = 'platform-key-token-0123456789abcdef';

interface Issued {
  id: string;
  token: string;
  prefix: string;
  capabilities: string[];
  expiresAt: string;
}

describe.skipIf(skip)('a key for one site, from the hoster', () => {
  const run = runSuffix();
  const operatorDb = createDb(env['DATABASE_URL']!);
  let rt: Runtime;
  let app: ReturnType<typeof createApp>;
  const made: string[] = [];

  const send = (
    to: ReturnType<typeof createApp>,
    method: string,
    path: string,
    token: string,
    body?: unknown
  ) =>
    to.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const platform = (method: string, path: string, body?: unknown) =>
    send(app, method, `/platform/tenants${path}`, TOKEN, body);

  async function newSite(name: string): Promise<string> {
    const answer = await platform('POST', '', {
      slug: `${name}-${run}`,
      name: 'Wilgenpark',
      locales: ['nl'],
      visibility: 'closed',
      // What the site may do with keys of its own says nothing about the hoster's.
      entitlements: { api_keys: false },
    });
    const { id } = (await answer.json()) as { id: string };
    made.push(id);
    return id;
  }
  async function issue(site: string, body: object = {}): Promise<Issued> {
    const answer = await platform('POST', `/${site}/keys`, { name: 'Builder', ...body });
    expect(answer.status).toBe(201);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    return (await answer.json()) as Issued;
  }
  const status = async (token: string, name: string, input: unknown = {}, to = app) =>
    (await send(to, 'POST', `/v1/${name}`, token, input)).status;
  const audited = async (site: string) =>
    (
      await sql<Record<string, unknown>>`select * from audit_log
        where tenant_id = ${site} and operation like 'platform.key.%'
        order by occurred_at, id`.execute(operatorDb)
    ).rows;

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

  it('fills an empty, closed site that stays closed', async () => {
    const site = await newSite('vult');
    const { token, capabilities } = await issue(site);
    expect(capabilities).toEqual([
      'content:read',
      'content:write',
      'content:publish',
      'forms:write',
      'media:read',
      'media:write',
    ]);
    const call = async (name: string, input: unknown) => {
      const answer = await send(app, 'POST', `/v1/${name}`, token, input);
      const body = await answer.json();
      expect([name, answer.status, body]).toEqual([name, 200, expect.anything()]);
      return body as Record<string, never>;
    };
    const example = (useCases.uploadMedia.examples[0] as { input: object }).input;
    await call('media.upload', example);
    await call('form.create', { kind: 'signup' });
    const { item, revision } = (await call('content.item.create', {
      slug: 'home',
      document: {
        type: 'page',
        title: { nl: 'Welkom' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [],
      },
    })) as unknown as { item: { id: string }; revision: { id: string } };
    await call('content.item.publish', { itemId: item.id, revisionId: revision.id, locale: 'nl' });
    const menu = (await call('site.navigation.update', {
      baseRevisionId: null,
      document: {
        menus: [
          {
            id: 'main',
            name: 'Menu',
            nodes: [{ id: 'home', kind: 'link', target: { kind: 'system', page: 'home' } }],
          },
        ],
        placements: {
          main: { menuId: 'main', bar: ['home'] },
          actions: null,
          footer: [],
          legal: null,
        },
      },
    })) as unknown as { revisionId: string };
    await call('site.navigation.publish', { revisionId: menu.revisionId, locale: 'nl' });

    const admin = systemPrincipal(site, 'test');
    const { published } = await rt.invoker
      .run(useCases.getItem, admin, { itemId: item.id })
      .then((r) => ({ published: JSON.stringify(r) }));
    expect(published).toContain(revision.id);
    expect(await (await platform('GET', `/${site}`)).json()).toMatchObject({
      visibility: 'closed',
      storedEntitlements: { api_keys: false },
    });
  });

  it('sets the form of the paywall, which a key without `content:publish` cannot (ADR 050)', async () => {
    const site = await newSite('betaalmuur');
    const { token } = await issue(site);
    const call = async (key: string, name: string, input: unknown) => {
      const answer = await send(app, 'POST', `/v1/${name}`, key, input);
      return [answer.status, (await answer.json()) as Record<string, unknown>] as const;
    };
    const ok = async (name: string, input: unknown) => {
      const [status, body] = await call(token, name, input);
      expect([name, status, body]).toEqual([name, 200, expect.anything()]);
      return body;
    };
    const tier = await ok('content.access_tier.create', {
      slug: 'vrienden',
      kind: 'paid',
      name: { nl: 'Vrienden' },
      prices: { month: 500 },
      signupPath: '/word-lid',
    });
    await ok('form.create', { kind: 'membership', tierId: tier.id });
    const signup = await ok('form.create', { kind: 'signup' });
    const paywall = { form: 'metered', opensWith: 'subscription', newsletterFormId: signup.id };
    await ok('site.paywall.update', { baseVersion: 0, paywall });
    const hard = { form: 'hard', newArticles: { level: 'tier', tierIds: [tier.id] } };
    await ok('site.paywall.update', { baseVersion: 1, paywall: hard });
    const made = (await ok('content.item.create', {
      document: {
        type: 'article',
        title: { nl: 'Stuk' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [],
      },
    })) as { revision: { document: { access: unknown } } };
    expect(made.revision.document.access).toEqual({
      level: 'tier',
      tierIds: [tier.id],
      teaser: 'lead',
    });

    const own = await rt.invoker.run(useCases.createKey, systemPrincipal(site, 'test'), {
      name: 'Schrijver',
      capabilities: ['content:read', 'content:write'],
    });
    const open = { baseVersion: 2, paywall: { form: 'none' } };
    expect((await call(own.token, 'site.paywall.update', open))[0]).toBe(403);
    expect(await call(own.token, 'site.paywall.get', {})).toMatchObject([
      200,
      { version: 2, value: { form: 'hard' } },
    ]);
  });

  it('makes a petition people can sign: a form, its campaign, and opens it', async () => {
    const { token } = await issue(await newSite('petitie'));
    const call = async <T>(name: string, input: unknown) => {
      const answer = await send(app, 'POST', `/v1/${name}`, token, input);
      const body = await answer.json();
      expect([name, answer.status, body]).toEqual([name, 200, expect.anything()]);
      return body as T;
    };
    const form = await call<{ id: string }>('form.create', { kind: 'petition' });
    const { item } = await call<{ item: { id: string } }>('content.item.create', {
      slug: 'red-het-park',
      document: {
        type: 'page',
        title: { nl: 'Red het park' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [],
      },
    });
    const campaign = await call<{ id: string; updatedAt: string }>('campaign.create', {
      kind: 'petition',
      landingItemId: item.id,
      formId: form.id,
    });
    expect(
      await call('campaign.open', { campaignId: campaign.id, baseUpdatedAt: campaign.updatedAt })
    ).toMatchObject({ formId: form.id, participation: { state: 'open' } });
    // Making the petition gives no sight of who signs it.
    expect(await status(token, 'campaign.participation.list', { campaignId: campaign.id })).toBe(
      403
    );
  });

  it('is of one site: another site has nothing of it and is not changed by it', async () => {
    const [mine, other] = [await newSite('eigen'), await newSite('ander')];
    const { id, token } = await issue(mine);
    const theirs = await rt.invoker.run(useCases.createItem, systemPrincipal(other, 'test'), {
      slug: 'van-hen',
      document: {
        type: 'page',
        title: { nl: 'Van hen' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [],
      },
    });
    const itemId = theirs.item.id;
    expect(await status(token, 'content.item.get', { itemId })).toBe(404);
    expect(await status(token, 'content.slug.update', { itemId, slug: 'gekaapt' })).toBe(404);
    expect((await platform('DELETE', `/${other}/keys/${id}`)).status).toBe(404);
    expect(await status(token, 'content.item.list')).toBe(200);
  });

  it('is refused for what an administrator does and for people', async () => {
    const { id, token } = await issue(await newSite('beheer'));
    for (const [name, input] of [
      ['tenant.key.list', {}],
      ['tenant.key.revoke', { id }],
      ['tenant.key.create', { name: 'Meer', capabilities: ['content:read'] }],
      ['tenant.member.list', {}],
      ['tenant.member.invite', { email: 'x@example.org', capabilities: ['tenant:admin'] }],
      ['tenant.visibility.update', { visibility: 'public' }],
      ['form.submission.list', {}],
      ['supporter.list', {}],
    ] as const)
      expect([name, await status(token, name, input)]).toEqual([name, 403]);
  });

  it('stops at its end, which the database holds it to', async () => {
    const site = await newSite('looptijd');
    const { id, token, expiresAt } = await issue(site, { expiresInMinutes: 5 });
    const at = (clock: Clock) =>
      createApp({
        invoker: rt.invoker,
        authenticate: createAuthenticator({
          identity: rt.identity,
          uow: rt.uow,
          clock,
          sessionId: uuidv7(),
        }).authenticateApiKey,
      });
    const end = Date.parse(expiresAt);
    const before = at({ now: () => new Date(end - 1) });
    const after = at({ now: () => new Date(end) });
    expect(await status(token, 'content.item.list', {}, before)).toBe(200);
    expect(await status(token, 'content.item.list', {}, after)).toBe(401);
    const lock = (when: number) =>
      rt.uow.run(systemPrincipal(site, 'test'), (ctx) =>
        ctx.apiKeys.lockActive(id, new Date(when))
      );
    expect([await lock(end - 1), await lock(end)]).toEqual([expect.any(Array), null]);

    // No use case can move the end, and none can store such a key without one.
    const asApp = (
      statement: (trx: Parameters<Parameters<typeof asRole>[2]>[0]) => Promise<unknown>
    ) =>
      asRole(operatorDb, 'mycel_app', async (trx) => {
        await sql`select set_config('app.tenant_id', ${site}, true)`.execute(trx);
        return statement(trx);
      });
    await expect(
      asApp((trx) => sql`update api_keys set expires_at = null where id = ${id}`.execute(trx))
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      asApp((trx) =>
        sql`insert into api_keys (id, tenant_id, name, prefix, key_hash, capabilities, created_by)
          values (${uuidv7()}, ${site}, 'x', 'x', ${uuidv7()}, '{content:read}',
            '{"kind":"system","job":"platform"}')`.execute(trx)
      )
    ).rejects.toMatchObject({ constraint: 'api_keys_platform_expires' });
  });

  it('stops when revoked, with both acts in the audit log and the token nowhere', async () => {
    const site = await newSite('trekt-in');
    const { id, token } = await issue(site);
    expect(await status(token, 'content.item.list')).toBe(200);
    for (let i = 0; i < 2; i++) {
      const answer = await platform('DELETE', `/${site}/keys/${id}`);
      expect([answer.status, await answer.json()]).toEqual([200, { id }]);
    }
    expect(await status(token, 'content.item.list')).toBe(401);

    const rows = await audited(site);
    const row = {
      actor_kind: 'platform',
      actor_id: tokenFingerprint(TOKEN),
      result: 'ok',
      subject_id: id,
    };
    expect(rows).toEqual([
      expect.objectContaining({ ...row, operation: 'platform.key.issue' }),
      expect.objectContaining({ ...row, operation: 'platform.key.revoke' }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('refuses what it cannot issue, and writes nothing then', async () => {
    const site = await newSite('weigert-sleutel');
    for (const body of [
      undefined,
      {},
      { name: 'Builder', capabilities: ['tenant:admin'] },
      { name: 'Builder', expiresInMinutes: 1441 },
    ])
      expect((await platform('POST', `/${site}/keys`, body)).status).toBe(400);
    expect((await platform('POST', `/${uuidv7()}/keys`, { name: 'Builder' })).status).toBe(404);
    expect((await platform('DELETE', `/${site}/keys/${uuidv7()}`)).status).toBe(404);
    await platform('PUT', `/${site}/status`, { status: 'suspended' });
    expect((await platform('POST', `/${site}/keys`, { name: 'Builder' })).status).toBe(403);
    expect(await audited(site)).toEqual([]);
  });
});

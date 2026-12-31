// A site filled with a key of the hoster, over HTTP against Postgres and the real composition root:
// what the queries say of who sent what. Every page is an example until a person saves it, over
// the API and as an agent; the hoster reads a site that came filled and that nobody touched; and
// the examples go in one go. The rules themselves are packages/core/src/starter/hoster-filled.test.ts.
//
// Skips without the three database URLs; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  agentPrincipalFor,
  systemPrincipal,
  useCases,
  type Principal,
  type StarterStanding,
} from '@mycel/core';
import { BUILT_SITE, buildSite, principal, runSuffix } from '@mycel/core/testing';
import { createDb, createIdentityStore } from '@mycel/db';
import { closeTenantWork, migrateSchema, requireDatabase } from '@mycel/db/testing';
import { createApp } from '../app.js';
import { createRuntime, loadConfig, type Runtime } from '../runtime/compose.js';

const env = process.env;
const { skip } = requireDatabase('app', 'auth');
const TOKEN = 'hoster-filled-token-0123456789abcdef';
const ALL = [BUILT_SITE.home, BUILT_SITE.petition, ...BUILT_SITE.others].sort();

describe.skipIf(skip)('a site filled with a key of the hoster', () => {
  const run = runSuffix();
  const operatorDb = createDb(env['DATABASE_URL']!);
  const authDb = createDb(env['AUTH_DATABASE_URL']!);
  let rt: Runtime;
  let app: ReturnType<typeof createApp>;
  const made: string[] = [];

  const send = async (method: string, path: string, token: string, body?: unknown) => {
    const answer = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await answer.text();
    return { status: answer.status, body: (text ? JSON.parse(text) : null) as never };
  };
  const platform = (method: string, path: string, body?: unknown) =>
    send(method, `/platform/tenants${path}`, TOKEN, body);
  const issue = async (site: string) =>
    (await platform('POST', `/${site}/keys`, { name: 'Builder' })).body as {
      id: string;
      token: string;
    };
  const starter = async (site: string) =>
    ((await platform('GET', `/${site}`)).body as { starter: StarterStanding | null }).starter;
  const rowsOf = async (site: string) =>
    (
      await sql<{ pack: string; topic: string | null }>`
        select pack, topic from site_starter where tenant_id = ${site}`.execute(operatorDb)
    ).rows;

  async function newSite(name: string) {
    const { body } = await platform('POST', '', {
      ...{ slug: `${name}-${run}`, name: 'Wilgenpark', locales: ['nl'], visibility: 'closed' },
    });
    const { id } = body as { id: string };
    made.push(id);
    const admin = systemPrincipal(id, 'test');
    const items = async () =>
      (await rt.invoker.run(useCases.listItems, admin, { limit: 100 })).items;
    const examples = async () => (await rt.invoker.run(useCases.listExamples, admin, {})).examples;
    const labelled = async () => (await examples()).map((example) => example.slug).sort();
    const save = async (slug: string, by: Principal) => {
      const { id: itemId } = (await items()).find((item) => item.slug === slug)!;
      const { revision } = await rt.invoker.run(useCases.getItem, admin, { itemId });
      await rt.invoker.run(useCases.updateItem, by, {
        ...{ itemId, baseRevisionId: revision.id },
        document: { ...revision.document, lead: { nl: 'Anders' } } as never,
      });
    };
    return { id, admin, items, examples, labelled, save };
  }
  async function filledSite(name: string) {
    const site = await newSite(name);
    const { id: keyId, token } = await issue(site.id);
    await buildSite(async (operation, input) => {
      const { status, body } = await send('POST', `/v1/${operation}`, token, input);
      expect([operation, status, body]).toEqual([operation, 200, expect.anything()]);
      return body;
    });
    return { ...site, token, end: () => platform('DELETE', `/${site.id}/keys/${keyId}`) };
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
    await authDb.destroy();
    await rt.close();
  });

  it('is all examples, until a person or a key of the site saves one', async () => {
    const site = await filledSite('gevuld');
    expect(await site.labelled()).toEqual(ALL);
    // The same key as an agent, which is how a builder over MCP comes in.
    const agent = await agentPrincipalFor(
      createIdentityStore(authDb),
      site.token,
      'session',
      new Date()
    );
    await site.save('over', agent!.principal);
    await site.end();
    expect(await site.labelled()).toEqual(ALL);

    const operatorId = '01900000-0000-7000-8000-0000000497aa';
    const change = { tenantId: site.id };
    await site.save('over', principal({ ...change, actor: { kind: 'operator', operatorId } }));
    const { id: keyId } = await rt.invoker.run(useCases.createKey, site.admin, {
      name: 'Van de site zelf',
      capabilities: ['content:read', 'content:write'],
    });
    await site.save('contact', principal({ ...change, actor: { kind: 'api-key', keyId } }));
    expect(await site.labelled()).toEqual(ALL.filter((s) => s !== 'over' && s !== 'contact'));
  });

  it('reads as filled and untouched, and gets its row with the first step', async () => {
    const site = await filledSite('stappen');
    await site.end();
    expect(await starter(site.id)).toMatchObject({
      ...{ pack: 'hoster', state: 'placed', touched_at: null },
      links: {
        petition: expect.stringMatching(/\/content\/[0-9a-f-]{36}$/),
        news: expect.stringMatching(/\/content\/[0-9a-f-]{36}$/),
      },
      // The site is closed, so looking past the door is a step too.
      steps: {
        ...{ view: null, branding: null, petition: null },
        ...{ signature: null, team: null, examples: null },
      },
    });
    expect(await rowsOf(site.id)).toEqual([]);
    expect((await platform('POST', `/${site.id}/starter`, {})).status).toBe(409);

    const operatorId = '01900000-0000-7000-8000-0000000497ab';
    await site.save(
      BUILT_SITE.petition,
      principal({ tenantId: site.id, actor: { kind: 'operator', operatorId } })
    );
    const both = await Promise.all([starter(site.id), starter(site.id)]);
    for (const read of both)
      expect(read).toMatchObject({
        ...{ pack: 'hoster', touched_at: expect.any(String) },
        steps: { petition: both[0]!.steps!.petition, examples: null },
      });
    expect(both[0]!.steps!.petition).toEqual(expect.any(String));
    expect(await rowsOf(site.id)).toEqual([{ pack: 'hoster', topic: null }]);
    expect((await platform('POST', `/${site.id}/starter`, {})).status).toBe(409);
  });

  it('is cleared in one go, by a person', async () => {
    const site = await filledSite('opgeruimd');
    await site.end();
    const itemIds = (await site.examples()).filter((e) => !e.stays).map((e) => e.id);
    expect(itemIds).toHaveLength(ALL.length - 1);
    await rt.invoker.run(useCases.deleteExamples, site.admin, { itemIds });
    expect((await site.items()).map((item) => item.slug).sort()).toEqual(['index', 'nieuwsbrief']);
    expect(await site.labelled()).toEqual(['index']);
  });

  it('is nothing like that when the key only came by on a site of their own', async () => {
    const site = await newSite('eigen');
    await rt.invoker.run(useCases.createItem, site.admin, {
      slug: 'eigen',
      document: {
        ...{ type: 'page', title: { nl: 'Eigen' }, defaultLocale: 'nl' },
        ...{ locales: ['nl'], blocks: [] },
      },
    });
    await issue(site.id);
    expect(await site.labelled()).toEqual([]);
    expect(await starter(site.id)).toBeNull();
  });
});

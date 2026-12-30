// The platform API over HTTP against Postgres (TODO #16, ADR 015 rule 4): the real composition
// root, the real platform functions, and the effect of a change on the Principal of a tenant's
// API key in the very next request. Every runtime here is built without DATABASE_URL: that the
// routes work at all proves the API needs no schema-owner credentials (ADR 011 rule 1; review
// round 1, audit point 2).
//
// Skips without the three database URLs; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_ENTITLEMENTS,
  type Logger,
  noopLogger,
  operatorPrincipal,
  systemPrincipal,
  trafficMonth,
  useCases,
} from '@mycel/core';
import { FakeInputHasher, MemoryBlobStore, probeForm, runSuffix } from '@mycel/core/testing';
import { createDb, uuidv7 } from '@mycel/db';
import { Metrics } from '@mycel/observability';
import { asRole, closeTenantWork, requireDatabase, migrateSchema } from '@mycel/db/testing';
import { createApp } from './app.js';
import { removeRegisteredTenants } from './tenants/removal.js';
import { createRuntime, loadConfig, tokenFingerprint, type Runtime } from './runtime/compose.js';

const env = process.env;
const { skip } = requireDatabase('app', 'auth');

const TOKEN = 'platform-conformance-token-0123456789abcdef';

describe.skipIf(skip)('platform API', () => {
  const runtimes: Runtime[] = [];
  const runtime = (token?: string, more: Record<string, string> = {}) => {
    const rt = createRuntime(
      loadConfig({
        ...env,
        DATABASE_URL: undefined,
        SIGNING_SECRET: env['SIGNING_SECRET'] ?? 'conformance-signing-secret',
        PUBLIC_BASE_URL: env['PUBLIC_BASE_URL'] ?? 'http://127.0.0.1:4173',
        MAIL_FROM: env['MAIL_FROM'] ?? 'noreply@example.org',
        MAILER: 'console',
        MAIL_SPOOL_DIR: undefined,
        PLATFORM_DOMAIN: env['PLATFORM_DOMAIN'] ?? 'localhost',
        PLATFORM_API_TOKEN: token,
        ...more,
      })
    );
    runtimes.push(rt);
    return rt;
  };
  const appOf = (rt: Runtime) =>
    createApp({
      invoker: rt.invoker,
      authenticate: rt.authenticateApiKey,
      platform: rt.platformApi,
    });
  const run = runSuffix();

  beforeAll(async () => {
    await migrateSchema(env['DATABASE_URL']!);
  });

  /** Tenants this suite created; their outbox and jobs are closed in afterAll. */
  const made: string[] = [];

  afterAll(async () => {
    const operatorDb = createDb(env['DATABASE_URL']!);
    await closeTenantWork(operatorDb, made);
    await operatorDb.destroy();
    await Promise.all(runtimes.map((rt) => rt.close()));
  });

  it('does not exist without PLATFORM_API_TOKEN', async () => {
    const app = appOf(runtime());
    const res = await app.request('/platform/tenants', {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(404);
  });

  it('refuses a missing or wrong token with 401', async () => {
    const app = appOf(runtime(TOKEN));
    expect((await app.request('/platform/tenants')).status).toBe(401);
    const wrong = await app.request('/platform/tenants', {
      headers: { authorization: `Bearer ${TOKEN}x` },
    });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toMatchObject({ type: 'urn:mycel:problem:unauthorized' });
  });

  it('creates, lists, reads, sets entitlements and status, and the next request sees it', async () => {
    const rt = runtime(TOKEN);
    expect(rt.config.DATABASE_URL).toBeUndefined();
    const app = appOf(rt);
    const call = (method: string, path: string, body?: unknown) =>
      app.request(`/platform${path}`, {
        method,
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    const slug = `plat-${run}`;
    const created = await call('POST', '/tenants', {
      slug,
      name: 'Platform',
      locales: ['nl', 'en'],
      entitlements: { remove_branding: false },
    });
    expect(created.status).toBe(201);
    const tenant = (await created.json()) as { id: string; slug: string };
    made.push(tenant.id);
    expect(tenant).toMatchObject({
      slug,
      status: 'active',
      storedEntitlements: { remove_branding: false },
      entitlements: { ...DEFAULT_ENTITLEMENTS, remove_branding: false },
    });
    // A site can start closed (ADR 047 rule 2); without the field it starts public.
    expect(tenant).toMatchObject({ visibility: 'public' });
    const proof = await call('POST', '/tenants', {
      slug: `${slug}-dicht`,
      name: 'x',
      locales: ['nl'],
      visibility: 'closed',
    });
    const closed = (await proof.json()) as { id: string };
    made.push(closed.id);
    expect(await (await call('GET', `/tenants/${closed.id}`)).json()).toMatchObject({
      visibility: 'closed',
    });
    expect((await call('POST', '/tenants', { slug, name: 'x', locales: ['nl'] })).status).toBe(409);
    expect((await call('POST', '/tenants', { slug: 'x', name: 'x', locales: [] })).status).toBe(
      400
    );
    // The locale shape of ADR 007, not just a short string (#84).
    expect(
      (await call('POST', '/tenants', { slug: `${slug}-l`, name: 'x', locales: ['nl_NL'] })).status
    ).toBe(400);

    const listed = (await (await call('GET', '/tenants')).json()) as { tenants: { id: string }[] };
    expect(listed.tenants.map((t) => t.id)).toContain(tenant.id);
    expect((await call('GET', `/tenants/${tenant.id}`)).status).toBe(200);
    expect((await call('GET', `/tenants/${uuidv7()}`)).status).toBe(404);
    expect((await call('GET', `/tenants/${uuidv7()}/usage`)).status).toBe(404);

    // A key of the new tenant, and a form for it to post to.
    const admin = systemPrincipal(tenant.id, 'conformance');
    const formId = uuidv7();
    await rt.uow.run(admin, (ctx) => ctx.forms.insert(probeForm(formId)));
    const key = await rt.invoker.run(useCases.createKey, admin, {
      name: 'conformance',
      capabilities: ['forms:write', 'content:read'],
    });
    const submit = (email = `${run}@example.org`) =>
      app.request('/v1/form.submit', {
        method: 'POST',
        headers: { authorization: `Bearer ${key.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          formId,
          values: { email, consent: true },
          locale: 'nl',
        }),
      });

    const capped = await call('PUT', `/tenants/${tenant.id}/entitlements`, { 'supporters.max': 0 });
    expect(await capped.json()).toMatchObject({ storedEntitlements: { 'supporters.max': 0 } });
    const refused = await submit();
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      type: 'urn:mycel:problem:limit_exceeded',
      issues: [{ message: 'entitlements.limit.supporters.max' }],
    });
    expect(
      (await call('PUT', `/tenants/${tenant.id}/entitlements`, { 'sites.max': 1 })).status
    ).toBe(400);

    // The same limit made soft takes the signer, and the hoster reads that it is soft (ADR 015
    // rule 9). Soft mail without its ceiling, and a limit that cannot be soft, are refused.
    const softened = { 'supporters.max': 0, soft_limits: ['supporters.max'] };
    expect((await call('PUT', `/tenants/${tenant.id}/entitlements`, softened)).status).toBe(200);
    const taken = await submit(`${run}-soft@example.org`);
    expect(taken.status).toBe(200);
    expect(await taken.json()).toMatchObject({ status: 'accepted' });
    expect(await (await call('GET', `/tenants/${tenant.id}/usage`)).json()).toMatchObject({
      supporters: { max: 0, soft: true },
      mail: { soft: false, ceiling: null },
    });
    for (const refusedDocument of [
      { soft_limits: ['mail.monthly_max'] },
      { soft_limits: ['operators.max'] },
    ])
      expect(
        (await call('PUT', `/tenants/${tenant.id}/entitlements`, refusedDocument)).status
      ).toBe(400);
    await call('PUT', `/tenants/${tenant.id}/entitlements`, { 'supporters.max': 0 });

    // The hoster reads what the site's own admin reads, against the limits just set.
    await rt.uow.run(systemPrincipal(tenant.id, 'conformance'), (ctx) =>
      ctx.traffic.add(trafficMonth(new Date()), 'audio', 2_000)
    );
    const usage = await call('GET', `/tenants/${tenant.id}/usage`);
    expect(usage.status).toBe(200);
    expect(await usage.json()).toMatchObject({
      supporters: { max: 0 },
      video: { usedBytes: 0, maxBytes: DEFAULT_ENTITLEMENTS['video.storage_max_bytes'] },
      traffic: { audioBytesThisMonth: 2_000, videoBytesThisMonth: 0 },
      status: 'active',
    });
    await call('PUT', `/tenants/${tenant.id}/entitlements`, {});
    expect((await call('PUT', `/tenants/${tenant.id}/status`, { status: 'paused' })).status).toBe(
      400
    );
    const paused = await call('PUT', `/tenants/${tenant.id}/status`, { status: 'suspended' });
    expect(await paused.json()).toMatchObject({ status: 'suspended' });
    const whileSuspended = await submit();
    expect(whileSuspended.status).toBe(403);
    expect(await whileSuspended.json()).toMatchObject({ type: 'urn:mycel:problem:suspended' });

    await call('PUT', `/tenants/${tenant.id}/status`, { status: 'active' });
    expect((await submit()).status).toBe(200);

    // TODO #17b: every platform mutation is one `platform` row with the token's fingerprint, in
    // the tenant's own log; refused mutations wrote nothing. The commands over HTTP are there too,
    // refused or not, as the API key.
    // Sorted, not in log order: two rows within one millisecond have no defined order.
    const { items } = await rt.invoker.run(useCases.listAudit, admin, { limit: 100 });
    expect(items.map((r) => [r.operation, r.actorKind, r.result].join(' ')).sort()).toEqual(
      [
        ['platform.tenant.create', 'platform', 'ok'],
        ['tenant.key.create', 'system', 'ok'],
        ['platform.set_entitlements', 'platform', 'ok'],
        ['form.submit', 'api-key', 'limit_exceeded'],
        ['platform.set_entitlements', 'platform', 'ok'],
        ['form.submit', 'api-key', 'ok'],
        ['platform.set_entitlements', 'platform', 'ok'],
        ['platform.set_entitlements', 'platform', 'ok'],
        ['platform.set_status', 'platform', 'ok'],
        ['form.submit', 'api-key', 'suspended'],
        ['platform.set_status', 'platform', 'ok'],
        ['form.submit', 'api-key', 'ok'],
      ]
        .map((r) => r.join(' '))
        .sort()
    );
    const platformRows = items.filter((r) => r.actorKind === 'platform');
    expect(new Set(platformRows.map((r) => r.actorId))).toEqual(new Set([tokenFingerprint(TOKEN)]));
    expect(platformRows.every((r) => r.subjectId === tenant.id)).toBe(true);
    expect(JSON.stringify(items)).not.toContain(TOKEN);
    expect(JSON.stringify(items)).not.toContain('@');
  });

  // TODO #17c: stuck work across tenants, read as mycel_ops from the authentication login. The
  // fixture job goes in as the worker (operator connection, as the test harness has it); the API
  // under test still runs without DATABASE_URL.
  it('lists and recovers stuck work per tenant without a payload, behind the token', async () => {
    const rt = runtime(TOKEN);
    const app = appOf(rt);
    const get = (path: string, token = TOKEN) =>
      app.request(`/platform${path}`, { headers: { authorization: `Bearer ${token}` } });
    expect((await app.request('/platform/ops/summary')).status).toBe(401);
    expect((await get('/ops/jobs', `${TOKEN}x`)).status).toBe(401);
    expect((await appOf(runtime()).request('/platform/ops/jobs')).status).toBe(404);

    const created = (await (
      await app.request('/platform/tenants', {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ slug: `ops-${run}`, name: 'Ops', locales: ['nl'] }),
      })
    ).json()) as { id: string };
    const operatorDb = createDb(env['DATABASE_URL']!);
    const id = uuidv7();
    try {
      await asRole(operatorDb, 'mycel_worker', async (trx) => {
        await trx
          .insertInto('jobs')
          .values({
            id,
            tenant_id: created.id,
            type: `conformance.${run}.stuck`,
            key: `conformance.${run}.stuck:${id}`,
            run_at: new Date(Date.now() + 86_400_000),
            payload: JSON.stringify({ secret: `payload-${run}` }),
            attempts: 10,
            max_attempts: 10,
            last_error: 'failed for someone@example.org',
          })
          .execute();
      });

      const summary = (await (await get('/ops/summary')).json()) as {
        tenants: { tenantId: string; slug: string; exhaustedJobs: number }[];
      };
      expect(summary.tenants.find((t) => t.tenantId === created.id)).toMatchObject({
        slug: `ops-${run}`,
        exhaustedJobs: 1,
      });
      const jobs = await get(`/ops/jobs?tenantId=${created.id}`);
      expect(jobs.status).toBe(200);
      const body = (await jobs.json()) as { items: Record<string, unknown>[]; nextCursor: null };
      expect(body).toMatchObject({ items: [{ id, attempts: 10 }], nextCursor: null });
      expect(body.items[0]).not.toHaveProperty('payload');
      expect(JSON.stringify(body)).not.toContain(`payload-${run}`);
      expect(JSON.stringify(body)).not.toContain('@');
      for (const path of ['/ops/outbox', '/ops/mail'])
        expect(await (await get(`${path}?tenantId=${created.id}`)).json()).toEqual({
          items: [],
          nextCursor: null,
        });
      expect((await get('/ops/jobs?tenantId=nope')).status).toBe(400);
      expect((await get('/ops/jobs?limit=0')).status).toBe(400);
      // The recoveries: as the platform, audited as such; never a route that acts as a tenant.
      const post = (path: string) =>
        app.request(`/platform${path}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${TOKEN}` },
        });
      expect((await post(`/ops/jobs/${uuidv7()}/retry`)).status).toBe(404);
      expect((await post(`/ops/outbox/${id}/retry`)).status).toBe(404);
      expect((await post('/ops/jobs/nope/close')).status).toBe(400);
      const retried = await post(`/ops/jobs/${id}/retry`);
      expect(retried.status).toBe(200);
      expect(await retried.json()).toEqual({ id });
      // Retried, the job is no longer stuck: a close is a conflict and the listing is empty.
      expect((await post(`/ops/jobs/${id}/close`)).status).toBe(409);
      expect(await (await get(`/ops/jobs?tenantId=${created.id}`)).json()).toEqual({
        items: [],
        nextCursor: null,
      });
      const { items: audit } = await rt.invoker.run(
        useCases.listAudit,
        systemPrincipal(created.id, 'test'),
        { operation: 'platform.ops.job.retry', limit: 10 }
      );
      expect(audit).toMatchObject([
        { actorKind: 'platform', actorId: tokenFingerprint(TOKEN), result: 'ok', subjectId: id },
      ]);
    } finally {
      await asRole(operatorDb, 'mycel_worker', async (trx) => {
        await trx.updateTable('jobs').set({ done_at: new Date() }).where('id', '=', id).execute();
      });
      await operatorDb.destroy();
    }
  });
  it('erases an operator by id and restores an admin only where none is left (ADR 035)', async () => {
    const rt = runtime(TOKEN);
    const app = appOf(rt);
    const call = (path: string, body?: unknown) =>
      app.request(`/platform${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const created = await call('/tenants', {
      slug: `erase-${run}`,
      name: 'Erase',
      locales: ['nl'],
    });
    const tenant = (await created.json()) as { id: string };
    made.push(tenant.id);
    const admin = systemPrincipal(tenant.id, 'test');
    const { operatorId } = await rt.invoker.run(useCases.inviteMember, admin, {
      email: `only-admin-${run}@example.org`,
      capabilities: ['tenant:admin'],
    });

    const erased = await call(`/operators/${operatorId}/erase`);
    expect(erased.status).toBe(200);
    expect(await erased.json()).toMatchObject({
      operatorId,
      changed: true,
      tenants: [{ tenantId: tenant.id, membership: true, revokedKeys: 0, withoutAdmin: true }],
    });
    expect((await call(`/operators/${uuidv7()}/erase`)).status).toBe(404);
    expect((await call('/operators/nope/erase')).status).toBe(400);

    expect((await call(`/tenants/${tenant.id}/admin`, { email: 'nope' })).status).toBe(400);
    const restored = await call(`/tenants/${tenant.id}/admin`, {
      email: `successor-${run}@example.org`,
    });
    expect(restored.status).toBe(200);
    expect(await restored.json()).toMatchObject({ tenantId: tenant.id, kind: 'invite' });
    const again = await call(`/tenants/${tenant.id}/admin`, { email: `other-${run}@example.org` });
    expect(again.status).toBe(409);
    expect((await call(`/tenants/${uuidv7()}/admin`, { email: 'a@example.org' })).status).toBe(404);

    // The hoster reads whether the invited admin came in, and when: a yes or no and a time.
    const admins = async () => {
      const res = await app.request(`/platform/tenants/${tenant.id}/usage`, {
        headers: { authorization: `Bearer ${TOKEN}` },
      });
      return ((await res.json()) as { admins: { invitationOpen: boolean; lastLoginAt: string } })
        .admins;
    };
    expect(await admins()).toEqual({ invitationOpen: true, lastLoginAt: null });
    const email = `successor-${run}@example.org`;
    await rt.identity.login({
      issuer: 'https://idp.test',
      subject: email,
      email,
      emailVerified: true,
    });
    const after = await admins();
    expect(after.invitationOpen).toBe(false);
    expect(Date.parse(after.lastLoginAt)).toBeGreaterThan(Date.now() - 60_000);
    expect(JSON.stringify(after)).not.toContain('successor');

    const { items: audit } = await rt.invoker.run(useCases.listAudit, admin, {
      operation: 'platform.operator.erase',
      limit: 10,
    });
    expect(audit).toMatchObject([
      { actorKind: 'platform', actorId: tokenFingerprint(TOKEN), subjectId: operatorId },
    ]);
  });
  it('holds an invitation for the hoster, who reads it and sends its one mail', async () => {
    const rt = runtime(TOKEN, { INVITATIONS_AWAIT_HOSTER: '1' });
    const app = appOf(rt);
    const call = (method: string, path: string, body?: unknown) =>
      app.request(`/platform${path}`, {
        method,
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const tenant = (await (
      await call('POST', '/tenants', { slug: `held-${run}`, name: 'Held', locales: ['nl'] })
    ).json()) as { id: string };
    made.push(tenant.id);
    const adminEmail = `held-admin-${run}@example.org`;
    await call('POST', `/tenants/${tenant.id}/admin`, { email: adminEmail });
    const op = (await rt.identity.login({
      issuer: 'https://idp.test',
      subject: adminEmail,
      email: adminEmail,
      emailVerified: true,
    }))!;
    const admin = (await operatorPrincipal(rt.identity, { operatorId: op.id }, tenant.id))!;
    const operatorDb = createDb(env['DATABASE_URL']!);
    const events = async () =>
      (
        await operatorDb
          .selectFrom('outbox')
          .select('id')
          .where('tenant_id', '=', tenant.id)
          .where('type', '=', 'tenant.member.invited')
          .execute()
      ).length;
    try {
      // The site's admin invites and asks again: a membership, and no event for a mail.
      const email = `held-colleague-${run}@example.org`;
      const member = await rt.invoker.run(useCases.inviteMember, admin, {
        email,
        capabilities: ['content:write'],
      });
      expect(member.mail).toBe('held');
      const again = await rt.invoker.run(useCases.resendInvitation, admin, {
        operatorId: member.operatorId,
      });
      expect(again.mail).toBe('held');
      expect(await events()).toBe(0);

      // The hoster reads an address and a time, and nothing of the administrator who logged in.
      const list = await call('GET', `/tenants/${tenant.id}/invitations`);
      expect(list.status).toBe(200);
      expect(await list.json()).toEqual({
        invitations: [{ operatorId: member.operatorId, email, invitedAt: member.invitedAt }],
      });
      expect((await call('GET', `/tenants/${uuidv7()}/invitations`)).status).toBe(404);

      // Sending is one event, so one mail; a second call the same day changes nothing.
      const send = `/tenants/${tenant.id}/invitations/${member.operatorId}/send`;
      const sent = await call('POST', send);
      expect(sent.status).toBe(200);
      expect(await sent.json()).toMatchObject({ operatorId: member.operatorId, email });
      expect(await events()).toBe(1);
      expect((await call('POST', send)).status).toBe(409);
      expect(await events()).toBe(1);
      expect(
        (await call('POST', `/tenants/${tenant.id}/invitations/${uuidv7()}/send`)).status
      ).toBe(404);
      expect(
        (await call('POST', `/tenants/${uuidv7()}/invitations/${member.operatorId}/send`)).status
      ).toBe(404);
      expect((await call('POST', `/tenants/${tenant.id}/invitations/nope/send`)).status).toBe(400);

      const { items: audit } = await rt.invoker.run(useCases.listAudit, admin, {
        operation: 'platform.invitation.send',
        limit: 10,
      });
      expect(audit).toMatchObject([
        {
          actorKind: 'platform',
          actorId: tokenFingerprint(TOKEN),
          result: 'ok',
          subjectId: member.operatorId,
        },
      ]);

      // A suspended site sends no invitation.
      await call('PUT', `/tenants/${tenant.id}/status`, { status: 'suspended' });
      expect((await call('POST', send)).status).toBe(403);
      expect(await events()).toBe(1);
    } finally {
      await operatorDb.destroy();
    }
  });
  it('shows the hoster who has access to one site, and nobody of another', async () => {
    // Every line as the code writes it: the real logger scrubs addresses, which would hide one.
    const lines: string[] = [];
    const write = (message: string, fields?: unknown) =>
      void lines.push(`${message} ${JSON.stringify(fields)}`);
    const log: Logger = { debug: write, info: write, warn: write, error: write, child: () => log };
    const rt = runtime(TOKEN);
    const app = createApp({
      invoker: rt.invoker,
      authenticate: rt.authenticateApiKey,
      platform: rt.platformApi,
      observability: {
        log,
        errors: { capture() {} },
        metrics: new Metrics(),
        newRequestId: uuidv7,
        ready: async () => true,
        metricsToken: undefined,
      },
    });
    const call = (method: string, path: string, body?: unknown) =>
      app.request(`/platform${path}`, {
        method,
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const site = async (name: string) => {
      const res = await call('POST', '/tenants', {
        slug: `${name}-${run}`,
        name,
        locales: ['nl'],
      });
      const { id } = (await res.json()) as { id: string };
      made.push(id);
      return id;
    };
    const invite = (id: string, email: string, capability: 'tenant:admin' | 'content:write') =>
      rt.invoker.run(useCases.inviteMember, systemPrincipal(id, 'test'), {
        email,
        capabilities: [capability],
      });
    const mine = await site('members');
    const other = await site('members-other');
    const [admin, waiting, left, stranger] = ['admin', 'waiting', 'left', 'stranger'].map(
      (who) => `members-${who}-${run}@example.org`
    ) as [string, string, string, string];

    const first = await invite(mine, admin, 'tenant:admin');
    await rt.identity.login({
      issuer: 'https://idp.test',
      subject: admin,
      email: admin,
      emailVerified: true,
    });
    const second = await invite(mine, waiting, 'content:write');
    const gone = await invite(mine, left, 'content:write');
    await rt.invoker.run(useCases.removeMember, systemPrincipal(mine, 'test'), {
      operatorId: gone.operatorId,
    });
    // The other site has a member of its own, and shares one with this site.
    await invite(other, stranger, 'tenant:admin');
    await invite(other, waiting, 'content:write');

    const expected = {
      members: [
        { operatorId: first.operatorId, email: admin, invitationOpen: false },
        { operatorId: second.operatorId, email: waiting, invitationOpen: true },
      ],
    };
    const res = await call('GET', `/tenants/${mine}/members`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expected);

    // A suspended site still answers: the hoster may need its people then too.
    await call('PUT', `/tenants/${mine}/status`, { status: 'suspended' });
    expect(await (await call('GET', `/tenants/${mine}/members`)).json()).toEqual(expected);

    expect((await call('GET', `/tenants/${uuidv7()}/members`)).status).toBe(404);
    expect((await call('GET', '/tenants/nope/members')).status).toBe(400);
    expect((await app.request(`/platform/tenants/${mine}/members`)).status).toBe(401);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain('@example.org');
  });

  it('tells the hoster which sites belong to a login at the provider, and nothing of another', async () => {
    const lines: string[] = [];
    const write = (message: string, fields?: unknown) =>
      void lines.push(`${message} ${JSON.stringify(fields)}`);
    const log: Logger = { debug: write, info: write, warn: write, error: write, child: () => log };
    const rt = runtime(TOKEN);
    const app = createApp({
      invoker: rt.invoker,
      authenticate: rt.authenticateApiKey,
      platform: rt.platformApi,
      observability: {
        log,
        errors: { capture() {} },
        metrics: new Metrics(),
        newRequestId: uuidv7,
        ready: async () => true,
        metricsToken: undefined,
      },
    });
    const issuer = 'https://idp.test';
    const sites = (query: Record<string, string>, token = TOKEN) =>
      app.request(`/platform/operators/sites?${new URLSearchParams(query)}`, {
        headers: { authorization: `Bearer ${token}` },
      });
    const sitesOf = async (subject: string, at = issuer) => {
      const res = await sites({ issuer: at, subject });
      expect(res.status).toBe(200);
      return ((await res.json()) as { sites: unknown[] }).sites;
    };
    const store = rt.platformApi!.store;
    const site = async (name: string) => {
      const { id } = await store.create({ slug: `${name}-${run}`, name, locales: ['nl'] });
      made.push(id);
      return id;
    };
    const invite = (id: string, email: string) =>
      rt.invoker.run(useCases.inviteMember, systemPrincipal(id, 'test'), {
        email,
        capabilities: ['content:write'],
      });
    const login = (subject: string, at = issuer) =>
      rt.identity.login({
        issuer: at,
        subject,
        email: `${subject}@example.org`,
        // The other provider vouches for nothing here, so it claims no invitation.
        emailVerified: at === issuer,
      });
    const one = await site('login-one');
    const two = await site('login-two');
    const link = (name: string, tenantId: string, status = 'active') => ({
      tenantId,
      slug: `${name}-${run}`,
      name,
      status,
      adminUrl: `${new URL(rt.config.PUBLIC_BASE_URL).origin}/admin/${name}-${run}`,
    });
    const [person, colleague] = [`login-person-${run}`, `login-colleague-${run}`] as const;

    // Never logged in; then logged in without an invitation, which is nobody here.
    expect(await sitesOf(person)).toEqual([]);
    expect(await login(person)).toBeNull();
    expect(await sitesOf(person)).toEqual([]);

    // A membership of each site, and a colleague on one of them who has not come in yet. An open
    // invitation has no identity until its first login.
    await invite(two, `${person}@example.org`);
    await invite(one, `${person}@example.org`);
    await invite(two, `${colleague}@example.org`);
    expect(await sitesOf(person)).toEqual([]);
    const { id: operatorId } = (await login(person))!;
    expect(await sitesOf(person)).toEqual([link('login-one', one), link('login-two', two)]);
    expect(await sitesOf(colleague)).toEqual([]);
    await login(colleague);
    expect(await sitesOf(colleague)).toEqual([link('login-two', two)]);

    // The same subject at another provider is somebody else.
    await login(person, 'https://other.test');
    expect(await sitesOf(person, 'https://other.test')).toEqual([]);

    // A suspended site stays in the answer and says so; a membership taken away is gone at once.
    await store.setStatus(two, 'suspended');
    expect(await sitesOf(person)).toEqual([
      link('login-one', one),
      link('login-two', two, 'suspended'),
    ]);
    await rt.invoker.run(useCases.removeMember, systemPrincipal(one, 'test'), { operatorId });
    expect(await sitesOf(person)).toEqual([link('login-two', two, 'suspended')]);
    await store.eraseOperator(operatorId);
    expect(await sitesOf(person)).toEqual([]);
    expect(await sitesOf(colleague)).toEqual([link('login-two', two, 'suspended')]);

    expect((await sites({ issuer, subject: colleague }, `${TOKEN}x`)).status).toBe(401);
    // Both halves or nothing: there is no list by subject alone, and none by address.
    for (const query of [
      { subject: colleague },
      { issuer },
      { issuer, subject: '' },
      { issuer, subject: colleague, email: `${colleague}@example.org` },
    ])
      expect((await sites(query as Record<string, string>)).status).toBe(400);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain(colleague);
  });

  it('registers the removal of a suspended site, and only the operator connection removes it (ADR 015 rule 7)', async () => {
    const rt = runtime(TOKEN);
    const app = appOf(rt);
    const call = (method: string, path: string, body?: unknown) =>
      app.request(`/platform${path}`, {
        method,
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const slug = `plat-gone-${run}`;
    const tenant = (await (
      await call('POST', '/tenants', { slug, name: 'Gone', locales: ['nl'] })
    ).json()) as { id: string };
    const admin = systemPrincipal(tenant.id, 'platform-test');
    await rt.uow.run(admin, (ctx) => ctx.forms.insert(probeForm(uuidv7())));

    // An active site is refused, as is an unknown one and a body with anything else in it.
    expect((await call('POST', `/tenants/${tenant.id}/delete`, {})).status).toBe(409);
    expect((await call('POST', `/tenants/${uuidv7()}/delete`, {})).status).toBe(404);
    await call('PUT', `/tenants/${tenant.id}/status`, { status: 'suspended' });
    expect((await call('POST', `/tenants/${tenant.id}/delete`, { slug })).status).toBe(400);

    const asked = await call('POST', `/tenants/${tenant.id}/delete`, {});
    expect(asked.status).toBe(202);
    expect(await asked.json()).toMatchObject({
      tenantId: tenant.id,
      slug,
      requestedBy: tokenFingerprint(TOKEN),
      eraseOperators: false,
      appliedAt: null,
      revokedAt: null,
    });
    // Asking removes nothing: the fronts hold no role that deletes.
    expect((await call('GET', `/tenants/${tenant.id}`)).status).toBe(200);
    expect(await (await call('GET', '/removals')).json()).toMatchObject({
      removals: expect.arrayContaining([expect.objectContaining({ tenantId: tenant.id })]),
    });

    const operatorDb = createDb(env['DATABASE_URL']!);
    try {
      const done = await removeRegisteredTenants(
        {
          uow: rt.uow,
          operatorDb,
          blobs: new MemoryBlobStore(),
          by: () => ({ actorId: 'worker', hasher: new FakeInputHasher() }),
          log: noopLogger,
        },
        tenant.id
      );
      expect(done.removed).toMatchObject([{ tenantId: tenant.id, slug, operators: 0 }]);
    } finally {
      await operatorDb.destroy();
    }
    expect((await call('GET', `/tenants/${tenant.id}`)).status).toBe(404);
    // The slug is held, until the removal is revoked.
    const taken = await call('POST', '/tenants', { slug, name: 'Again', locales: ['nl'] });
    expect(taken.status).toBe(409);
    const revoked = await call('POST', `/removals/${tenant.id}/revoke`);
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toMatchObject({
      tenantId: tenant.id,
      revokedAt: expect.any(String),
    });
    expect((await call('POST', `/removals/${tenant.id}/revoke`)).status).toBe(404);
    const again = await call('POST', '/tenants', { slug, name: 'Again', locales: ['nl'] });
    expect(again.status).toBe(201);
    made.push(((await again.json()) as { id: string }).id);
  });
});

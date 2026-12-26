import { describe, expect, it } from 'vitest';
import {
  Invoker,
  SupporterEvent,
  buildRegistry,
  ingest,
  requiredCapabilities,
  systemPrincipal,
  useCases,
  type KeyCapability,
  type UseCase,
} from '@mycel/core';
import {
  FakeClock,
  MemoryIdentityStore,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  principal,
  probeTenant,
} from '@mycel/core/testing';
import { createApp } from './app.js';
import { createAuthenticator } from './auth.js';

async function setup() {
  const clock = new FakeClock();
  const uow = new MemoryUnitOfWork({ clock });
  const identity = new MemoryIdentityStore(uow.store, new MemoryTenants([probeTenant(TENANT)]));
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = systemPrincipal(TENANT, 'test');
  const key = await invoker.run(useCases.createKey, admin, {
    name: 'test',
    capabilities: ['content:read'],
  });
  const auth = createAuthenticator({
    identity,
    uow,
    clock,
    agentToken: key.token,
    sessionId: 'session-1',
  });
  const app = createApp({ invoker, authenticate: auth.authenticateApiKey });
  const lastUsed = async () =>
    (await invoker.run(useCases.listKeys, admin, {})).keys[0]?.lastUsedAt ?? null;
  return { clock, uow, invoker, admin, key, auth, app, lastUsed };
}

describe('API keys from the table', () => {
  it('builds the principal from the row: its tenant, its id, its capabilities', async () => {
    const { auth, key } = await setup();
    expect(await auth.authenticateApiKey(`Bearer ${key.token}`)).toEqual(
      principal({ actor: { kind: 'api-key', keyId: key.id }, capabilities: ['content:read'] })
    );
    expect(await auth.agentPrincipal()).toEqual(
      principal({
        actor: { kind: 'agent', sessionId: 'session-1', keyId: key.id },
        capabilities: ['content:read'],
      })
    );
  });

  it('refuses unknown and revoked keys, over HTTP and for the agent, without a restart', async () => {
    const { app, auth, key, invoker, admin } = await setup();
    const get = (token: string) =>
      app.request('/v1/tenant.key.list', { headers: { authorization: `Bearer ${token}` } });
    expect((await get('mycel_nope')).status).toBe(401);
    // The key's own capabilities: content:read is not tenant:admin.
    expect((await get(key.token)).status).toBe(403);

    await invoker.run(useCases.revokeKey, admin, { id: key.id });
    expect((await get(key.token)).status).toBe(401);
    await expect(auth.agentPrincipal()).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('touches last_used_at after authenticating, at most once a minute', async () => {
    const { auth, key, clock, lastUsed } = await setup();
    expect(await lastUsed()).toBeNull();
    await auth.authenticateApiKey(`Bearer ${key.token}`);
    await new Promise((r) => setTimeout(r, 0));
    const first = await lastUsed();
    expect(first).toBe(clock.now().toISOString());
    clock.advance(30_000);
    await auth.authenticateApiKey(`Bearer ${key.token}`);
    await new Promise((r) => setTimeout(r, 0));
    expect(await lastUsed()).toBe(first);
    clock.advance(31_000);
    await auth.agentPrincipal();
    await new Promise((r) => setTimeout(r, 0));
    expect(await lastUsed()).toBe(clock.now().toISOString());
  });

  it('an agent without MYCEL_API_KEY gets a tool error, not a principal', async () => {
    const uow = new MemoryUnitOfWork();
    const bare = createAuthenticator({
      identity: new MemoryIdentityStore(uow.store, new MemoryTenants()),
      uow,
      clock: new FakeClock(),
      sessionId: 's',
    });
    await expect(bare.agentPrincipal()).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('the per-person export over HTTP', () => {
  it('answers a key that may, and nobody else', async () => {
    const { app, uow, invoker, admin } = await setup();
    const { id } = await uow.run(admin, async (ctx) => {
      await ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: 'record-over-http',
          type: 'newsletter.subscribed',
          email: 'noor@example.org',
          occurred_at: ctx.clock.now().toISOString(),
          source: 'test',
          source_site: 'urn:mycel:test',
          source_ref: 'record-over-http',
          props: { list: 'news' },
        })
      );
      return (await ctx.supporters.getProjection('noor@example.org'))!;
    });
    const ask = async (token?: string) => {
      const response = await app.request('/v1/supporter.record.export', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ supporterId: id }),
      });
      return { status: response.status, text: await response.text() };
    };
    const key = (capabilities: KeyCapability[]) =>
      invoker.run(useCases.createKey, admin, { name: 'record', capabilities });
    const all: KeyCapability[] = requiredCapabilities(
      useCases.exportSupporterRecord as unknown as UseCase
    ) as KeyCapability[];
    const allowed = await key(all);
    const answer = await ask(allowed.token);
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.text)).toMatchObject({ id, supporter: { email: 'noor@example.org' } });

    // Each right on its own is needed: a file with a part missing would look complete.
    for (const missing of all) {
      const partial = await key(all.filter((c) => c !== missing));
      expect((await ask(partial.token)).status, missing).toBe(403);
    }
    const anonymous = await ask();
    expect(anonymous.status).toBe(401);
    await invoker.run(useCases.revokeKey, admin, { id: allowed.id });
    const revoked = await ask(allowed.token);
    expect(revoked.status).toBe(401);
    expect(anonymous.text + revoked.text).not.toContain('noor');

    const audit = await invoker.run(useCases.listAudit, admin, {
      operation: 'supporter.record.export',
    });
    expect(audit.items.filter((e) => e.result === 'ok')).toMatchObject([{ subjectId: id }]);
  });
});

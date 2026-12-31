// A key the hoster issues for one site, in memory: what it may do, when it stops, and who may end
// it. Over HTTP and Postgres, with the audit rows: packages/api/src/tenants/platform-key.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { grants, systemPrincipal } from '../principal.js';
import {
  FakeClock,
  MemoryIdentityStore,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  expectCode,
  probeTenant,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { agentPrincipalFor, apiKeyPrincipal } from './authenticate.js';
import {
  HOSTER_KEY_CAPABILITIES,
  HosterKeyInput,
  issueHosterKey,
  revokeHosterKey,
} from './hoster-keys.js';

const BY = { actorId: 'token-fp', requestId: 'req-1' };
const MINUTE = 60_000;

describe('a key the hoster issues for one site', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let identity: MemoryIdentityStore;
  let invoker: Invoker;
  const platform = systemPrincipal(TENANT, 'platform');
  const issue = (input: object = {}) =>
    uow.run(platform, (ctx) =>
      issueHosterKey(ctx, HosterKeyInput.parse({ name: 'Builder', ...input }), BY)
    );
  const revoke = (id: string) => uow.run(platform, (ctx) => revokeHosterKey(ctx, id, BY));
  const enters = async (token: string) => [
    (await apiKeyPrincipal(identity, `Bearer ${token}`, clock.now())) !== null,
    (await agentPrincipalFor(identity, token, 'session', clock.now())) !== null,
  ];

  beforeEach(() => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
    const tenants = new MemoryTenants([probeTenant(TENANT)]);
    identity = new MemoryIdentityStore(uow.store, tenants, clock, uow.ids);
    invoker = new Invoker(buildRegistry(), uow);
  });

  it('reaches nothing about supporters, submissions, mail, money, connections or the team', () => {
    // Spelled out, so a use case that moves under one of the six rights is looked at here.
    const reached = buildRegistry()
      .list()
      .filter((u) => u.requires && grants(HOSTER_KEY_CAPABILITIES, u.requires))
      .map((u) => u.name);
    expect(reached).toContain('content.item.publish');
    // All that `forms:write` opens by itself: what a visitor does too, and reading nothing back.
    const byForms = buildRegistry()
      .list()
      .filter((u) => u.requires === 'forms:write')
      .map((u) => u.name);
    expect(byForms.sort()).toEqual(['form.submit', 'mailing.opt_in.confirm', 'mailing.opt_in.get']);
    const closed =
      /^(supporter|connection|audit|ops)\.|^form\.(submission|mail|feed|delivery)|^mailing\..*\.(send|schedule)$|^tenant\.(key|member|invitation|visibility|export|hostname)\./;
    expect(reached.filter((name) => closed.test(name))).toEqual([]);
  });

  it('lets nobody choose the rights or an end beyond a day', () => {
    for (const wrong of [
      { capabilities: ['tenant:admin'] },
      { expiresInMinutes: 0 },
      { expiresInMinutes: 1441 },
      { expiresInMinutes: null },
      { name: ' ' },
    ])
      expect(HosterKeyInput.safeParse({ name: 'Builder', ...wrong }).success).toBe(false);
  });

  it('works for an hour unless told otherwise, over HTTP and as an agent, and then stops', async () => {
    const hour = await issue();
    const short = await issue({ expiresInMinutes: 5 });
    expect(await enters(short.token)).toEqual([true, true]);
    clock.advance(5 * MINUTE);
    expect(await enters(short.token)).toEqual([false, false]);
    clock.advance(55 * MINUTE - 1);
    expect(await enters(hour.token)).toEqual([true, true]);
    clock.advance(1);
    expect(await enters(hour.token)).toEqual([false, false]);
    // Work that asks later whether the key may still do this gets the same answer.
    expect(
      await uow.run(platform, (ctx) => ctx.apiKeys.lockActive(hour.id, clock.now()))
    ).toBeNull();
  });

  it('is in the list of the site, whose administrator can end it', async () => {
    const { id, token, expiresAt } = await issue();
    const admin = systemPrincipal(TENANT, 'test');
    const { keys } = await invoker.run(useCases.listKeys, admin, {});
    expect(keys).toMatchObject([{ id, name: 'Builder', expiresAt, revokedAt: null }]);
    expect(JSON.stringify(keys)).not.toContain(token);
    await invoker.run(useCases.revokeKey, admin, { id });
    expect(await enters(token)).toEqual([false, false]);
  });

  it('is revoked once however often it is asked, and a key of the site itself is not', async () => {
    const { id, token } = await issue();
    expect([await revoke(id), await revoke(id)]).toEqual([{ id }, { id }]);
    expect(await enters(token)).toEqual([false, false]);
    const audited = await uow.run(platform, (ctx) => ctx.audit.list({ limit: 10 }));
    expect(audited.map((r) => [r.operation, r.subjectId, r.actorId]).sort()).toEqual([
      ['platform.key.issue', id, 'token-fp'],
      ['platform.key.revoke', id, 'token-fp'],
    ]);

    const own = await invoker.run(useCases.createKey, systemPrincipal(TENANT, 'test'), {
      name: 'Own',
      capabilities: ['content:read'],
    });
    await expectCode(revoke(own.id), 'not_found');
    expect(await enters(own.token)).toEqual([true, true]);
  });

  it('is refused for a suspended site, where revoking still works', async () => {
    const { id } = await issue();
    const suspended = { ...platform, tenantStatus: 'suspended' as const };
    await expectCode(
      uow.run(suspended, (ctx) =>
        issueHosterKey(ctx, HosterKeyInput.parse({ name: 'Builder' }), BY)
      ),
      'suspended'
    );
    expect(await uow.run(suspended, (ctx) => revokeHosterKey(ctx, id, BY))).toEqual({ id });
  });

  it("is known as the hoster's on both fronts, and a key of the site itself is not", async () => {
    const mark = async (token: string) => [
      (await apiKeyPrincipal(identity, `Bearer ${token}`, clock.now()))?.principal.issuedByHoster,
      (await agentPrincipalFor(identity, token, 'session', clock.now()))?.principal.issuedByHoster,
    ];
    expect(await mark((await issue()).token)).toEqual([true, true]);
    const own = await invoker.run(useCases.createKey, systemPrincipal(TENANT, 'test'), {
      name: 'Own',
      capabilities: [...HOSTER_KEY_CAPABILITIES],
    });
    expect(await mark(own.token)).toEqual([undefined, undefined]);
  });
});

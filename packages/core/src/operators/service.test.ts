import { beforeEach, describe, expect, it } from 'vitest';
import {
  Invoker,
  TOKEN_PATTERN,
  agentPrincipalFor,
  apiKeyPrincipal,
  buildRegistry,
  hashApiKey,
  operatorAccess,
  operatorPrincipal,
  systemPrincipal,
  useCases,
  type Principal,
  type UnitOfWork,
} from '../index.js';
import {
  FakeClock,
  MemoryIdentityStore,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  expectCode,
  principal,
  probeTenant,
} from '../testing/index.js';

const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const ISSUER = 'https://idp.example';

describe('members and keys', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let identity: MemoryIdentityStore;
  let invoker: Invoker;
  const system = systemPrincipal(TENANT, 'test');

  beforeEach(() => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
    identity = new MemoryIdentityStore(
      uow.store,
      new MemoryTenants([probeTenant(TENANT), { ...probeTenant(OTHER), slug: 'other' }]),
      clock,
      uow.ids
    );
    invoker = new Invoker(buildRegistry(), uow);
  });

  /** Invite, then log in with a verified address: the operator's admin principal. */
  async function loggedIn(email: string, caps: Principal['capabilities'] = ['tenant:admin']) {
    await invoker.run(useCases.inviteMember, system, { email, capabilities: caps });
    const op = (await identity.login({
      issuer: ISSUER,
      subject: `sub-${email}`,
      email,
      emailVerified: true,
    }))!;
    const principal = await operatorPrincipal(identity, { operatorId: op.id }, TENANT);
    return { op, principal: principal! };
  }

  describe('invite', () => {
    it('creates a pending member, normalising the address', async () => {
      const m = await invoker.run(useCases.inviteMember, system, {
        email: '  Editor@Example.ORG ',
        capabilities: ['content:write'],
      });
      expect(m).toMatchObject({ email: 'editor@example.org', pending: true, name: null });
      expect((await invoker.run(useCases.listMembers, system, {})).members).toHaveLength(1);
    });

    it('reuses the pending operator across tenants', async () => {
      const a = await invoker.run(useCases.inviteMember, system, {
        email: 'x@example.org',
        capabilities: ['content:read'],
      });
      const b = await invoker.run(useCases.inviteMember, systemPrincipal(OTHER, 'test'), {
        email: 'x@example.org',
        capabilities: ['content:read'],
      });
      expect(b.operatorId).toBe(a.operatorId);
      expect(uow.store.operators.size).toBe(1);
    });

    it('goes to the operator who logged in with that verified address', async () => {
      identity.pending('known@example.org');
      const op = (await identity.login({
        issuer: ISSUER,
        subject: 's1',
        email: 'known@example.org',
        emailVerified: true,
        name: 'Known',
      }))!;
      const m = await invoker.run(useCases.inviteMember, system, {
        email: 'known@example.org',
        capabilities: ['content:read'],
      });
      expect(m).toMatchObject({ operatorId: op.id, pending: false, name: 'Known' });
    });

    it('never goes to an operator whose address is unverified', async () => {
      identity.pending('first@example.org');
      const claims = { issuer: ISSUER, subject: 's1', emailVerified: true };
      await identity.login({ ...claims, email: 'first@example.org' });
      const op = (await identity.login({
        ...claims,
        email: 'claimed@example.org',
        emailVerified: false,
      }))!;
      const m = await invoker.run(useCases.inviteMember, system, {
        email: 'claimed@example.org',
        capabilities: ['content:read'],
      });
      expect(m.operatorId).not.toBe(op.id);
      expect(m.pending).toBe(true);
    });

    it('refuses an address several verified operators share', async () => {
      // Two invited people whose accounts later moved to one address.
      for (const subject of ['s1', 's2']) {
        const claims = { issuer: ISSUER, subject, emailVerified: true };
        identity.pending(`${subject}@example.org`);
        await identity.login({ ...claims, email: `${subject}@example.org` });
        await identity.login({ ...claims, email: 'shared@example.org' });
      }
      await expectCode(
        invoker.run(useCases.inviteMember, system, {
          email: 'shared@example.org',
          capabilities: ['content:read'],
        }),
        'conflict'
      );
    });

    it('refuses an existing member with conflict', async () => {
      const input = { email: 'x@example.org', capabilities: ['content:read' as const] };
      await invoker.run(useCases.inviteMember, system, input);
      await expectCode(invoker.run(useCases.inviteMember, system, input), 'conflict');
    });

    it('rejects an empty or repeated capability list', async () => {
      for (const capabilities of [[], ['content:read', 'content:read']])
        await expectCode(
          invoker.run(useCases.inviteMember, system, {
            email: 'x@example.org',
            capabilities: capabilities as never,
          }),
          'invalid_input'
        );
    });
  });

  describe('member names', () => {
    it('names members who logged in, and leaves an open invitation out', async () => {
      await invoker.run(useCases.inviteMember, system, {
        email: 'named@example.org',
        capabilities: ['content:write'],
      });
      const named = (await identity.login({
        issuer: ISSUER,
        subject: 'named',
        email: 'named@example.org',
        emailVerified: true,
        name: 'Named',
      }))!;
      const { op: nameless } = await loggedIn('nameless@example.org', ['content:write']);
      const invited = await invoker.run(useCases.inviteMember, system, {
        email: 'invited@example.org',
        capabilities: ['content:write'],
      });
      expect(invited.pending).toBe(true);

      // Any reader of content may ask, so this is the widest audience the answer reaches.
      const reader = principal({ capabilities: ['content:read'] });
      const { members } = await invoker.run(useCases.listMemberNames, reader, {});
      expect(members).toHaveLength(2);
      expect(members).toEqual(
        expect.arrayContaining([
          { operatorId: named.id, label: 'Named' },
          // No name on the account: the address, as revisions showed it before.
          { operatorId: nameless.id, label: 'nameless@example.org' },
        ])
      );
      expect(JSON.stringify(members)).not.toContain('invited@example.org');
      expect(members.map((m) => m.operatorId)).not.toContain(invited.operatorId);
    });
  });

  describe('login', () => {
    it('claims the pending invitation only with a verified address', async () => {
      const invited = await invoker.run(useCases.inviteMember, system, {
        email: 'new@example.org',
        capabilities: ['content:write'],
      });
      const unverified = await identity.login({
        issuer: ISSUER,
        subject: 'a',
        email: 'new@example.org',
        emailVerified: false,
      });
      expect(unverified).toBeNull();

      const verified = (await identity.login({
        issuer: ISSUER,
        subject: 'b',
        email: 'NEW@example.org',
        emailVerified: true,
        name: 'New',
      }))!;
      expect(verified.id).toBe(invited.operatorId);
      expect(await identity.membershipsOf(verified.id)).toEqual([
        { tenantId: TENANT, slug: 'probe', name: 'Probe', capabilities: ['content:write'] },
      ]);
      const sitesOf = (issuer: string, subject: string) => identity.sitesOf({ issuer, subject });
      expect(await sitesOf(ISSUER, 'b')).toEqual([
        { tenantId: TENANT, slug: 'probe', name: 'Probe', status: 'active' },
      ]);
      expect(await sitesOf(ISSUER, 'a')).toEqual([]);
      expect(await sitesOf('https://elsewhere.test', 'b')).toEqual([]);
    });

    it('is nobody without an invitation, and stores nothing', async () => {
      for (const emailVerified of [true, false])
        expect(
          await identity.login({
            issuer: ISSUER,
            subject: 'stranger',
            email: 'stranger@example.org',
            emailVerified,
            name: 'Stranger',
          })
        ).toBeNull();
      expect(uow.store.operators.size).toBe(0);
      expect(await identity.sitesOf({ issuer: ISSUER, subject: 'stranger' })).toEqual([]);
    });

    it('keys on (issuer, subject): a changed address follows the operator, its proof does not', async () => {
      identity.pending('old@example.org');
      const first = (await identity.login({
        issuer: ISSUER,
        subject: 's',
        email: 'old@example.org',
        emailVerified: true,
      }))!;
      clock.advance(1000);
      const moved = (await identity.login({
        issuer: ISSUER,
        subject: 's',
        email: 'new@example.org',
        emailVerified: false,
      }))!;
      expect(moved.id).toBe(first.id);
      expect(moved.email).toBe('new@example.org');
      expect(moved.emailVerifiedAt).toBeNull();

      const reverified = (await identity.login({
        issuer: ISSUER,
        subject: 's',
        email: 'new@example.org',
        emailVerified: true,
      }))!;
      expect(reverified.emailVerifiedAt).toBe(clock.now().toISOString());
      // Same subject at another issuer is another person, and nobody invited that one.
      const other = await identity.login({
        issuer: 'https://other.example',
        subject: 's',
        email: 'new@example.org',
        emailVerified: true,
      });
      expect(other).toBeNull();
    });

    it('a second verified subject with the same address does not take over a claimed invitation', async () => {
      const { op } = await loggedIn('a@example.org');
      const second = await identity.login({
        issuer: ISSUER,
        subject: 'another',
        email: 'a@example.org',
        emailVerified: true,
      });
      expect(second).toBeNull();
      expect(await identity.membershipsOf(op.id)).toHaveLength(1);
    });
  });

  describe('the last admin', () => {
    it('cannot remove or demote themselves; another admin can be removed', async () => {
      const { op, principal } = await loggedIn('a@example.org');
      await expectCode(
        invoker.run(useCases.removeMember, principal, { operatorId: op.id }),
        'conflict'
      );
      await expectCode(
        invoker.run(useCases.updateMember, principal, {
          operatorId: op.id,
          capabilities: ['content:write'],
        }),
        'conflict'
      );
      const b = await loggedIn('b@example.org');
      await invoker.run(useCases.removeMember, principal, { operatorId: b.op.id });
      await invoker.run(useCases.updateMember, principal, {
        operatorId: op.id,
        capabilities: ['tenant:admin', 'content:write'],
      });
    });

    it('answers not_found for a non-member', async () => {
      await expectCode(
        invoker.run(useCases.removeMember, system, {
          operatorId: '01900000-0000-7000-8000-0000000000ff',
        }),
        'not_found'
      );
    });
  });

  describe('keys', () => {
    it('creates a token of the documented form, stores only its hash, and lists without it', async () => {
      const { principal } = await loggedIn('a@example.org');
      const created = await invoker.run(useCases.createKey, principal, {
        name: 'Sync',
        capabilities: ['supporters:read'],
      });
      expect(created.token).toMatch(TOKEN_PATTERN);
      expect(created.prefix).toBe(created.token.slice(0, 12));
      const stored = [...uow.store.for(TENANT).apiKeys.values()][0]!;
      expect(stored.keyHash).toBe(await hashApiKey(created.token));
      expect(JSON.stringify(stored)).not.toContain(created.token);

      const { keys } = await invoker.run(useCases.listKeys, principal, {});
      expect(keys).toEqual([
        expect.objectContaining({
          id: created.id,
          prefix: created.prefix,
          capabilities: ['supporters:read'],
          createdBy: principal.actor,
          revokedAt: null,
        }),
      ]);
      expect(JSON.stringify(keys)).not.toContain(created.token);
    });

    it('never gives a key tenant:admin', async () => {
      await expectCode(
        invoker.run(useCases.createKey, system, {
          name: 'Root',
          capabilities: ['tenant:admin'] as never,
        }),
        'invalid_input'
      );
    });

    it('authenticates a key with its own capabilities until it is revoked', async () => {
      const { token, id } = await invoker.run(useCases.createKey, system, {
        name: 'Sync',
        capabilities: ['content:read', 'forms:read'],
      });
      const auth = await apiKeyPrincipal(identity, `Bearer ${token}`, clock.now());
      expect(auth?.principal).toEqual(
        principal({
          actor: { kind: 'api-key', keyId: id },
          capabilities: ['content:read', 'forms:read'],
        })
      );
      const agent = await agentPrincipalFor(identity, token, 'session-1', clock.now());
      expect(agent?.principal.actor).toEqual({ kind: 'agent', sessionId: 'session-1', keyId: id });

      expect(await apiKeyPrincipal(identity, 'Bearer mycel_unknown', clock.now())).toBeNull();
      expect(await apiKeyPrincipal(identity, token, clock.now())).toBeNull();
      expect(await apiKeyPrincipal(identity, undefined, clock.now())).toBeNull();

      await invoker.run(useCases.revokeKey, system, { id });
      expect(await apiKeyPrincipal(identity, `Bearer ${token}`, clock.now())).toBeNull();
      expect(await agentPrincipalFor(identity, token, 'session-1', clock.now())).toBeNull();
      await expectCode(invoker.run(useCases.revokeKey, system, { id }), 'not_found');
    });

    it('revokes the keys of a removed member, and those a demotion leaves uncovered', async () => {
      const a = await loggedIn('a@example.org');
      const b = await loggedIn('b@example.org');
      const make = (name: string, capabilities: ('content:read' | 'mailing:send')[]) =>
        invoker.run(useCases.createKey, b.principal, { name, capabilities });
      const narrow = await make('narrow', ['content:read']);
      const wide = await make('wide', ['content:read', 'mailing:send']);
      const bySystem = await invoker.run(useCases.createKey, system, {
        name: 'seed',
        capabilities: ['mailing:send'],
      });

      const demoted = await invoker.run(useCases.updateMember, a.principal, {
        operatorId: b.op.id,
        capabilities: ['content:read'],
      });
      expect(demoted.revokedKeys).toBe(1);
      expect(await apiKeyPrincipal(identity, `Bearer ${wide.token}`, clock.now())).toBeNull();
      expect(await apiKeyPrincipal(identity, `Bearer ${narrow.token}`, clock.now())).not.toBeNull();

      const removed = await invoker.run(useCases.removeMember, a.principal, {
        operatorId: b.op.id,
      });
      expect(removed.revokedKeys).toBe(1);
      expect(await apiKeyPrincipal(identity, `Bearer ${narrow.token}`, clock.now())).toBeNull();
      expect(
        await apiKeyPrincipal(identity, `Bearer ${bySystem.token}`, clock.now())
      ).not.toBeNull();
    });
  });

  describe('acting under the membership lock (TODO #20a)', () => {
    it('refuses an operator whose principal predates their removal', async () => {
      const a = await loggedIn('a@example.org');
      const b = await loggedIn('b@example.org');
      await invoker.run(useCases.removeMember, a.principal, { operatorId: b.op.id });
      await expectCode(
        invoker.run(useCases.createKey, b.principal, {
          name: 'stale',
          capabilities: ['content:read'],
        }),
        'forbidden'
      );
      // Nor can they invite themselves back or change another member.
      await expectCode(
        invoker.run(useCases.inviteMember, b.principal, {
          email: 'b@example.org',
          capabilities: ['tenant:admin'],
        }),
        'forbidden'
      );
      await expectCode(
        invoker.run(useCases.updateMember, b.principal, {
          operatorId: a.op.id,
          capabilities: ['content:read'],
        }),
        'forbidden'
      );
      expect(uow.store.for(TENANT).apiKeys.size).toBe(0);
    });

    it('refuses an operator who no longer holds tenant:admin', async () => {
      const a = await loggedIn('a@example.org');
      const b = await loggedIn('b@example.org');
      await invoker.run(useCases.updateMember, a.principal, {
        operatorId: b.op.id,
        capabilities: ['content:write'],
      });
      await expectCode(
        invoker.run(useCases.createKey, b.principal, {
          name: 'stale',
          capabilities: ['content:write'],
        }),
        'forbidden'
      );
      await expectCode(
        invoker.run(useCases.removeMember, b.principal, { operatorId: a.op.id }),
        'forbidden'
      );
    });

    it('lets background work through, and refuses a key that claims tenant:admin', async () => {
      await invoker.run(useCases.createKey, system, {
        name: 'seed',
        capabilities: ['content:read'],
      });
      const forged = principal({
        actor: { kind: 'api-key', keyId: '01900000-0000-7000-8000-0000000000aa' },
      });
      await expectCode(
        invoker.run(useCases.createKey, forged, { name: 'k', capabilities: ['content:read'] }),
        'forbidden'
      );
      await expectCode(
        invoker.run(useCases.inviteMember, forged, {
          email: 'c@example.org',
          capabilities: ['content:read'],
        }),
        'forbidden'
      );
    });

    it('a removal that waits for a key in flight revokes it', async () => {
      const a = await loggedIn('a@example.org');
      const b = await loggedIn('b@example.org');
      // Hold b's key at its insert, after its lock and its re-read of the membership.
      let reached!: () => void;
      const atInsert = new Promise<void>((r) => (reached = r));
      let release!: () => void;
      const released = new Promise<void>((r) => (release = r));
      const holding: UnitOfWork = {
        run: (p, fn) =>
          uow.run(p, (ctx) =>
            fn({
              ...ctx,
              apiKeys: {
                ...ctx.apiKeys,
                async insert(key) {
                  reached();
                  await released;
                  await ctx.apiKeys.insert(key);
                },
              },
            })
          ),
      };
      const creating = new Invoker(buildRegistry(), holding).run(useCases.createKey, b.principal, {
        name: 'race',
        capabilities: ['content:write'],
      });
      await atInsert;
      let removedYet = false;
      const removing = invoker
        .run(useCases.removeMember, a.principal, { operatorId: b.op.id })
        .finally(() => (removedYet = true));
      await new Promise((r) => setTimeout(r, 10));
      expect(removedYet).toBe(false);
      release();
      const [key, removed] = await Promise.all([creating, removing]);
      expect(removed.revokedKeys).toBe(1);
      expect(await apiKeyPrincipal(identity, `Bearer ${key.token}`, clock.now())).toBeNull();
    });
  });

  describe('operator principal', () => {
    it('comes from the membership of the tenant in the URL and nothing else', async () => {
      const { op } = await loggedIn('a@example.org', ['content:write']);
      const who = { operatorId: op.id };
      expect(await operatorPrincipal(identity, who, TENANT)).toEqual(
        principal({
          actor: { kind: 'operator', operatorId: op.id },
          capabilities: ['content:write'],
        })
      );
      expect(await operatorPrincipal(identity, who, OTHER)).toBeNull();
    });

    it('needs a second login step only where the tenant asks for one, from the next request', async () => {
      const { op } = await loggedIn('a@example.org');
      const one = { operatorId: op.id, secondStep: false };
      const two = { operatorId: op.id, secondStep: true };
      const admitted = { tenantId: TENANT, actor: { kind: 'operator', operatorId: op.id } };
      // By default, so on a self-host, one step is enough.
      expect(await operatorAccess(identity, one, TENANT)).toMatchObject(admitted);

      uow.store.setAccess(TENANT, { entitlements: { single_step_login: false } });
      expect(await operatorAccess(identity, one, TENANT)).toBe('second_step_required');
      expect(await operatorPrincipal(identity, one, TENANT)).toBeNull();
      // A caller that leaves the step out does not get in by leaving it out.
      expect(await operatorPrincipal(identity, { operatorId: op.id }, TENANT)).toBeNull();
      expect(await operatorAccess(identity, two, TENANT)).toMatchObject(admitted);
      // Who is no member is told that, not what the site asks of its members.
      expect(await operatorAccess(identity, two, OTHER)).toBe('not_a_member');
      uow.store.setAccess(OTHER, { entitlements: { single_step_login: false } });
      expect(await operatorAccess(identity, one, OTHER)).toBe('not_a_member');

      uow.store.setAccess(TENANT, { entitlements: {} });
      expect(await operatorAccess(identity, one, TENANT)).toMatchObject(admitted);
    });

    it('is refused the member use cases without tenant:admin', async () => {
      const { principal } = await loggedIn('a@example.org', ['content:write']);
      await expectCode(invoker.run(useCases.listMembers, principal, {}), 'forbidden');
    });
  });
});

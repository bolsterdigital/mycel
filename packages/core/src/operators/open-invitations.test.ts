// Invitations that wait for the hoster, in memory: with the installation's setting an operator's
// invitation and "send again" publish nothing, the hoster reads who waits and lets one mail go,
// and without the setting everything is as it was. The mail itself is invite-mail.test.ts; the
// route and the audit row over Postgres are packages/api/src/platform.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { systemPrincipal, type Principal } from '../principal.js';
import { operatorPrincipal } from './authenticate.js';
import {
  FakeClock,
  MemoryIdentityStore,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  expectCode,
  memoryPlatform,
  probeTenant,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { inviteMailSubscriber } from './mail.js';
import { MEMBER_INVITED } from './model.js';
import { listOpenInvitations, listSiteMembers, releaseInvitation } from './open-invitations.js';

const HOUR = 60 * 60 * 1000;
const BY = { actorId: 'token-fp', requestId: 'req-1' };

describe('invitations that wait for the hoster', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let identity: MemoryIdentityStore;
  let invoker: Invoker;
  let mailer: MemoryMailer;
  let admin: Principal;
  const system = systemPrincipal(TENANT, 'test');
  const platform = systemPrincipal(TENANT, 'platform');

  /** A site with one logged-in administrator, on an installation that holds invitations or not. */
  const setup = async (invitationsAwaitHoster: boolean) => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({
      clock,
      platform: { ...memoryPlatform, invitationsAwaitHoster },
    });
    const tenants = new MemoryTenants([probeTenant(TENANT)]);
    identity = new MemoryIdentityStore(uow.store, tenants, clock, uow.ids);
    invoker = new Invoker(buildRegistry(), uow);
    mailer = new MemoryMailer();
    const deps = {
      mailer,
      signer: uow.signer,
      clock,
      tenants,
      uow,
      from: { email: 'noreply@example.org' },
      platform: uow.platform,
    };
    deliver = () => uow.drain([inviteMailSubscriber(deps)]);
    // The first administrator is the hoster's own invitation: a system act, never held.
    const first = await invoker.run(useCases.inviteMember, system, {
      email: 'admin@example.org',
      capabilities: ['tenant:admin'],
    });
    expect(first.mail).toBe('sent');
    clock.advance(1000);
    const op = await login('admin@example.org');
    admin = (await operatorPrincipal(identity, { operatorId: op.id }, TENANT))!;
    await deliver();
    mailer.sent.length = 0;
  };
  let deliver: () => Promise<unknown>;
  const login = async (email: string) =>
    (await identity.login({
      issuer: 'https://idp.example',
      subject: `sub-${email}`,
      email,
      emailVerified: true,
    }))!;
  const invite = (email: string) =>
    invoker.run(useCases.inviteMember, admin, { email, capabilities: ['content:write'] });
  const resend = (operatorId: string) =>
    invoker.run(useCases.resendInvitation, admin, { operatorId });
  const events = () => uow.store.outbox.filter((e) => e.type === MEMBER_INVITED).length;
  const open = () => uow.run(platform, listOpenInvitations);
  const release = (operatorId: string, as: Principal = platform) =>
    uow.run(as, (ctx) => releaseInvitation(ctx, operatorId, BY));

  describe('with the setting', () => {
    beforeEach(() => setup(true));

    it('holds the mail of an invitation and of "send again"', async () => {
      const before = events();
      const m = await invite('colleague@example.org');
      expect(m.mail).toBe('held');
      expect(m.pending).toBe(true);
      expect((await resend(m.operatorId)).mail).toBe('held');
      // Again and again: holding takes no turn, so nothing is refused and nothing is sent.
      expect((await resend(m.operatorId)).mail).toBe('held');
      await deliver();
      expect(events()).toBe(before);
      expect(mailer.sent).toHaveLength(0);
    });

    it('shows the hoster who waits: an address and a time, oldest first', async () => {
      const a = await invite('a@example.org');
      clock.advance(HOUR);
      const b = await invite('b@example.org');
      expect(await open()).toEqual([
        { operatorId: a.operatorId, email: 'a@example.org', invitedAt: a.invitedAt },
        { operatorId: b.operatorId, email: 'b@example.org', invitedAt: b.invitedAt },
      ]);
      // Whoever logged in since is no longer waiting; the administrator never was.
      clock.advance(1000);
      await login('a@example.org');
      expect((await open()).map((i) => i.email)).toEqual(['b@example.org']);
    });

    it('shows the hoster who has access: an address and whether they came in, oldest first', async () => {
      const a = await invite('a@example.org');
      clock.advance(HOUR);
      const b = await invite('b@example.org');
      clock.advance(1000);
      await login('a@example.org');
      const members = () => uow.run(platform, listSiteMembers);
      const adminId = (admin.actor as { operatorId: string }).operatorId;
      const first = { operatorId: adminId, email: 'admin@example.org', invitationOpen: false };
      const second = { operatorId: a.operatorId, email: 'a@example.org', invitationOpen: false };
      expect(await members()).toEqual([
        first,
        second,
        { operatorId: b.operatorId, email: 'b@example.org', invitationOpen: true },
      ]);
      // Whoever lost their membership has no access, although their account still exists.
      await invoker.run(useCases.removeMember, admin, { operatorId: b.operatorId });
      expect(await members()).toEqual([first, second]);
    });

    it('lets exactly one mail go when the hoster releases, with an audit row', async () => {
      const m = await invite('colleague@example.org');
      const released = await release(m.operatorId);
      expect(released).toEqual({
        operatorId: m.operatorId,
        email: 'colleague@example.org',
        invitedAt: m.invitedAt,
      });
      await deliver();
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0]?.to.email).toBe('colleague@example.org');
      // The hoster is not a member: the mail names no inviter.
      expect(mailer.sent[0]?.text).toContain('Je bent uitgenodigd om mee te werken aan Probe');

      const row = uow.store.for(TENANT).audit.at(-1);
      expect(row).toMatchObject({
        actorKind: 'platform',
        actorId: 'token-fp',
        operation: 'platform.invitation.send',
        result: 'ok',
        requestId: 'req-1',
        subjectId: m.operatorId,
      });
      expect(JSON.stringify(uow.store.for(TENANT).audit)).not.toContain('colleague@');

      // A repeated call the same day sends nothing more; neither does the admin's "send again".
      await expectCode(release(m.operatorId), 'conflict');
      expect((await resend(m.operatorId)).mail).toBe('held');
      await deliver();
      expect(mailer.sent).toHaveLength(1);

      clock.advance(25 * HOUR);
      await release(m.operatorId);
      await deliver();
      expect(mailer.sent).toHaveLength(2);
    });

    it('refuses to release what is not an open invitation, or for a suspended site', async () => {
      const m = await invite('colleague@example.org');
      await expectCode(release('01900000-0000-7000-8000-00000000dead'), 'not_found');
      const suspended = systemPrincipal(TENANT, 'platform', {
        ...uow.store.accessOf(TENANT),
        status: 'suspended',
      });
      await expectCode(release(m.operatorId, suspended), 'suspended');
      clock.advance(1000);
      await login('colleague@example.org');
      await expectCode(release(m.operatorId), 'conflict');
      await deliver();
      expect(mailer.sent).toHaveLength(0);
    });
  });

  describe('without the setting', () => {
    beforeEach(() => setup(false));

    it('sends the invitation at once and "send again" as before', async () => {
      const m = await invite('colleague@example.org');
      expect(m.mail).toBe('sent');
      await deliver();
      expect(mailer.sent).toHaveLength(1);
      expect((await resend(m.operatorId)).mail).toBe('sent');
      await deliver();
      expect(mailer.sent).toHaveLength(2);
      await expectCode(resend(m.operatorId), 'conflict');
    });

    it('still lets the hoster read and send, within the same one mail a day', async () => {
      const m = await invite('colleague@example.org');
      expect((await open()).map((i) => i.email)).toEqual(['colleague@example.org']);
      await release(m.operatorId);
      await expectCode(resend(m.operatorId), 'conflict');
      await deliver();
      expect(mailer.sent).toHaveLength(2);
    });
  });
});

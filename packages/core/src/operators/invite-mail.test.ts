// The invitation mail of a team member in memory: one intent per invitation, a resend
// within one per address per day, nothing once the invitation is used, withdrawn or replaced, and
// no address in the outbox. The Postgres side (RLS on the membership read, the adapter's
// `invitedAt`) is packages/db/src/operators.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { systemPrincipal, type Capability, type Principal } from '../principal.js';
import { operatorPrincipal } from './authenticate.js';
import { ROLE_PRESETS } from './roles.js';
import {
  FakeClock,
  MemoryIdentityStore,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  expectCode,
  probeTenant,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { INVITE_MAIL_SUBSCRIBER, inviteMailSource, inviteMailSubscriber } from './mail.js';
import { MEMBER_INVITED } from './model.js';

const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const HOUR = 60 * 60 * 1000;

describe('the invitation mail', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let identity: MemoryIdentityStore;
  let invoker: Invoker;
  let mailer: MemoryMailer;
  let deps: Parameters<typeof inviteMailSubscriber>[0];
  const system = systemPrincipal(TENANT, 'test');

  beforeEach(() => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
    const tenants = new MemoryTenants([
      probeTenant(TENANT),
      { ...probeTenant(OTHER), slug: 'other', name: 'Other', defaultLocale: 'en' },
    ]);
    identity = new MemoryIdentityStore(uow.store, tenants, clock, uow.ids);
    invoker = new Invoker(buildRegistry(), uow);
    mailer = new MemoryMailer();
    deps = {
      mailer,
      signer: uow.signer,
      clock,
      tenants,
      uow,
      from: { email: 'noreply@example.org', name: 'Installation' },
      platform: uow.platform,
    };
  });

  const deliver = () => uow.drain([inviteMailSubscriber(deps)]);
  const AUTHOR = [...ROLE_PRESETS[0]!.capabilities];
  const invite = (email: string, by: Principal = system, caps: Capability[] = AUTHOR) =>
    invoker.run(useCases.inviteMember, by, { email, capabilities: caps });
  const resend = (operatorId: string, by: Principal = system) =>
    invoker.run(useCases.resendInvitation, by, { operatorId });
  const intents = (tenant = TENANT) => uow.store.for(tenant).mailSends.size;
  const login = async (email: string, name: string | null = null) =>
    (await identity.login({
      issuer: 'https://idp.example',
      subject: `sub-${email}`,
      email,
      emailVerified: true,
      name,
    }))!;

  it('sends one mail per invitation, to the admin, and keeps the address out of the outbox', async () => {
    const m = await invite('editor@example.org');
    const events = uow.store.outbox.filter((e) => e.type === MEMBER_INVITED);
    expect(events).toHaveLength(1);
    expect(events[0]?.props).toEqual({ operatorId: m.operatorId });
    expect(JSON.stringify(uow.store.outbox)).not.toContain('editor@');

    await deliver();
    expect(intents()).toBe(1);
    expect(mailer.sent).toHaveLength(1);
    const [mail] = mailer.sent;
    // The team signs in at the installation, so it keeps its name here; a visitor sees the site's.
    expect(mail?.from.name).toBe('Installation');
    expect(mail?.to.email).toBe('editor@example.org');
    expect(mail?.stream).toBe('transactional');
    expect(mail?.subject).toBe('Je bent uitgenodigd voor Probe');
    expect(mail?.text).toContain('als auteur');
    expect(mail?.text).toContain(`${new URL(uow.platform.platformOrigin).origin}/admin/probe`);
    expect(mail?.html).toContain('lang="nl"');
    expect(
      JSON.stringify([...uow.store.for(TENANT).mailSends.values(), uow.store.jobs])
    ).not.toContain('editor@');

    // The outbox delivers the same event again: the intent is sent, so nothing more goes out.
    await inviteMailSubscriber(deps).handle(events[0]!);
    expect(mailer.sent).toHaveLength(1);
  });

  it('names the inviter and writes in the language of the site', async () => {
    await invite('admin@example.org', systemPrincipal(OTHER, 'test'), ['tenant:admin']);
    const op = await login('admin@example.org', 'Ada Admin');
    const ada = (await operatorPrincipal(identity, { operatorId: op.id }, OTHER))!;
    await invite('new@example.org', ada);
    const [event] = uow.store.outbox.filter((e) => e.tenantId === OTHER).slice(-1);
    const message = await inviteMailSource(deps)(event!);
    expect(message?.text).toContain('Ada Admin has invited you to work on Other, as author.');
    expect(message?.html).toContain('lang="en"');
    expect(message?.text).toContain('/admin/other');
  });

  it('resends once within the limit, refuses above it, and again a day later', async () => {
    const m = await invite('editor@example.org');
    await resend(m.operatorId);
    await deliver();
    expect(intents()).toBe(2);
    expect(mailer.sent).toHaveLength(2);

    await expectCode(resend(m.operatorId), 'conflict');
    await deliver();
    expect(intents()).toBe(2);

    clock.advance(25 * HOUR);
    await resend(m.operatorId);
    await deliver();
    expect(intents()).toBe(3);
  });

  it('sends nothing for an invitation that was used, withdrawn or replaced', async () => {
    const used = await invite('used@example.org');
    clock.advance(1000);
    await login('used@example.org');
    await deliver();
    expect(mailer.sent).toHaveLength(0);
    await expectCode(resend(used.operatorId), 'conflict');

    const gone = await invite('gone@example.org');
    const [goneEvent] = uow.store.outbox.slice(-1);
    await invoker.run(useCases.removeMember, system, { operatorId: gone.operatorId });
    expect(await inviteMailSource(deps)(goneEvent!)).toBeNull();
    await expectCode(resend(gone.operatorId), 'not_found');

    // Invited again: the old event stays silent, the new one sends.
    clock.advance(1000);
    await invite('gone@example.org');
    const [again] = uow.store.outbox.slice(-1);
    expect(await inviteMailSource(deps)(goneEvent!)).toBeNull();
    expect(await inviteMailSource(deps)(again!)).not.toBeNull();
  });

  it('mails an existing account added to another site, until it logs in', async () => {
    await invite('known@example.org', systemPrincipal(OTHER, 'test'));
    await login('known@example.org');
    clock.advance(1000);
    const m = await invite('known@example.org');
    expect(m.pending).toBe(false);
    const [event] = uow.store.outbox.slice(-1);
    expect(await inviteMailSource(deps)(event!)).not.toBeNull();
    clock.advance(1000);
    await login('known@example.org');
    expect(await inviteMailSource(deps)(event!)).toBeNull();
  });

  it('is managed with tenant:admin only, also through MCP', async () => {
    const m = await invite('editor@example.org');
    const registry = buildRegistry();
    const tool = registry.get('tenant.invitation.resend');
    expect(tool?.requires).toBe('tenant:admin');
    await invite('author@example.org');
    const op = await login('author@example.org');
    const author = (await operatorPrincipal(identity, { operatorId: op.id }, TENANT))!;
    await expectCode(resend(m.operatorId, author), 'forbidden');
    expect(INVITE_MAIL_SUBSCRIBER).toBe('tenant.member.invite.mail');
  });
});

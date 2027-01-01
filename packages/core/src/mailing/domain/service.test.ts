// A site's sending domain (ADR 010 rule 8), in memory: what adding, verifying and removing store
// and refuse, when the daily check withdraws a verification, and what it means for a newsletter:
// which address it leaves from, when it is refused and how many a new domain sends per day. The
// mail provider is the outside world: `FakeSendingDomains` answers from a table of placed records.
// The table's uniqueness over tenants and its RLS are in packages/db/src/sending-domains.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ACCESS, type TenantAccess } from '../../entitlements/model.js';
import { Invoker } from '../../invoke.js';
import { systemPrincipal } from '../../principal.js';
import { ingest } from '../../supporters/service.js';
import { SupporterEvent } from '../../supporters/events.js';
import {
  expectCode,
  FakeClock,
  FakeSendingDomains,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  pageDocument,
  principal,
  probeTenant,
  TENANT,
} from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { exampleId } from '../../util/ids.js';
import { PARTICIPATION_REQUESTED } from '../../forms/events.js';
import { confirmationMailSubscriber } from '../confirmation.js';
import {
  AUTOMATION_MAIL_SUBSCRIBER,
  deliverEdition,
  EDITION_SUBSCRIBER,
  editionMailSource,
  editionTestMailSubscriber,
  type EditionMailDeps,
} from '../edition-delivery.js';
import { EDITION_TEST_REQUESTED } from '../edition.js';
import { recipientIntentKey } from '../send-attempts.js';
import {
  bulkRefusal,
  bulkAddress,
  bulkRoute,
  dailyCeiling,
  recordsVerify,
  warmUpDailyMax,
  WARM_UP_START,
  type SendingDomainRecord,
} from './model.js';
import {
  DOMAIN_REVERIFY_INTERVAL_MS,
  DOMAIN_REVERIFY_MIN_GAP_MS,
  reverifySendingDomain,
} from './service.js';

const SITE = { name: 'Probe', url: 'http://localhost:5173/probe', defaultLocale: 'nl' };
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const LIST = 'newsletter';
const OTHER = exampleId(902);
const DOMAIN = 'post.example.org';

describe('the sending domain rules', () => {
  const record = (over: Partial<SendingDomainRecord>): SendingDomainRecord => ({
    type: 'CNAME',
    name: 'a._domainkey.example.org',
    value: 'a.dkim.provider.test',
    purpose: 'dkim',
    required: true,
    found: true,
    ...over,
  });
  const dmarc = (found: boolean) =>
    record({ type: 'TXT', name: '_dmarc.example.org', purpose: 'dmarc', required: false, found });

  it('verifies only with every required record and a DMARC policy the provider looked up', () => {
    expect(recordsVerify({ usable: true, records: [record({}), dmarc(true)] })).toBe(true);
    expect(recordsVerify({ usable: true, records: [record({}), dmarc(false)] })).toBe(false);
    // A provider that reports no DMARC record at all proves nothing about it.
    expect(recordsVerify({ usable: true, records: [record({})] })).toBe(false);
    expect(recordsVerify({ usable: true, records: [record({ found: false }), dmarc(true)] })).toBe(
      false
    );
    expect(recordsVerify({ usable: false, records: [record({}), dmarc(true)] })).toBe(false);
    // A record the provider only recommends does not hold a newsletter back.
    const spf = record({ type: 'TXT', purpose: 'spf', required: false, found: false });
    expect(recordsVerify({ usable: true, records: [record({}), spf, dmarc(true)] })).toBe(true);
  });

  it('takes the lower of the warm-up and what the hoster or the mailer allows', () => {
    const now = new Date('2027-01-20T12:00:00Z');
    const ago = (days: number) => new Date(now.getTime() - days * DAY);
    const at = (first: Date | null, perDay: number, dailyMax?: number) =>
      dailyCeiling(first, now, { perDay, policy: dailyMax ? { dailyMax } : {} });
    expect(at(null, 0)).toEqual({ dailyMax: WARM_UP_START, grows: true, until: null });
    expect(at(null, 0, 100)).toEqual({ dailyMax: 100, grows: false, until: null });
    // A warm domain keeps the mailer's ceiling; the hoster's number replaces it, above or below.
    expect(at(ago(30), 0, 100)?.dailyMax).toBe(100);
    expect(at(ago(30), 5000, 100)).toEqual({ dailyMax: 5000, grows: false, until: null });
    expect(at(ago(1), 5000, 100)).toMatchObject({ dailyMax: WARM_UP_START * 2, grows: true });
    expect(at(ago(30), 0)).toBeNull();
  });

  it("sends from the site's verified domain, else from the installation where that is allowed", () => {
    const verified = { domain: DOMAIN, verifiedAt: new Date() };
    const pending = { domain: DOMAIN, verifiedAt: null };
    const from = 'news@host.example';
    const sender = (
      sendsFrom: 'installation' | 'site',
      domain: typeof verified | typeof pending | null,
      own?: string
    ) => bulkAddress(from, bulkRoute({ sendsFrom }, domain), domain, own);
    expect(bulkRoute({ sendsFrom: 'installation' }, null)).toBe('installation');
    expect(bulkRoute({ sendsFrom: 'installation' }, pending)).toBe('installation');
    expect(bulkRoute({ sendsFrom: 'installation' }, verified)).toBe('own');
    expect(bulkRoute({ sendsFrom: 'site' }, null)).toBe('none');
    expect(bulkRoute({ sendsFrom: 'site' }, pending)).toBe('none');
    expect(bulkRoute({ sendsFrom: 'site' }, verified)).toBe('own');
    expect(sender('installation', null)).toBe(from);
    expect(sender('installation', verified)).toBe(`news@${DOMAIN}`);
    expect(sender('site', pending)).toBeNull();
    // The site's own part before the @ needs a domain of its own: never on the shared address.
    expect(sender('site', verified, 'ada')).toBe(`ada@${DOMAIN}`);
    expect(sender('installation', pending, 'ada')).toBe(from);
    expect(sender('site', pending, 'ada')).toBeNull();
    expect(bulkRefusal({ sendsFrom: 'installation' }, null)).toBeNull();
    expect(bulkRefusal({ sendsFrom: 'site' }, pending)).toBe('no-sending-domain');
    expect(bulkRefusal({ sendsFrom: 'site' }, verified)).toBeNull();
  });

  it('sends from nowhere where the installation sends none, a verified domain or not', () => {
    for (const domain of [null, { domain: DOMAIN, verifiedAt: new Date() }]) {
      expect(bulkRoute({ sendsFrom: 'none' }, domain)).toBe('none');
      expect(bulkAddress('news@host.example', 'none', domain, 'ada')).toBeNull();
      expect(bulkRefusal({ sendsFrom: 'none' }, domain)).toBe('not-offered');
    }
  });

  it('doubles the daily ceiling of a new domain for ten days', () => {
    const first = new Date('2026-12-01T09:00:00.000Z');
    const after = (ms: number) => new Date(first.getTime() + ms);
    expect(warmUpDailyMax(null, first)).toBe(WARM_UP_START);
    expect(warmUpDailyMax(first, after(DAY - 1))).toBe(500);
    expect(warmUpDailyMax(first, after(DAY))).toBe(1000);
    expect(warmUpDailyMax(first, after(9 * DAY))).toBe(256_000);
    expect(warmUpDailyMax(first, after(10 * DAY))).toBeNull();
  });
});

describe('mailing.domain', () => {
  let clock: FakeClock;
  let provider: FakeSendingDomains;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let mailer: MemoryMailer;
  let access: TenantAccess;
  let deps: EditionMailDeps;
  let itemId: string;
  let n = 0;

  const admin = systemPrincipal(TENANT, 'test');
  const other = systemPrincipal(OTHER, 'test');
  const add = (domain = DOMAIN, as = admin) =>
    invoker.run(useCases.addSendingDomain, as, { domain });
  const verify = () => invoker.run(useCases.verifySendingDomainUseCase, admin, {});
  const get = (as = admin) => invoker.run(useCases.getSendingDomain, as, {});
  const row = () => uow.run(admin, (ctx) => ctx.sendingDomain.get());
  const reverify = () => uow.run(admin, (ctx) => reverifySendingDomain(ctx));
  /** A domain with its records placed and found. */
  const verified = async (domain = DOMAIN) => {
    await add(domain);
    provider.place(domain);
    expect((await verify()).verified).toBe(true);
  };
  const signup = (email: string) =>
    uow.run(admin, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `signup-${++n}`,
          type: 'newsletter.subscribed',
          email,
          occurred_at: new Date(clock.now().getTime() - 60_000 + n).toISOString(),
          source: 'test',
          source_site: 'urn:test',
          source_ref: `test:${n}`,
          props: { list: LIST, confirmed: true, locale: 'nl' },
        })
      )
    );
  const send = () =>
    invoker.run(useCases.sendEdition, admin, { itemId, locales: ['nl'], site: SITE });
  const deliver = (id: string) => deliverEdition(deps, TENANT, id);
  const senders = () => [...new Set(mailer.sent.map((m) => m.from.email))];

  beforeEach(async () => {
    clock = new FakeClock();
    provider = new FakeSendingDomains();
    uow = new MemoryUnitOfWork({ clock, bulkMail: { domains: provider } });
    invoker = new Invoker(buildRegistry(), uow);
    mailer = new MemoryMailer();
    access = DEFAULT_ACCESS;
    deps = {
      mailer,
      signer: uow.signer,
      clock,
      tenants: new MemoryTenants([probeTenant(TENANT)]),
      uow,
      from: { email: 'noreply@example.org' },
      platform: uow.platform,
      access: async () => access,
    };
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: 'november',
      document: {
        ...pageDocument({ title: { nl: 'Nieuws van november' } }),
        type: 'article' as const,
        delivery: { email: { listId: LIST, subject: { nl: 'Het nieuws' } } },
      },
    });
    itemId = item.id;
    await invoker.run(useCases.publishItem, admin, {
      itemId,
      revisionId: revision.id,
      locale: 'nl',
    });
  });

  describe('adding and verifying', () => {
    it('registers the domain, answers with the records to place and plans the daily check', async () => {
      const added = await add(' Post.Example.org. ');
      expect(added).toMatchObject({ domain: DOMAIN, verifiedAt: null, warmUp: null });
      expect(added.records.map((r) => [r.purpose, r.found])).toEqual([
        ['dkim', false],
        ['dkim', false],
        ['return_path', false],
        ['dmarc', false],
      ]);
      expect(await get()).toMatchObject({
        managed: true,
        required: false,
        route: 'installation',
        refusal: null,
        domain: { domain: DOMAIN },
      });
      expect(uow.store.jobs.filter((j) => j.type === 'mailing.domain.reverify')).toMatchObject([
        { runAt: new Date(clock.now().getTime() + DOMAIN_REVERIFY_INTERVAL_MS) },
      ]);
    });

    it('verifies once the required records and DMARC are found, and says what is missing before', async () => {
      await add();
      expect(await verify()).toMatchObject({ checked: true, verified: false });
      provider.place(DOMAIN, { dmarc: false });
      const without = await verify();
      expect(without.verified).toBe(false);
      expect(without.domain.records.filter((r) => !r.found).map((r) => r.purpose)).toEqual([
        'dmarc',
      ]);
      expect((await row())?.verifiedAt).toBeNull();

      provider.place(DOMAIN);
      const done = await verify();
      expect(done).toMatchObject({ checked: true, verified: true });
      expect(done.domain.verifiedAt).toBe(clock.now().toISOString());
      expect(done.domain.warmUp).toEqual({ dailyMax: WARM_UP_START, grows: true, until: null });
      expect((await get()).route).toBe('own');
    });

    it('decides nothing when the provider does not answer', async () => {
      await verified();
      provider.unavailable = true;
      expect(await verify()).toMatchObject({ checked: false, verified: false });
      expect((await row())?.verifiedAt).not.toBeNull();
      await invoker.run(useCases.removeSendingDomain, admin, {});
      await expectCode(add(), 'conflict', 'mailing.domain.unavailable');
      // The refusal rolls the row back with it in Postgres; here the domain is free again.
      provider.unavailable = false;
    });

    it('has one domain per site, and never says which site holds a taken one', async () => {
      await add();
      await expectCode(add('other.example.org'), 'conflict', 'mailing.domain.exists');
      const refused = await expectCode(add(DOMAIN, other), 'conflict', 'mailing.domain.taken');
      expect(JSON.stringify(refused.issues) + refused.message).not.toContain(TENANT);
      expect(await get(other)).toMatchObject({ domain: null });
    });

    it('refuses what is no domain of the site, and everything where no domains are set up', async () => {
      await expectCode(add('localhost'), 'invalid_input', 'tenant.hostname.platform-domain');
      await expectCode(add('not a domain'), 'invalid_input', 'tenant.hostname.characters');
      await expectCode(verify(), 'conflict', 'mailing.domain.none');
      await expectCode(
        invoker.run(useCases.removeSendingDomain, admin, {}),
        'conflict',
        'mailing.domain.none'
      );
      const reader = principal({ capabilities: ['mailing:read', 'mailing:send'] });
      await expectCode(add(DOMAIN, reader), 'forbidden');

      const unmanaged = new MemoryUnitOfWork({ clock });
      const plain = new Invoker(buildRegistry(), unmanaged);
      expect(await plain.run(useCases.getSendingDomain, admin, {})).toEqual({
        managed: false,
        required: false,
        route: 'installation',
        refusal: null,
        domain: null,
      });
      await expectCode(
        plain.run(useCases.addSendingDomain, admin, { domain: DOMAIN }),
        'conflict',
        'mailing.domain.unmanaged'
      );
    });

    it('does not verify a domain added again on the records of its earlier registration', async () => {
      await verified();
      await invoker.run(useCases.removeSendingDomain, admin, {});
      expect(provider.registrations.size).toBe(0);
      // Another site takes the domain: the first site's records are still in DNS.
      await add(DOMAIN, other);
      const check = await invoker.run(useCases.verifySendingDomainUseCase, other, {});
      expect(check.verified).toBe(false);
      expect(check.domain.records.filter((r) => r.purpose === 'dkim' && r.found)).toEqual([]);
    });

    it('stores nothing of a check whose domain was replaced or removed meanwhile', async () => {
      const remove = () => invoker.run(useCases.removeSendingDomain, admin, {});
      for (const next of ['other.example.org', DOMAIN, null]) {
        await add();
        provider.place(DOMAIN);
        provider.meanwhile = async () => {
          await remove();
          clock.advance(1);
          if (next) await add(next);
        };
        await expectCode(verify(), 'conflict', 'mailing.domain.changed');
        const left = await row();
        expect(left?.domain ?? null).toBe(next);
        if (!left) continue;
        expect(left).toMatchObject({ verifiedAt: null, lastCheckedAt: null });
        expect(provider.registrations.get(left.providerRef!)).toBe(next);
        await remove();
      }
    });

    it('registers nothing for a domain removed while the provider said it did not know it', async () => {
      await add();
      provider.registrations.clear();
      provider.meanwhile = () => invoker.run(useCases.removeSendingDomain, admin, {});
      await expectCode(verify(), 'conflict', 'mailing.domain.changed');
      expect(await row()).toBeNull();
      expect([...provider.registrations.values()]).toEqual([]);
    });

    it("refuses the domain of the installation's own address, before the provider hears of it", async () => {
      uow.bulkMail.reserved = [DOMAIN];
      await expectCode(add(), 'conflict', 'mailing.domain.taken');
      expect(provider.registrations.size).toBe(0);
      expect((await add('news.post.example.org')).domain).toBe('news.post.example.org');
    });

    it('registers afresh when the provider no longer knows the registration', async () => {
      await add();
      const before = (await row())!.providerRef!;
      provider.registrations.delete(before);
      const check = await verify();
      expect(check).toMatchObject({ checked: true, verified: false });
      expect((await row())!.providerRef).not.toBe(before);
    });
  });

  describe('the daily check', () => {
    it('withdraws the verification after three misses in a row, and gives it back by itself', async () => {
      await verified();
      provider.clear(DOMAIN);
      for (const failures of [1, 2]) {
        clock.advance(DAY);
        expect(await reverify()).toEqual({
          next: new Date(clock.now().getTime() + DOMAIN_REVERIFY_INTERVAL_MS),
        });
        expect(await row()).toMatchObject({ checkFailures: failures });
        expect((await row())?.verifiedAt).not.toBeNull();
      }
      clock.advance(DAY);
      await reverify();
      expect(await row()).toMatchObject({ checkFailures: 3, verifiedAt: null });
      expect((await get()).route).toBe('installation');

      provider.place(DOMAIN);
      clock.advance(DAY);
      await reverify();
      expect(await row()).toMatchObject({ checkFailures: 0, verifiedAt: clock.now() });
    });

    it('counts a provider that does not answer, and a second run within the hour, as nothing', async () => {
      await verified();
      provider.clear(DOMAIN);
      clock.advance(DAY);
      provider.unavailable = true;
      await reverify();
      expect(await row()).toMatchObject({ checkFailures: 0 });
      provider.unavailable = false;
      await reverify();
      expect(await row()).toMatchObject({ checkFailures: 1 });
      // A worker that crashed after the write runs the job again: no second miss.
      clock.advance(DOMAIN_REVERIFY_MIN_GAP_MS - 1);
      const again = await reverify();
      expect(await row()).toMatchObject({ checkFailures: 1 });
      expect(again.next?.getTime()).toBeGreaterThan(clock.now().getTime());
    });

    it('plans nothing more once the domain is removed', async () => {
      await add();
      await invoker.run(useCases.removeSendingDomain, admin, {});
      expect(await reverify()).toEqual({});
    });
  });

  describe('a newsletter', () => {
    it("leaves from the site's own domain once verified, and from the installation before", async () => {
      await signup('ada@example.org');
      await add();
      await deliver((await send()).editionId);
      expect(senders()).toEqual(['noreply@example.org']);

      provider.place(DOMAIN);
      await verify();
      clock.advance(60_001);
      await deliver((await send()).editionId);
      expect(senders()).toEqual(['noreply@example.org', `noreply@${DOMAIN}`]);
      expect(mailer.sent.at(-1)).toMatchObject({ stream: 'bulk', from: { name: 'Probe' } });
    });

    it('carries the name, address and reply address the site chose, also on a retry', async () => {
      await signup('ada@example.org');
      await verified();
      const { editionId } = await send();
      // Chosen after the send: what is still waiting goes out under it.
      await invoker.run(useCases.updateMailSender, admin, {
        baseVersion: 0,
        sender: { name: 'Ada Lovelace', localPart: ' Ada ', replyTo: 'Ada@Example.org' },
      });
      await deliver(editionId);
      const sender = {
        from: { email: `ada@${DOMAIN}`, name: 'Ada Lovelace' },
        replyTo: { email: 'ada@example.org' },
      };
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0]).toMatchObject(sender);
      const ada = (await uow.run(admin, (ctx) => ctx.supporters.getProjection('ada@example.org')))!;
      const event = uow.store.outbox.find((e) => e.id === editionId)!;
      const key = recipientIntentKey(EDITION_SUBSCRIBER, ada.id, editionId);
      expect(await editionMailSource(deps)(event, key)).toMatchObject(sender);
    });

    it('without a choice has no reply address, and a shared address keeps its own name', async () => {
      await signup('ada@example.org');
      await deliver((await send()).editionId);
      expect(mailer.sent[0]!.from).toEqual({ email: 'noreply@example.org', name: 'Probe' });
      expect(mailer.sent[0]).not.toHaveProperty('replyTo');
      await invoker.run(useCases.updateMailSender, admin, {
        baseVersion: 0,
        sender: { name: null, localPart: 'ada', replyTo: 'ada@example.org' },
      });
      clock.advance(60_001);
      await deliver((await send()).editionId);
      expect(mailer.sent[1]).toMatchObject({
        from: { email: 'noreply@example.org', name: 'Probe' },
        replyTo: { email: 'ada@example.org' },
      });
    });

    it('takes only a sender that fits a mail header, from an administrator, at a known version', async () => {
      const update = (sender: object, as = admin, baseVersion = 0) =>
        invoker.run(useCases.updateMailSender, as, {
          baseVersion,
          sender: { name: null, localPart: null, replyTo: null, ...sender },
        });
      for (const localPart of ['a b', 'a@b', '.a', 'a..b', 'a\r\nBcc: x', 'é', 'a'.repeat(65)])
        await expectCode(
          update({ localPart }),
          'invalid_input',
          'mailing.sender.local-part.invalid'
        );
      await expectCode(
        update({ name: 'Ada\r\nBcc: x@example.org' }),
        'invalid_input',
        'mailing.sender.name.invalid'
      );
      await expectCode(update({ replyTo: 'nobody' }), 'invalid_input');
      const editor = principal({
        actor: { kind: 'operator', operatorId: exampleId(906) },
        capabilities: ['content:read', 'content:write', 'mailing:send'],
      });
      await expectCode(update({ name: 'Ada' }, editor), 'forbidden');
      await update({ name: 'Ada' });
      await expectCode(update({ name: 'Bea' }), 'conflict');
      expect((await invoker.run(useCases.getMailSender, editor, {})).value.name).toBe('Ada');
    });

    it('is refused where a site needs its own domain and has none verified', async () => {
      uow.bulkMail.sendsFrom = 'site';
      await signup('ada@example.org');
      expect(await get()).toMatchObject({
        required: true,
        route: 'none',
        refusal: 'no-sending-domain',
      });
      await expectCode(send(), 'conflict', 'mailing.edition.no-sending-domain');
      await add();
      await expectCode(send(), 'conflict', 'mailing.edition.no-sending-domain');
      expect(uow.store.for(TENANT).mailEditions.size).toBe(0);

      provider.place(DOMAIN);
      await verify();
      await deliver((await send()).editionId);
      expect(senders()).toEqual([`noreply@${DOMAIN}`]);
    });

    it('is refused where the installation sends none, and one on its way waits', async () => {
      await signup('ada@example.org');
      await verified();
      const { editionId } = await send();
      uow.bulkMail.sendsFrom = 'none';
      expect(await get()).toMatchObject({ required: false, route: 'none', refusal: 'not-offered' });
      await expectCode(send(), 'conflict', 'mailing.edition.not-offered');
      expect(await deliver(editionId)).toEqual({ next: new Date(clock.now().getTime() + DAY) });
      expect(mailer.sent).toEqual([]);
    });

    it('is all that waits there: a test to oneself and a confirmation still go', async () => {
      uow.bulkMail.sendsFrom = 'none';
      await invoker.run(useCases.updateMailSender, admin, {
        baseVersion: 0,
        sender: { name: 'Ada', localPart: 'ada', replyTo: 'ada@example.org' },
      });
      const { operatorId } = await invoker.run(useCases.inviteMember, admin, {
        email: 'editor@example.org',
        capabilities: ['content:read', 'mailing:send'],
      });
      const editor = principal({
        actor: { kind: 'operator', operatorId },
        capabilities: ['content:read', 'mailing:send'],
      });
      await invoker.run(useCases.testEdition, editor, { itemId, locale: 'nl', site: SITE });
      const asked = uow.store.outbox.find((e) => e.type === EDITION_TEST_REQUESTED)!;
      await editionTestMailSubscriber(deps).handle(asked);
      const signature = { email: 'ada@example.org', submissionId: exampleId(904), locale: 'nl' };
      await confirmationMailSubscriber(deps).handle({
        ...asked,
        id: exampleId(903),
        type: PARTICIPATION_REQUESTED,
        props: { ...signature, list: 'petition', confirmed: false },
      });
      expect(mailer.sent.map((m) => [m.to.email, m.from.email, m.stream])).toEqual([
        ['editor@example.org', 'noreply@example.org', 'transactional'],
        ['ada@example.org', 'noreply@example.org', 'transactional'],
      ]);
      // The test shows who the newsletter will be from; a confirmation is the site's own mail.
      expect(mailer.sent.map((m) => [m.from.name, m.replyTo?.email])).toEqual([
        ['Ada', 'ada@example.org'],
        ['Probe', undefined],
      ]);
    });

    it('waits when the domain lost its verification after the send, and retries no recipient', async () => {
      uow.bulkMail.sendsFrom = 'site';
      await signup('ada@example.org');
      await verified();
      const { editionId } = await send();
      const registration = (await row())!;
      await uow.run(admin, (ctx) => ctx.sendingDomain.setVerified(registration, null));

      expect(await deliver(editionId)).toEqual({ next: new Date(clock.now().getTime() + DAY) });
      expect(mailer.sent).toEqual([]);
      const ada = (await uow.run(admin, (ctx) => ctx.supporters.getProjection('ada@example.org')))!;
      const event = uow.store.outbox.find((e) => e.id === editionId)!;
      const key = recipientIntentKey(EDITION_SUBSCRIBER, ada.id, editionId);
      expect(await editionMailSource(deps)(event, key)).toBeNull();

      await uow.run(admin, (ctx) => ctx.sendingDomain.setVerified(registration, clock.now()));
      expect(await deliver(editionId)).toEqual({});
      expect(senders()).toEqual([`noreply@${DOMAIN}`]);
    });

    it('starts at most five hundred a day from a new domain, and more the day after', async () => {
      access = {
        ...DEFAULT_ACCESS,
        entitlements: { ...DEFAULT_ACCESS.entitlements, 'mail.bulk_per_minute': 5000 },
      };
      for (let i = 0; i < WARM_UP_START + 20; i += 1) await signup(`reader-${i}@example.org`);
      await verified();
      const { editionId } = await send();

      expect(await deliver(editionId)).toEqual({ next: new Date(clock.now().getTime() + 60_000) });
      expect(mailer.sent).toHaveLength(WARM_UP_START);
      expect((await row())?.firstBulkAt).toEqual(clock.now());
      expect((await get()).domain?.warmUp).toEqual({
        dailyMax: WARM_UP_START,
        grows: true,
        until: new Date(clock.now().getTime() + 10 * DAY).toISOString(),
      });
      // The day is used: the edition is looked at again in an hour, and sends nothing.
      clock.advance(60_001);
      expect(await deliver(editionId)).toEqual({ next: new Date(clock.now().getTime() + HOUR) });
      expect(mailer.sent).toHaveLength(WARM_UP_START);

      clock.advance(DAY);
      expect(await deliver(editionId)).toEqual({});
      expect(mailer.sent).toHaveLength(WARM_UP_START + 20);
      expect(new Set(mailer.sent.map((m) => m.to.email)).size).toBe(WARM_UP_START + 20);
    });

    it('stays below what the mailer allows a new account, welcome mails counted, until raised', async () => {
      uow.bulkMail.dailyMax = 5;
      for (let i = 0; i < 12; i += 1) await signup(`reader-${i}@example.org`);
      await verified();
      expect((await get()).domain?.warmUp).toEqual({ dailyMax: 5, grows: false, until: null });
      const welcome = { subscriber: AUTOMATION_MAIL_SUBSCRIBER, eventId: exampleId(905) };
      await uow.run(admin, (ctx) =>
        ctx.mailSends.claim(
          { ...welcome, key: `${welcome.subscriber}:${welcome.eventId}`, correlation: 'c' },
          { at: clock.now(), until: clock.now(), expected: null }
        )
      );
      const { editionId } = await send();
      await deliver(editionId);
      expect(mailer.sent).toHaveLength(4);
      clock.advance(60_001);
      expect(await deliver(editionId)).toEqual({ next: new Date(clock.now().getTime() + HOUR) });
      expect(mailer.sent).toHaveLength(4);

      access = {
        ...DEFAULT_ACCESS,
        entitlements: { ...DEFAULT_ACCESS.entitlements, 'mail.bulk_per_day': 50 },
      };
      expect(await deliver(editionId)).toEqual({});
      expect(mailer.sent).toHaveLength(12);
    });

    it('has no ceiling from the address of the installation', async () => {
      access = {
        ...DEFAULT_ACCESS,
        entitlements: { ...DEFAULT_ACCESS.entitlements, 'mail.bulk_per_minute': 5000 },
      };
      for (let i = 0; i < WARM_UP_START + 20; i += 1) await signup(`reader-${i}@example.org`);
      expect(await deliver((await send()).editionId)).toEqual({});
      expect(mailer.sent).toHaveLength(WARM_UP_START + 20);
    });
  });
});

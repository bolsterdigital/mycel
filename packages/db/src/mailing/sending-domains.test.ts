// Sending domains against Postgres (migration 0111): what the in-memory ports cannot prove. One
// row per tenant under RLS, a domain unique over the installation as a refusal that names no
// owner and never reaches the mail provider, the provider's records through jsonb and back, a
// refused registration that leaves no row, a check that overlaps a removal, and the new skip
// reason of a follow.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  buildRegistry,
  reverifySendingDomain,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import {
  expectCode,
  FakeDns,
  FakeInputHasher,
  FakeSendingDomains,
  FakeSigner,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7, uuidv7Ids, withTenant } from '../index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('sending domains over Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const provider = new FakeSendingDomains();
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    bulkMail: { sendsFrom: 'site', domains: provider },
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const run = runSuffix();
  const domain = `post-${run}.example.org`;
  let a = '';
  let b = '';
  const admin = (tenantId: string) => systemPrincipal(tenantId, 'sending-domains-test');
  const add = (tenantId: string, name = domain) =>
    invoker.run(useCases.addSendingDomain, admin(tenantId), { domain: name });
  const get = (tenantId: string) => invoker.run(useCases.getSendingDomain, admin(tenantId), {});
  const rows = (tenantId: string) =>
    withTenant(appDb, admin(tenantId), async (trx) =>
      (await trx.selectFrom('sending_domains').select('domain').execute()).map((r) => r.domain)
    );

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    a = (await testTenant(operatorDb, `sda-${run}`, { name: 'A' })).id;
    b = (await testTenant(operatorDb, `sdb-${run}`, { name: 'B' })).id;
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, [a, b]);
    await appDb.destroy();
    await operatorDb.destroy();
  });

  it('keeps one domain per site, and a taken one from the provider and from the other site', async () => {
    const added = await add(a);
    expect(added.records).toHaveLength(4);
    await expectCode(add(a, `other-${run}.example.org`), 'conflict', 'mailing.domain.exists');

    const refused = await expectCode(add(b, domain.toUpperCase()), 'conflict');
    expect(refused.issues.map((i) => i.message)).toEqual(['mailing.domain.taken']);
    expect(JSON.stringify(refused.issues) + refused.message).not.toContain(a);
    expect([...provider.registrations.values()]).toEqual([domain]);

    expect(await get(b)).toMatchObject({ route: 'none', domain: null });
    expect(await rows(b)).toEqual([]);
    expect(await rows(a)).toEqual([domain]);
    // Without a tenant context the application role sees no row at all.
    const without = await appDb.selectFrom('sending_domains').select('domain').execute();
    expect(without).toEqual([]);
  });

  it('stores what the provider answered and verifies on it, once', async () => {
    expect(await get(a)).toMatchObject({ route: 'none', domain: { verifiedAt: null } });
    provider.place(domain);
    const check = await invoker.run(useCases.verifySendingDomainUseCase, admin(a), {});
    expect(check).toMatchObject({ checked: true, verified: true });
    const stored = await get(a);
    expect(stored.route).toBe('own');
    expect(stored.domain).toMatchObject({
      domain,
      verifiedAt: check.domain.verifiedAt,
      checkFailures: 0,
      warmUp: { until: null },
    });
    expect(stored.domain?.records).toEqual(check.domain.records);
    expect(stored.domain?.records.every((r) => r.found)).toBe(true);

    // The warm-up starts with the first bulk mail and keeps that moment.
    const first = new Date('2026-12-01T09:00:00.000Z');
    await uow.run(admin(a), async (ctx) => {
      await ctx.sendingDomain.startWarmUp(first);
      await ctx.sendingDomain.startWarmUp(new Date('2026-12-05T09:00:00.000Z'));
    });
    expect((await uow.run(admin(a), (ctx) => ctx.sendingDomain.get()))?.firstBulkAt).toEqual(first);
  });

  it('leaves no row when the provider does not answer, and frees the domain on removal', async () => {
    provider.unavailable = true;
    await expectCode(add(b, `quiet-${run}.example.org`), 'conflict', 'mailing.domain.unavailable');
    provider.unavailable = false;
    expect(await rows(b)).toEqual([]);

    expect(await invoker.run(useCases.removeSendingDomain, admin(a), {})).toEqual({ domain });
    expect(await rows(a)).toEqual([]);
    expect((await add(b)).domain).toBe(domain);
    // The records the first site placed are still in DNS; they prove nothing for the second.
    const check = await invoker.run(useCases.verifySendingDomainUseCase, admin(b), {});
    expect(check.verified).toBe(false);
  });

  // The removal and the new registration commit while the check waits for the provider, so its
  // writes meet a row it never read. In order, the same steps verify nothing either.
  describe.each([
    ['another domain', `later-${run}.example.net`],
    ['the same domain again', `checked-${run}.example.org`],
  ])('a check of a domain that was replaced by %s meanwhile', (_, next) => {
    const checked = `checked-${run}.example.org`;
    const remove = () => invoker.run(useCases.removeSendingDomain, admin(a), {});
    const replaceDuringCheck = async () => {
      await add(a, checked);
      provider.place(checked);
      provider.meanwhile = async () => {
        await remove();
        await add(a, next);
      };
    };
    const expectUntouched = async () => {
      const row = await uow.run(admin(a), (ctx) => ctx.sendingDomain.get());
      expect(row).toMatchObject({
        domain: next,
        verifiedAt: null,
        lastCheckedAt: null,
        checkFailures: 0,
      });
      expect(provider.registrations.get(row!.providerRef!)).toBe(next);
      expect(row!.records.filter((r) => r.purpose === 'dkim' && r.found)).toEqual([]);
      expect((await get(a)).route).toBe('none');
      await remove();
    };

    it('verifies nothing when an administrator asked for it', async () => {
      await replaceDuringCheck();
      await expectCode(
        invoker.run(useCases.verifySendingDomainUseCase, admin(a), {}),
        'conflict',
        'mailing.domain.changed'
      );
      await expectUntouched();
    });

    it('verifies nothing in the daily check, and looks again the day after', async () => {
      await replaceDuringCheck();
      const out = await uow.run(admin(a), (ctx) => reverifySendingDomain(ctx));
      expect(out.next).toBeInstanceOf(Date);
      await expectUntouched();
    });
  });

  it('records an announcement skipped for want of a sending domain, and no unknown reason', async () => {
    const itemId = uuidv7();
    const sectionId = uuidv7();
    const announced = await uow.run(admin(a), (ctx) =>
      ctx.mailFollows.announce({
        itemId,
        target: { kind: 'section', id: sectionId },
        editionId: null,
        skipped: 'no_sending_domain',
        announcedAt: new Date(),
      })
    );
    expect(announced).toBe(true);
    expect(
      await uow.run(admin(a), (ctx) => ctx.mailFollows.latest({ kind: 'section', id: sectionId }))
    ).toMatchObject({
      itemId,
      skipped: 'no_sending_domain',
    });
    await expect(
      withTenant(appDb, admin(a), (trx) =>
        sql`insert into mail_follow_announcements
              (tenant_id, item_id, section_id, edition_id, skipped, announced_at)
            values (${a}, ${uuidv7()}, ${sectionId}, null, 'no_reason', now())`.execute(trx)
      )
    ).rejects.toThrow(/mail_follow_announcements_skipped_check/);
  });
});

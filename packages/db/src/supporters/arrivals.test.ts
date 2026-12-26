// How a visitor arrived, over both adapters (0109, ADR 044 rules 2 to 7): what a submission may
// claim, where it is kept, what the result of a campaign says about it, where it never appears,
// and what an erasure and switching the setting off leave of it. One scenario, so the memory
// adapter every core test runs on answers as Postgres does.
//
// The Postgres half skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  buildRegistry,
  signConfirmToken,
  supporterIngestSubscriber,
  systemPrincipal,
  useCases,
  type Arrival,
  type DomainEvent,
  type Principal,
  type UnitOfWork,
} from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakePaymentProvider,
  FakeSigner,
  MemoryLogger,
  MemoryUnitOfWork,
  adminOf,
  memoryPlatform,
  principal,
  runSuffix,
} from '@mycel/core/testing';
import { applyErasures, createDb, createUnitOfWork, readOutboxEvent, uuidv7Ids } from '../index.js';
import { asRole, enterTenant } from '../infra/roles.js';
import { uuidv7 } from '../infra/ids.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

interface Setup {
  uow: UnitOfWork;
  clock: FakeClock;
  signer: FakeSigner;
  provider: FakePaymentProvider;
  tenants: readonly [string, string];
  /** The tenant's events since the last call, as the worker would deliver them. */
  events: (tenantId: string) => Promise<DomainEvent[]>;
  erase: (tenantId: string) => Promise<unknown>;
  /** The submission past its term: its payment stays, without it. */
  expire: (tenantId: string, submissionId: string) => Promise<unknown>;
}

const RETURN = 'http://localhost:5173/probe/donation/{token}';

async function scenario({ uow, clock, signer, provider, tenants, events, erase, expire }: Setup) {
  const invoker = new Invoker(buildRegistry(), uow);
  const [tenant, elsewhere] = tenants;
  const admin = adminOf(tenant);
  const system = systemPrincipal(tenant, 'test');
  const ingest = supporterIngestSubscriber(uow);
  const published: DomainEvent[] = [];
  const drain = async () => {
    for (const event of await events(tenant)) {
      published.push(event);
      if (ingest.types.includes(event.type)) await ingest.handle(event);
    }
  };
  const recording = async (arrivals: boolean) => {
    const { version } = await invoker.run(useCases.getAnalyticsSettings, system, {});
    await invoker.run(useCases.updateAnalyticsSettings, system, {
      baseVersion: version,
      settings: { plausibleDomain: null, arrivals },
    });
  };
  const editionOf = async (owner: Principal) => {
    const { item, revision } = await invoker.run(useCases.createItem, owner, {
      slug: 'nieuwsbrief',
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Nieuwsbrief' },
        blocks: [],
      },
    });
    const id = uuidv7();
    await uow.run(owner, (ctx) =>
      ctx.mailEditions.insert({
        id,
        itemId: item.id,
        list: 'newsletter',
        recipients: 1,
        skipped: 0,
        sentAt: clock.now(),
        locales: [
          { locale: 'nl', revisionId: revision.id, subject: 'N', html: '<p>N</p>', text: 'N' },
        ],
      })
    );
    return id;
  };
  const campaignOf = async (kind: 'petition' | 'fundraiser') => {
    const made = await invoker.run(useCases.composeCampaign, system, {
      kind,
      title: { nl: kind },
      defaultLocale: 'nl',
      locales: ['nl'],
      slug: kind,
      goal: { target: 100_000, milestones: [] },
    });
    const { item } = await invoker.run(useCases.getItem, system, { itemId: made.landingItemId });
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: item.latestRevisionId,
      locale: 'nl',
    });
    const open = await invoker.run(useCases.openCampaign, system, {
      campaignId: made.id,
      baseUpdatedAt: made.updatedAt,
    });
    const { form } = await invoker.run(useCases.getForm, system, { id: open.formId! });
    return { campaignId: open.id, formId: form.id, list: form.list, updatedAt: open.updatedAt };
  };
  const arrivalsOf = (campaignId: string, by: Principal = system) =>
    invoker.run(useCases.getCampaignArrivals, by, { campaignId });
  const counted = async (campaignId: string) => {
    const { status, participants, parts } = await arrivalsOf(campaignId);
    const some = parts.filter((p) => p.count);
    if (status === 'shown') expect(some.reduce((n, p) => n + p.count, 0)).toBe(participants);
    return { status, participants, ...Object.fromEntries(some.map((p) => [p.class, p.count])) };
  };
  const kept = (kind: 'submission' | 'payment' | 'subscription', id: string) =>
    uow.run(system, async (ctx) => (await ctx.arrivals.of(kind, [id])).get(id) ?? null);

  const petition = await campaignOf('petition');
  const own = await editionOf(system);
  const foreign = await editionOf(systemPrincipal(elsewhere, 'test'));
  const submit = async (name: string, arrival?: unknown) => {
    const result = await invoker.run(useCases.submitForm, system, {
      formId: petition.formId,
      values: { email: `${name}@example.org`, consent: true },
      locale: 'nl',
      ...(arrival === undefined ? {} : { arrival: arrival as Arrival }),
    });
    // A claim that is not accepted never refuses the act.
    if (result.status !== 'accepted') throw new Error(`${name}: ${result.status}`);
    await drain();
    return result.submissionId;
  };
  const confirm = async (submissionId: string) => {
    await invoker.run(useCases.confirmSubscription, system, {
      token: await signConfirmToken(
        signer,
        { tenantId: tenant, submissionId, list: petition.list },
        clock.now()
      ),
    });
    await drain();
  };
  const sign = async (name: string, arrival?: unknown) => {
    const id = await submit(name, arrival);
    await confirm(id);
    return id;
  };
  const supporterId = async (name: string) =>
    (await invoker.run(useCases.getSupporter, system, { email: `${name}@example.org` })).id;

  // Off by default: a claim is not stored.
  expect(await kept('submission', await sign('eerder', { class: 'search' }))).toBeNull();
  await recording(true);

  for (let i = 0; i < 6; i += 1) await sign(`zoek-${i}`, { class: 'search' });
  for (let i = 0; i < 2; i += 1) await sign(`sociaal-${i}`, { class: 'social' });
  await sign('lezer', { class: 'edition', editionId: own });
  // Nine known: a sentence, not a number.
  expect(await arrivalsOf(petition.campaignId)).toMatchObject({
    status: 'few',
    recording: true,
    minimum: 10,
    parts: [],
  });
  await sign('tiende', { class: 'direct' });
  expect(await counted(petition.campaignId)).toEqual({
    status: 'shown',
    participants: 11,
    edition: 1,
    search: 6,
    social: 2,
    direct: 1,
    unknown: 1,
  });

  // What the browser made up, or another tenant sent, counts and says nothing.
  const forged = [
    { class: 'edition', editionId: foreign },
    { class: 'edition', editionId: uuidv7() },
    { class: 'edition' },
    { class: 'search', host: 'zoek-geheim.example' },
    { class: 'zoek-geheim' },
    'https://zoek-geheim.example/?q=x',
  ];
  for (const [i, claim] of forged.entries())
    expect(await kept('submission', await sign(`vals-${i}`, claim)), String(i)).toBeNull();
  expect(await counted(petition.campaignId)).toMatchObject({ participants: 17, unknown: 7 });

  // Withdrawn leaves the count with its arrival; signed again it has that of the new signature.
  const back = { campaignId: petition.campaignId, supporterId: await supporterId('sociaal-0') };
  await invoker.run(useCases.withdrawParticipation, admin, back);
  expect(await counted(petition.campaignId)).toEqual({ status: 'few', participants: 16 });
  clock.advance(25 * 3_600_000);
  await sign('sociaal-0', { class: 'website' });
  expect(await counted(petition.campaignId)).toMatchObject({ social: 1, website: 1, search: 6 });

  // A starting count is people nobody asked.
  const { updatedAt } = await invoker.run(useCases.getCampaign, system, {
    campaignId: petition.campaignId,
  });
  await invoker.run(useCases.updateCampaign, system, {
    campaignId: petition.campaignId,
    baseUpdatedAt: updatedAt,
    startingCount: 100,
  });
  expect(await counted(petition.campaignId)).toMatchObject({ participants: 117, unknown: 107 });

  // The right to the source, as for the course; the total is everybody's.
  const author = principal({ tenantId: tenant, capabilities: ['content:read'] });
  expect(await arrivalsOf(petition.campaignId, author)).toMatchObject({
    status: 'not-allowed',
    participants: 117,
    parts: [],
  });
  await expect(
    arrivalsOf(petition.campaignId, systemPrincipal(elsewhere, 'test'))
  ).rejects.toMatchObject({ code: 'not_found' });

  // Rule 6: in the person's own file, and nowhere else a person is read or passed on.
  const reader = { supporterId: await supporterId('lezer') };
  const file = await invoker.run(useCases.exportSupporterRecord, system, reader);
  const arrival = { class: 'edition', editionId: own };
  expect(file.submissions.map((s) => s.arrival)).toEqual([arrival]);
  expect(file.participations.map((p) => p.arrival)).toEqual([arrival]);
  expect(file.events.some((e) => JSON.stringify(e.props).includes(own))).toBe(true);
  const elsewhereRead = JSON.stringify([
    published,
    await invoker.run(useCases.getSupporterTimeline, system, reader),
    await invoker.run(useCases.getSupporter, system, { email: 'lezer@example.org' }),
    await invoker.run(useCases.listSupporters, system, {}),
    await invoker.run(useCases.exportSupporters, system, {}),
    await invoker.run(useCases.listParticipations, system, { campaignId: petition.campaignId }),
    await invoker.run(useCases.exportParticipations, system, { campaignId: petition.campaignId }),
    await invoker.run(useCases.listFormSubmissions, system, { formId: petition.formId }),
    await invoker.run(useCases.exportFormSubmissions, system, { formId: petition.formId }),
  ]);
  expect(elsewhereRead).toContain('lezer@example.org');
  expect(elsewhereRead).not.toMatch(/arrival/i);
  expect(elsewhereRead).not.toContain(own);

  // Switched off between the signature and its confirmation, and with a form still open.
  const waiting = await submit('wacht', { class: 'search' });
  expect(await kept('submission', waiting)).toEqual({ class: 'search' });
  await recording(false);
  await confirm(waiting);
  expect(await kept('submission', await sign('open', { class: 'search' }))).toBeNull();
  const off = await arrivalsOf(petition.campaignId);
  // What was stored before still counts.
  expect(off).toMatchObject({ status: 'shown', recording: false, participants: 119 });
  expect(off.parts.find((p) => p.class === 'search')?.count).toBe(6);
  await recording(true);
  await sign('weer-aan', { class: 'direct' });

  // A fundraiser counts gifts.
  const fundraiser = await campaignOf('fundraiser');
  const give = async (name: string, claim: Arrival, values: Record<string, string> = {}) => {
    const result = await invoker.run(useCases.submitForm, system, {
      formId: fundraiser.formId,
      values: { email: `${name}@example.org`, amount: '25', ...values },
      locale: 'nl',
      returnUrl: RETURN,
      arrival: claim,
    });
    if (result.status !== 'accepted') throw new Error(`${name}: ${result.status}`);
    clock.advance(1000);
    const { donations } = await invoker.run(useCases.listDonations, system, {});
    return donations.find((d) => d.submissionId === result.submissionId)!;
  };
  const settle = (p: { id: string; providerRef: string }) => {
    provider.settle(p.providerRef, 'paid');
    return invoker.run(useCases.checkDonation, system, { paymentId: p.id, cause: 'webhook' });
  };
  for (let i = 0; i < 11; i += 1)
    await settle(await give(`gever-${i}`, { class: i < 4 ? 'tagged' : 'direct' }));
  await give('open-gift', { class: 'search' }); // Not paid: not in the count.
  expect(await counted(fundraiser.campaignId)).toEqual({
    status: 'shown',
    participants: 11,
    tagged: 4,
    direct: 7,
  });
  // The right to money, not to people.
  const people = principal({
    tenantId: tenant,
    capabilities: ['content:read', 'supporters:read'],
  });
  expect((await arrivalsOf(fundraiser.campaignId, people)).status).toBe('not-allowed');

  // Monthly: the subscription has it too, and a gift that names nobody yet is found by its form.
  const monthly = await invoker.run(useCases.getForm, system, { id: fundraiser.formId });
  await invoker.run(useCases.updateForm, system, {
    baseVersion: monthly.version,
    value: {
      ...monthly.form,
      fields: monthly.form.fields.map((f) =>
        f.type === 'amount' ? { ...f, intervals: ['once' as const, 'month' as const] } : f
      ),
    },
  });
  const paid = await give('zoek-0', { class: 'social' }, { 'amount-interval': 'month' });
  await settle(paid);
  const unpaid = await give('zoek-0', { class: 'website' }, { 'amount-interval': 'month' });
  const old = await give('zoek-0', { class: 'tagged' });
  await settle(old);
  await expire(tenant, old.submissionId!);
  expect(await kept('payment', old.id)).toEqual({ class: 'tagged' });
  const { subscriptions } = await invoker.run(useCases.listSubscriptions, system, {});
  expect(subscriptions).toHaveLength(2);
  const stored = async () => ({
    payments: [await kept('payment', paid.id), await kept('payment', unpaid.id)],
    subscriptions: (
      await Promise.all(subscriptions.map(async (s) => (await kept('subscription', s.id))?.class))
    ).sort(),
  });
  expect(await stored()).toEqual({
    payments: [{ class: 'social' }, { class: 'website' }],
    subscriptions: ['social', 'website'],
  });

  // Erased: still counted, and nobody can say how.
  const before = await counted(petition.campaignId);
  await invoker.run(useCases.eraseSupporter, admin, { supporterId: await supporterId('zoek-0') });
  await erase(tenant);
  expect(await stored()).toEqual({
    payments: [null, null],
    subscriptions: [undefined, undefined],
  });
  expect(await kept('payment', old.id)).toBeNull();
  expect(await counted(petition.campaignId)).toEqual({
    ...before,
    search: 5,
    unknown: (before as { unknown?: number }).unknown! + 1,
  });
  expect(await counted(fundraiser.campaignId)).toEqual({
    status: 'shown',
    participants: 13,
    tagged: 4,
    direct: 7,
    unknown: 2,
  });
}

// Long enough ago for the retention policy to let a submission go (28 days, 0048).
const START = new Date('2026-11-18T09:00:00.000Z');

describe('how a visitor arrived, memory', () => {
  it('is kept, counted, shown to its person and erased', async () => {
    const clock = new FakeClock(START);
    const provider = new FakePaymentProvider();
    const uow = new MemoryUnitOfWork({ clock, ids: uuidv7Ids, paymentProvider: provider });
    await scenario({
      uow,
      clock,
      provider,
      signer: uow.signer as FakeSigner,
      tenants: [uuidv7(), uuidv7()],
      events: async (tenant) => {
        const own = uow.store.outbox.filter((e) => e.tenantId === tenant);
        uow.store.outbox.length = 0;
        return own;
      },
      erase: (t) => uow.run(systemPrincipal(t, 'erasures'), (ctx) => ctx.erasures.apply()),
      expire: async (t, id) => uow.store.for(t).submissions.delete(id),
    });
  });
});

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('how a visitor arrived, postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const clock = new FakeClock(START);
  const provider = new FakePaymentProvider();
  const signer = new FakeSigner();
  const uow = createUnitOfWork(appDb, {
    clock,
    ids: uuidv7Ids,
    signer,
    log: new MemoryLogger(),
    paymentProvider: provider,
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    connectionCredentialKey: '22'.repeat(32),
  });
  const tenants: string[] = [];

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    for (const n of ['a', 'b'])
      tenants.push((await testTenant(operatorDb, `arrivals-${n}-${runSuffix()}`)).id);
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, tenants);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('is kept, counted, shown to its person and erased', { timeout: 60_000 }, async () => {
    await scenario({
      uow,
      clock,
      provider,
      signer,
      tenants: [tenants[0]!, tenants[1]!],
      events: async (tenant) => {
        const { rows } = await asRole(operatorDb, 'mycel_worker', (trx) =>
          sql<{ id: string }>`
            update outbox set processed_at = now()
            where tenant_id = ${tenant} and processed_at is null returning id`.execute(trx)
        );
        const found: DomainEvent[] = [];
        for (const { id } of rows.sort((x, y) => (x.id < y.id ? -1 : 1)))
          found.push((await readOutboxEvent(operatorDb, id))!);
        return found;
      },
      erase: (t) => applyErasures(operatorDb, t),
      expire: (t, id) =>
        asRole(operatorDb, 'mycel_retention', async (trx) => {
          await sql`select set_config('app.tenant_id', ${t}, true)`.execute(trx);
          const gone = await trx
            .deleteFrom('form_submissions')
            .where('id', '=', id)
            .returning('id')
            .execute();
          expect(gone).toEqual([{ id }]); // The policy may keep a row without a word.
        }),
    });
  });

  it('holds nothing but a small object, and only for its own tenant', async () => {
    const [a, b] = tenants as [string, string];
    const set = (as: string, value: unknown) =>
      appDb.transaction().execute(async (trx) => {
        await enterTenant(trx, as);
        const { numAffectedRows } = await sql`
          update form_submissions set arrival = ${JSON.stringify(value)}::jsonb
          where tenant_id = ${a}`.execute(trx);
        return Number(numAffectedRows);
      });
    expect(await set(b, { class: 'direct' })).toBe(0);
    for (const value of ['https://www.google.com/search?q=x', { class: 'x'.repeat(300) }])
      await expect(set(a, value)).rejects.toThrow(/arrival/);
  });
});

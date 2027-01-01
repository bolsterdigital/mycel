// The per-person export (`supporter.record.export`, ADR 003 rule 5) over the memory adapter and
// over Postgres, with one scenario: a supporter with a row of every kind, beside somebody else with
// the same kinds, a submission of that other person that names her address, and another tenant.
// Everything planted for her is in the file and nothing of anybody else; both adapters give the
// same file; after an erasure nothing is left to export, from the moment it is registered. The
// first part needs no database: every catalogued copy has an answer (record-coverage.ts).
//
// The Postgres part skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EDITION_SUBSCRIBER,
  Invoker,
  RECORD_LEFT_OUT,
  SupporterEvent,
  buildRegistry,
  ingest,
  recipientIntentKey,
  recordMailOutcome,
  systemPrincipal,
  useCases,
  type Principal,
  type Submission,
  type SupporterRecord,
  type UnitOfWork,
} from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryUnitOfWork,
  memoryPlatform,
  probeForm,
  runSuffix,
} from '@mycel/core/testing';
import { applyErasures, createDb, createUnitOfWork, uuidv7, uuidv7Ids } from '../index.js';
import { OFF_TABLE_STORAGE, STORAGE } from '../portability/storage.js';
import { RECORD_COVERAGE } from '../portability/storage/record-coverage.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

/** The values at a dotted path, through arrays; empty when a part is missing. */
function at(value: unknown, path: string): unknown[] {
  let found: unknown[] = [value];
  for (const key of path.split('.'))
    found = found
      .flatMap((v) => (Array.isArray(v) ? v : [v]))
      .flatMap((v) => {
        const next = (v as Record<string, unknown> | null)?.[key];
        return next === undefined || next === null ? [] : [next];
      });
  return found.filter((v) => !(Array.isArray(v) && v.length === 0));
}

describe('record coverage', () => {
  const copies = [...Object.entries(STORAGE), ...Object.entries(OFF_TABLE_STORAGE)].flatMap(
    ([place, entry]) =>
      entry.copies
        .filter((c) => c.subject === 'supporter' || c.subject === 'visitor')
        .map((c) => `${place}.${c.field}`)
  );

  it('answers for every catalogued copy of a supporter, and for nothing else', () => {
    expect(Object.keys(RECORD_COVERAGE).sort()).toEqual([...new Set(copies)].sort());
  });

  it('reports every code of leftOut for a reason', () => {
    const used = new Set(Object.values(RECORD_COVERAGE).flatMap((a) => ('out' in a ? a.out : [])));
    // The people register and team accounts are no copies of a supporter; the file still says so.
    expect([...used, 'people_and_team'].sort()).toEqual([...RECORD_LEFT_OUT].sort());
  });
});

interface Setup {
  uow: UnitOfWork;
  clock: FakeClock;
  tenants: [string, string];
  erase: (tenantId: string) => Promise<unknown>;
}

/** One person with a row of every kind; `mark` stands in every free value of theirs. */
async function plant(
  { uow, clock }: Setup,
  invoker: Invoker,
  admin: Principal,
  shared: {
    formId: string;
    campaignId: string;
    tierId: string;
    automationId: string;
    connectionId: string;
    podcastId: string;
  },
  mark: string
) {
  const email = `${mark}@example.org`;
  const form = probeForm(shared.formId);
  // One moment each, so both adapters give the rows in one order whatever their ids.
  let order = 0;
  const submission = (over: Partial<Submission> = {}): Submission => ({
    id: uuidv7(),
    formId: shared.formId,
    values: { email, consent: true, message: `written by ${mark}` },
    locale: 'nl',
    pageUrl: `https://example.org/${mark}`,
    ipHash: `digest-${mark}`,
    createdAt: new Date(clock.now().getTime() + order++),
    list: form.list,
    consentTextVersion: 'v1',
    confirmedAt: null,
    evaluation: {
      version: 'v1',
      definition: form,
      activeFieldIds: ['email', 'consent'],
      requiredFieldIds: ['email'],
      discardedFieldIds: [],
    },
    ...over,
  });
  const signed = submission({
    nameConsent: { field: 'show', nameField: 'message', formVersion: `seen by ${mark}` },
  });
  const gift = submission({ values: { email, message: `gift of ${mark}` } });
  // No event refers to it yet; the address in the form's own field is all there is.
  const unconfirmed = submission({ values: { email: email.toUpperCase(), message: 'pending' } });
  await uow.run(admin, async (ctx) => {
    for (const s of [signed, gift, unconfirmed]) await ctx.submissions.insert(s);
    await ingest(
      ctx,
      SupporterEvent.parse({
        schema: 'wings.supporter-event.v1',
        id: `event-${mark}`,
        type: 'newsletter.subscribed',
        email,
        occurred_at: clock.now().toISOString(),
        source: 'mycel',
        source_site: 'https://example.org',
        source_ref: `submission:${signed.id}`,
        props: { list: 'news', note: `noted for ${mark}`, arrival: { class: 'search' } },
      })
    );
  });
  const { id } = await invoker.run(useCases.getSupporter, admin, { email });
  clock.advance(1000);
  const now = clock.now();
  const stamp = now.toISOString();
  const ids = { mandate: uuidv7(), subscription: uuidv7(), payment: uuidv7(), open: uuidv7() };
  const intentId = uuidv7();
  const editionId = uuidv7();
  await invoker.run(useCases.createAccessGrant, admin, {
    supporterId: id,
    tierId: shared.tierId,
    kind: 'comp',
    reason: `helped ${mark}`,
  });
  await uow.run(admin, async (ctx) => {
    const p = (await ctx.supporters.getProjectionById(id))!;
    await ctx.supporters.saveProjection({ ...p, lastSeenAt: stamp });
    await ctx.campaigns.recordParticipation({
      campaignId: shared.campaignId,
      supporterId: id,
      submissionId: signed.id,
      confirmedAt: stamp,
    });
    await ctx.subscriptions.insertMandate({
      id: ids.mandate,
      provider: 'fake',
      customerRef: `cst_${mark}`,
      mandateRef: `mdt_${mark}`,
      status: 'valid',
      method: 'directdebit',
      supporterId: id,
      createdAt: stamp,
      updatedAt: stamp,
    });
    const money = { amount: 1500, currency: 'EUR', at: stamp, actor: admin.actor };
    await ctx.subscriptions.insert({
      id: ids.subscription,
      kind: 'donation',
      status: 'active',
      amount: 1500,
      currency: 'EUR',
      interval: 'month',
      description: `monthly ${mark}`,
      locale: 'nl',
      provider: 'fake',
      supporterId: id,
      mandateId: ids.mandate,
      startedAt: stamp,
      periodsPaid: 1,
      paidThrough: stamp,
      nextChargeAt: stamp,
      cancelAtPeriodEnd: false,
      tierId: null,
      priceVersion: null,
      campaignId: null,
      failedAttempts: 0,
      endReason: null,
      createdAt: stamp,
      updatedAt: stamp,
    });
    await ctx.subscriptions.appendLedger({
      ...money,
      id: uuidv7(),
      subscriptionId: ids.subscription,
      from: null,
      to: 'pending',
      step: 'started',
      cause: 'checkout',
      paidThrough: null,
      failedAttempts: 0,
    });
    const payment = {
      kind: 'donation' as const,
      amount: 1500,
      currency: 'EUR',
      description: `gift ${mark}`,
      locale: 'nl',
      provider: 'fake',
      providerStatus: 'open',
      checkoutUrl: `https://pay.example.org/${mark}`,
      submissionId: gift.id,
      campaignId: null,
      createdAt: stamp,
      updatedAt: stamp,
    };
    await ctx.payments.insert({
      ...payment,
      id: ids.payment,
      status: 'paid',
      providerRef: `tr_paid_${mark}`,
      supporterId: id,
      subscriptionId: ids.subscription,
      sequence: 'first',
      paidAt: stamp,
    });
    // Not settled: it names nobody yet, only the submission it came from.
    await ctx.payments.insert({
      ...payment,
      id: ids.open,
      createdAt: new Date(now.getTime() + 1).toISOString(),
      status: 'open',
      providerRef: `tr_open_${mark}`,
      supporterId: null,
      subscriptionId: null,
      sequence: 'oneoff',
      paidAt: null,
    });
    await ctx.payments.appendLedger({
      ...money,
      id: uuidv7(),
      paymentId: ids.payment,
      from: null,
      to: 'created',
      cause: 'checkout',
      providerStatus: 'open',
    });
    // The gift opened both payments; the paid one is of the subscription.
    await ctx.arrivals.record(gift.id, { class: 'social' });
    await ctx.arrivals.setParticipation(shared.campaignId, id, { class: 'direct' });
    const key = recipientIntentKey(EDITION_SUBSCRIBER, id, editionId);
    await ctx.mailSends.claim(
      { key, subscriber: EDITION_SUBSCRIBER, eventId: editionId, correlation: 'c'.repeat(64) },
      { at: now, until: now, expected: null }
    );
    await ctx.mailSends.sent(key, now, `message-${mark}`);
    await recordMailOutcome(ctx, {
      providerId: `message-${mark}`,
      // A complaint, because it outlasts the change of address below.
      kind: 'complained',
      recipient: email,
      at: new Date(now.getTime() + 1),
    });
    await ctx.mailAutomations.start(shared.automationId, id, now);
    await ctx.connectionIntents.insert({
      id: intentId,
      connectionId: shared.connectionId,
      businessId: uuidv7(),
      connectionVersion: 1,
      credentialVersion: 1,
      source: 'fixture',
      mappingVersion: 'v1',
      supporterId: id,
      scope: 'newsletter:news',
      actor: { kind: 'system', id: 'test' },
      key: intentId,
      state: 'succeeded',
      failure: null,
      attempts: 1,
      revision: 0,
      leaseToken: null,
      leaseUntil: null,
      nextAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.mailchimpReceipts.insert({
      intentId,
      connectionId: shared.connectionId,
      supporterId: id,
      memberHash: `hash-${mark}`,
      baselineStatus: 'absent',
      baselineChangedAt: null,
      requestedAt: now,
      status: 'subscribed',
      observedAt: now,
      confirmedAt: now,
      retryable: false,
    });
    await ctx.readerSessions.insert({
      id: uuidv7(),
      supporterId: id,
      createdAt: now,
      // Beyond the real clock too: the janitor of another suite sweeps what expired by that one.
      expiresAt: new Date('2100-01-01T00:00:00.000Z'),
      revokedAt: null,
    });
    await ctx.personalFeeds.replace({
      id: uuidv7(),
      supporterId: id,
      podcastId: shared.podcastId,
      createdAt: now,
    });
  });
  return { id, email, signed, gift, unconfirmed, submission, editionId, ...ids };
}

/** Ids, and the event ids hashed from them, differ per run; the file is compared with each id replaced by its order of appearance. */
function shape(record: SupporterRecord): unknown {
  const seen = new Map<string, string>();
  return JSON.parse(
    JSON.stringify(record).replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[0-9a-f]{40}\b/g,
      (id) => {
        if (!seen.has(id)) seen.set(id, `id-${seen.size}`);
        return seen.get(id)!;
      }
    )
  );
}

/**
 * An address that changed hands: X leaves `kim@example.org` and Y signs up on it. What either sent
 * under it without a reference may be the other's, so it is content in no file and a mention in both.
 */
async function movedAddress(
  { uow, clock, erase }: Setup,
  invoker: Invoker,
  admin: Principal,
  submission: (over: Partial<Submission>) => Submission
) {
  const email = 'kim@example.org';
  const sent = (message: string) => submission({ values: { email, message } });
  const signUp = async (signed: Submission, ...pending: Submission[]) => {
    await uow.run(admin, async (ctx) => {
      for (const s of [signed, ...pending]) await ctx.submissions.insert(s);
      await ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `event-${signed.values.message}`,
          type: 'newsletter.subscribed',
          email,
          occurred_at: clock.now().toISOString(),
          source: 'mycel',
          source_site: 'https://example.org',
          source_ref: `submission:${signed.id}`,
          props: { list: 'news' },
        })
      );
    });
    return (await invoker.run(useCases.getSupporter, admin, { email })).id;
  };
  const openPayment = (submissionId: string, description: string) =>
    uow.run(admin, (ctx) =>
      ctx.payments.insert({
        id: uuidv7(),
        kind: 'donation',
        amount: 2500,
        currency: 'EUR',
        description,
        locale: 'nl',
        provider: 'fake',
        providerStatus: 'open',
        checkoutUrl: null,
        submissionId,
        campaignId: null,
        createdAt: clock.now().toISOString(),
        updatedAt: clock.now().toISOString(),
        status: 'open',
        providerRef: `tr_${submissionId}`,
        supporterId: null,
        subscriptionId: null,
        sequence: 'oneoff',
        paidAt: null,
      })
    );
  const x = { signed: sent('x-signed'), pending: sent('x-pending'), checkout: sent('x-checkout') };
  const xId = await signUp(x.signed, x.pending, x.checkout);
  await openPayment(x.checkout.id, 'x-gift');
  clock.advance(60_000);
  await invoker.run(useCases.changeSupporterEmail, admin, {
    supporterId: xId,
    newEmail: 'kim@example.net',
    reason: 'typo corrected',
  });
  clock.advance(60_000);
  const y = { signed: sent('y-signed'), pending: sent('y-pending'), checkout: sent('y-checkout') };
  const yId = await signUp(y.signed, y.pending, y.checkout);
  await openPayment(y.checkout.id, 'y-gift');
  expect(yId).not.toBe(xId);

  const get = (supporterId: string) =>
    invoker.run(useCases.exportSupporterRecord, admin, { supporterId });
  const all = [...Object.values(x), ...Object.values(y)].map((s) => s.id);
  const holds = (file: SupporterRecord, signed: Submission) => {
    expect(file.submissions.map((s) => s.id)).toEqual([signed.id]);
    expect(file.mentions.map((m) => m.submissionId).sort()).toEqual(
      all.filter((id) => id !== signed.id).sort()
    );
    expect(file.payments).toEqual([]);
    const other = signed === x.signed ? 'y' : 'x';
    expect(JSON.stringify(file)).not.toMatch(new RegExp(`${other}-(signed|pending|checkout|gift)`));
  };
  const files = [await get(xId), await get(yId)] as const;
  holds(files[0], x.signed);
  holds(files[1], y.signed);

  // X asks to be erased: until the worker applied it the rows are there, and still not Y's.
  await invoker.run(useCases.eraseSupporter, admin, { supporterId: xId });
  holds(await get(yId), y.signed);
  await erase(admin.tenantId);
  const after = await get(yId);
  expect(after.submissions.map((s) => s.id)).toEqual([y.signed.id]);
  expect(JSON.stringify(after)).not.toMatch(/x-(signed|pending|checkout|gift)/);
  return files.map(shape);
}

async function scenario(setup: Setup) {
  const { uow, clock, tenants, erase } = setup;
  const invoker = new Invoker(buildRegistry(), uow);
  const [admin, other] = tenants.map((t) => systemPrincipal(t, 'record-test')) as [
    Principal,
    Principal,
  ];
  const formId = uuidv7();
  const automationId = uuidv7();
  const { item } = await invoker.run(useCases.createItem, admin, {
    slug: 'petitie',
    document: {
      type: 'page',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Petitie' },
      blocks: [],
    },
  });
  const campaign = await invoker.run(useCases.createCampaign, admin, {
    kind: 'petition',
    landingItemId: item.id,
  });
  const tier = await invoker.run(useCases.createAccessTier, admin, {
    slug: 'vrienden',
    name: { nl: 'Vrienden' },
  });
  const podcast = await invoker.run(useCases.createPodcast, admin, {
    slug: 'show',
    title: { nl: 'Show' },
  });
  const connection = await invoker.run(useCases.createConnection, admin, {
    provider: 'webhook',
    accountRef: null,
    externalOwner: 'Example',
    maintainer: 'Operator',
    purpose: 'Newsletter',
    direction: 'outbound',
    dataAuthority: 'mycel',
    consentAuthority: 'mycel',
    consentScopes: ['newsletter:news'],
    formIds: [],
    destination: 'https://hooks.example.org/record',
    contractVersion: 'v1',
    adapterVersion: 'v1',
  });
  await uow.run(admin, async (ctx) => {
    await ctx.forms.insert(probeForm(formId));
    await ctx.mailAutomations.save({
      id: automationId,
      list: 'news',
      enabled: true,
      steps: [],
      createdAt: clock.now(),
      updatedAt: clock.now(),
    });
  });
  const shared = {
    formId,
    automationId,
    campaignId: campaign.id,
    tierId: tier.id,
    connectionId: connection.id,
    podcastId: podcast.id,
  };
  const noor = await plant(setup, invoker, admin, shared, 'noor');
  clock.advance(60_000);
  const bram = await plant(setup, invoker, admin, shared, 'bram');
  // Bram's own words name Noor, once in a sentence and once as a whole value of another field.
  const mention = bram.submission({
    values: { email: bram.email, message: `ask ${noor.email} too`, friend: noor.email },
  });
  // Somebody without any record names her as well, and a longer address only looks like hers.
  const stranger = bram.submission({
    values: { email: 'cas@example.org', message: `greetings to ${noor.email}.` },
  });
  const lookalike = bram.submission({ values: { email: `x${noor.email}`, message: 'other' } });
  // Her address in the form's own field, but Bram's record refers to it: it is his.
  const theirs = bram.submission({ values: { email: noor.email, message: 'sent by bram' } });
  await uow.run(admin, async (ctx) => {
    for (const s of [mention, stranger, lookalike, theirs]) await ctx.submissions.insert(s);
    await ingest(
      ctx,
      SupporterEvent.parse({
        schema: 'wings.supporter-event.v1',
        id: 'event-bram-imported',
        type: 'form.submitted',
        email: bram.email,
        occurred_at: clock.now().toISOString(),
        source: 'backfill',
        source_site: 'https://example.org',
        source_ref: `submission:${theirs.id}`,
        props: {},
      })
    );
  });
  clock.advance(60_000);
  await invoker.run(useCases.changeSupporterEmail, admin, {
    supporterId: noor.id,
    newEmail: 'noor@example.net',
    reason: 'asked by noor',
  });

  const get = (supporterId: string, by = admin) =>
    invoker.run(useCases.exportSupporterRecord, by, { supporterId });
  const outcome = (supporterId: string, by = admin) =>
    get(supporterId, by).then(
      () => 'exported',
      (e: { code: string }) => e.code
    );
  const record = await get(noor.id);

  expect(record.supporter).toMatchObject({
    email: 'noor@example.net',
    earlierEmails: [noor.email],
    lists: ['news'],
  });
  expect(record.submissions.map((s) => s.id).sort()).toEqual(
    [noor.signed.id, noor.gift.id, noor.unconfirmed.id].sort()
  );
  expect(record.submissions[0]!.answers).toContainEqual({
    field: 'email',
    label: 'E-mailadres',
    value: noor.email,
  });
  expect(record.mentions.map((m) => m.submissionId).sort()).toEqual(
    [mention.id, stranger.id, theirs.id].sort()
  );
  expect(record.payments.map((p) => p.id).sort()).toEqual([noor.payment, noor.open].sort());
  expect(record.payments.find((p) => p.id === noor.payment)?.steps).toHaveLength(1);
  expect(record.subscriptions[0]?.steps.map((s) => s.step)).toEqual(['started']);
  expect(record.mail.editions.map((e) => e.editionId)).toEqual([noor.editionId]);
  // Everything the coverage promises is there for a person who has it all.
  const empty = Object.entries(RECORD_COVERAGE).filter(
    ([, answer]) => 'in' in answer && at(record, answer.in).length === 0
  );
  expect(empty).toEqual([]);
  // Nothing of Bram, of the stranger, or of who on the team did something.
  const text = JSON.stringify(record);
  for (const foreign of ['bram', 'cas@example.org', 'greetings', 'record-test', 'pay.example.org'])
    expect(text).not.toContain(foreign);
  const bramFile = await get(bram.id);
  expect(JSON.stringify(bramFile.payments)).not.toContain('noor');
  expect(bramFile.submissions.map((s) => s.id)).not.toContain(noor.signed.id);
  expect(bramFile.submissions.map((s) => s.id)).toContain(theirs.id);

  // Another tenant asks for an id that is not its own.
  expect(await outcome(noor.id, other)).toBe('not_found');
  // From the registration on, before the worker applied it, and after.
  await invoker.run(useCases.eraseSupporter, admin, { supporterId: noor.id });
  expect(await outcome(noor.id)).toBe('not_found');
  await erase(admin.tenantId);
  expect(await outcome(noor.id)).toBe('not_found');

  clock.advance(60_000);
  // The same address signs up again: a new supporter, whose file knows nothing of the first.
  const again = noor.submission({
    values: { email: 'noor@example.net', message: 'back again' },
    createdAt: clock.now(),
  });
  // Left from before the erasure, without a lifecycle: not the new supporter's words.
  const stale = noor.submission({ values: { email: 'noor@example.net', message: 'before' } });
  await uow.run(admin, async (ctx) => {
    await ctx.submissions.insert(stale);
    const lifecycle = await ctx.erasures.admit('noor@example.net', again.id, clock.now());
    await ctx.submissions.insert({
      ...again,
      evaluation: { ...again.evaluation!, supporterLifecycleId: lifecycle! },
    });
    await ingest(
      ctx,
      SupporterEvent.parse({
        schema: 'wings.supporter-event.v1',
        id: 'event-noor-again',
        type: 'newsletter.subscribed',
        email: 'noor@example.net',
        lifecycle_id: lifecycle!,
        occurred_at: clock.now().toISOString(),
        source: 'mycel',
        source_site: 'https://example.org',
        source_ref: `submission:${again.id}`,
        props: { list: 'news' },
      })
    );
  });
  const back = await invoker.run(useCases.getSupporter, admin, { email: 'noor@example.net' });
  expect(back.id).not.toBe(noor.id);
  const second = await get(back.id);
  expect(second.supporter.readmittedAt).not.toBeNull();
  expect(second.events).toHaveLength(1);
  expect(second.submissions.map((s) => s.id)).toEqual([again.id]);
  expect(second.mentions.map((m) => m.submissionId)).toEqual([stale.id]);
  expect([second.payments, second.subscriptions, second.signins]).toEqual([[], [], []]);
  clock.advance(60_000);
  return [shape(record), ...(await movedAddress(setup, invoker, admin, bram.submission))];
}

const START = new Date('2026-11-18T09:00:00.000Z');

async function overMemory() {
  const clock = new FakeClock(START);
  const uow = new MemoryUnitOfWork({ clock, ids: uuidv7Ids });
  return scenario({
    uow,
    clock,
    tenants: [uuidv7(), uuidv7()],
    erase: (t) => uow.run(systemPrincipal(t, 'erasures'), (ctx) => ctx.erasures.apply()),
  });
}

describe('one supporter as a file, memory', () => {
  it('holds everything about her and nothing about anybody else', async () => {
    await overMemory();
  });
});

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('one supporter as a file, postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const clock = new FakeClock(START);
  const uow = createUnitOfWork(appDb, {
    clock,
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    connectionCredentialKey: '20'.repeat(32),
  });
  const tenants: string[] = [];

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    for (const n of ['a', 'b'])
      tenants.push((await testTenant(operatorDb, `record-${n}-${runSuffix()}`)).id);
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, tenants);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('gives the same file as the memory adapter', async () => {
    const file = await scenario({
      uow,
      clock,
      tenants: tenants as [string, string],
      erase: (t) => applyErasures(operatorDb, t),
    });
    expect(file).toEqual(await overMemory());
  }, 30_000);
});

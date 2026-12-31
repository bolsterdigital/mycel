// Mail intent rows and the janitor against Postgres (ADR 019 rule 6, ADR 011 rule 2, brief #22C).
// The memory adapter proves the send-once protocol; this suite proves what only the database
// can: the claim commits before the provider call and survives a lost response, two deliveries
// racing on two connections make one claim and one provider call, the conditional upsert lets
// exactly one of two simultaneous claims win, `unresolved` shows unknown and abandoned intents,
// the table holds no address, two simultaneous clicks on one link confirm once, and the janitor
// deletes across tenants while the application role cannot.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  formMailSource,
  formFeedSubscriber,
  formFeedSource,
  FORM_FEED_SOURCE,
  formMailSubscriber,
  DEFAULT_ACCESS,
  Invoker,
  anonymousPrincipal,
  buildRegistry,
  mailCorrelation,
  renderConfirmationMail,
  sendOnce,
  signConfirmToken,
  systemPrincipal,
  useCases,
  type MailMessage,
  type Mailer,
  type TransactionContext,
} from '@mycel/core';
import {
  FakeInputHasher,
  FakeSigner,
  probeForm,
  conditionalProbeForm,
  probeFormMail,
  FakeDns,
  memoryPlatform,
  runSuffix,
  adminOf,
} from '@mycel/core/testing';
import {
  applyRetention,
  readOutboxEvent,
  createDb,
  createTenantDirectory,
  createUnitOfWork,
  sweepRateLimits,
  uuidv7,
  uuidv7Ids,
} from './index.js';
import { asRole } from './infra/roles.js';
import { closeTenantWork, requireDatabase, testTenant, migrateSchema } from './testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

/**
 * The provider: accepts every message and keeps the list; `lose` drops the response after
 * acceptance, `down` makes the listing fail, `delayMs` keeps a call in flight.
 */
class FlakyMailer implements Mailer {
  readonly delivered: string[] = [];
  lose = false;
  down = false;
  delayMs = 0;
  async send(_m: MailMessage, key: string) {
    this.delivered.push(key);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.lose) throw new Error('fetch failed: timeout');
    return { providerId: `p-${this.delivered.length}` };
  }
  async lookup() {
    return this.down ? null : { providerIds: this.delivered.map((_k, i) => `p-${i + 1}`) };
  }
}

describe.skipIf(skip)('mailing conformance', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  // A second pool: two deliveries of one event on two connections, as two workers would.
  const appDb2 = createDb(appUrl);
  const signer = new FakeSigner();
  const clock = { now: () => new Date() };
  const uowOn = (db: typeof appDb) =>
    createUnitOfWork(db, {
      clock,
      ids: uuidv7Ids,
      signer,
      connectionCredentialKey: 'ab'.repeat(32),
      inputHasher: new FakeInputHasher(),
      dns: new FakeDns(),
      platform: memoryPlatform,
    });
  const uow = uowOn(appDb);
  const uow2 = uowOn(appDb2);
  const invoker = new Invoker(buildRegistry(), uow);
  const run = runSuffix();
  /** This suite's subscriber; its reconcile jobs are closed in afterAll. */
  const sub = `test-${run}`;
  // No budget: the provider stub lists at once, and settling is what is under test.
  const deps = (mailer: Mailer, u = uow) => ({ mailer, clock, uow: u, reconcileLagMs: 0 });
  let tenantId = '';
  let formId = '';
  const message = renderConfirmationMail({
    locale: 'en',
    tenantName: 'M',
    confirmUrl: 'http://localhost/m/confirm?token=x',
    from: { email: 'noreply@example.org' },
    to: 'ada@example.org',
  });

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    tenantId = (await testTenant(operatorDb, `mail-${run}`, { name: 'M' })).id;
    formId = uuidv7();
    await uow.run(adminOf(tenantId), (ctx) => ctx.forms.insert(probeForm(formId)));
  });

  afterAll(async () => {
    await closeTenantWork(operatorDb, [tenantId]);
    await operatorDb.destroy();
    await appDb.destroy();
    await appDb2.destroy();
  });

  it('commits the claim before the provider call and reconciles a lost response', async () => {
    const mailer = new FlakyMailer();
    const event = { id: uuidv7(), tenantId };
    const key = `${sub}:${event.id}`;
    const intent = () => uow.run(adminOf(tenantId), (ctx) => ctx.mailSends.get(key));

    mailer.lose = true;
    expect(await sendOnce(deps(mailer), event, sub, message)).toBe('unknown');
    // The row is there, committed, attempted and not sent: the state a crash would leave, with
    // the lease ended by the failure and the reconcile job planned in the claim's transaction.
    const row = await intent();
    expect(row).toMatchObject({
      subscriber: sub,
      eventId: event.id,
      attempts: 1,
      sentAt: null,
      abandonedAt: null,
      lastError: 'fetch failed: timeout',
      correlation: await mailCorrelation(tenantId, message),
    });
    expect(row?.attemptedAt).toBeInstanceOf(Date);
    expect(row?.claimedUntil?.getTime()).toBeLessThanOrEqual(Date.now());

    // The listing is down: unknown, nothing sent.
    mailer.lose = false;
    mailer.down = true;
    expect(await sendOnce(deps(mailer), event, sub, message)).toBe('unknown');
    mailer.down = false;
    expect(await sendOnce(deps(mailer), event, sub, message)).toBe('reconciled');
    expect(mailer.delivered).toEqual([key]);
    expect(await intent()).toMatchObject({ providerId: 'p-1', attempts: 1 });
    expect((await intent())?.sentAt).toBeInstanceOf(Date);
    expect(await sendOnce(deps(mailer), event, sub, message)).toBe('skipped');
  });

  it('makes one claim and one provider call when two deliveries race on two connections', async () => {
    const mailer = new FlakyMailer();
    mailer.delayMs = 100;
    const event = { id: uuidv7(), tenantId };
    const results = await Promise.all([
      sendOnce(deps(mailer, uow), event, sub, message),
      sendOnce(deps(mailer, uow2), event, sub, message),
    ]);
    expect(results.sort()).toEqual(['deferred', 'sent']);
    expect(mailer.delivered).toEqual([`${sub}:${event.id}`]);
    const row = await uow.run(adminOf(tenantId), (ctx) => ctx.mailSends.get(`${sub}:${event.id}`));
    expect(row).toMatchObject({ attempts: 1, providerId: 'p-1' });
  });

  it('lets exactly one of two simultaneous claims win, for a new intent and a takeover', async () => {
    const key = `${sub}:${uuidv7()}`;
    const intent = { key, subscriber: sub, eventId: uuidv7(), correlation: 'a'.repeat(64) };
    const at = new Date();
    const claim = (u: typeof uow, expected: Date | null, when = at) =>
      u.run(adminOf(tenantId), (ctx) =>
        ctx.mailSends.claim(intent, { at: when, until: new Date(when.getTime() + 1000), expected })
      );
    const fresh = await Promise.all([claim(uow, null), claim(uow2, null)]);
    expect(fresh.filter(Boolean)).toHaveLength(1);

    // Both read the expired attempt and both try to take it over: one does.
    const later = new Date(at.getTime() + 5000);
    const takeover = await Promise.all([claim(uow, at, later), claim(uow2, at, later)]);
    expect(takeover.filter(Boolean)).toHaveLength(1);
    expect(takeover.find(Boolean)).toMatchObject({ attempts: 2, attemptedAt: later });
    // A stale expectation and a running lease both lose.
    expect(await claim(uow, at, new Date(later.getTime() + 5000))).toBeNull();
    expect(await claim(uow, later, new Date(later.getTime() + 500))).toBeNull();
  });

  it('shows unknown and abandoned intents as unresolved, and nothing in flight or sent', async () => {
    const at = new Date();
    const correlation = 'b'.repeat(64);
    const put = (name: string, until: Date) =>
      uow.run(adminOf(tenantId), (ctx) =>
        ctx.mailSends.claim(
          { key: `${sub}:${name}`, subscriber: sub, eventId: uuidv7(), correlation },
          { at, until, expected: null }
        )
      );
    await put('unknown', at);
    await put('abandoned', at);
    await put('flying', new Date(at.getTime() + 60_000));
    await put('sent', at);
    await uow.run(adminOf(tenantId), async (ctx) => {
      await ctx.mailSends.abandon(`${sub}:abandoned`, at);
      await ctx.mailSends.sent(`${sub}:sent`, at, 'p-x');
    });
    const unresolved = await uow.run(adminOf(tenantId), (ctx) =>
      ctx.mailSends.unresolved(new Date())
    );
    const mine = unresolved.filter((m) => m.correlation === correlation);
    expect(mine.map((m) => [m.key, m.abandonedAt !== null]).sort()).toEqual([
      [`${sub}:abandoned`, true],
      [`${sub}:unknown`, false],
    ]);
    const siblings = await uow.run(adminOf(tenantId), (ctx) =>
      ctx.mailSends.siblings(correlation, {
        since: new Date(at.getTime() - 1),
        until: new Date(at.getTime() + 1),
      })
    );
    expect(siblings).toHaveLength(4);
  });

  it('keeps a refused mail waiting without an attempt, and opens a given-up one again', async () => {
    // A tenant of its own: `waiting` and `reopen` are about all mail of a site.
    const own = (await testTenant(operatorDb, `mail-refused-${run}`, { name: 'R' })).id;
    const at = new Date();
    const later = (ms: number) => new Date(at.getTime() + ms);
    const as = <T>(fn: (ctx: TransactionContext) => Promise<T>) => uow.run(adminOf(own), fn);
    const claim = (key: string, when: Date, expected: Date | null) =>
      as((ctx) =>
        ctx.mailSends.claim(
          { key, subscriber: sub, eventId: uuidv7(), correlation: 'e'.repeat(64) },
          { at: when, until: later(60_000), expected }
        )
      );
    const get = (key: string) => as((ctx) => ctx.mailSends.get(key));
    try {
      await claim('a', at, null);
      await as((ctx) => ctx.mailSends.refused('a', 'quota one', later(1)));
      expect(await get('a')).toMatchObject({
        attempts: 0,
        refusedAt: later(1),
        refusedSince: later(1),
        claimedUntil: later(1),
      });
      // The next attempt makes the outcome open again; a second refusal keeps the first moment.
      expect(await claim('a', later(2), at)).toMatchObject({ refusedAt: null, attempts: 1 });
      await as((ctx) => ctx.mailSends.refused('a', 'quota two', later(3)));
      expect(await as((ctx) => ctx.mailSends.waiting())).toEqual({
        count: 1,
        since: later(1),
        lastError: 'quota two',
      });
      // It waits: neither uncertain nor on any day.
      expect(await as((ctx) => ctx.mailSends.unresolved(later(1000)))).toEqual([]);
      const days = () =>
        as((ctx) => ctx.mailSends.daily(new Date(at.getTime() - 86_400_000), later(1000), 'UTC'));
      expect(await days()).toEqual([]);

      await claim('b', at, null);
      await as(async (ctx) => {
        await ctx.mailSends.abandon('a', later(4));
        await ctx.mailSends.abandon('b', later(5), true);
      });
      expect(await get('b')).toMatchObject({ refusedAt: later(5), refusedSince: later(5) });
      expect((await as((ctx) => ctx.mailSends.waiting())).count).toBe(0);
      // Its lease has run out by now, as it has whenever a mail is given up.
      expect(await as((ctx) => ctx.mailSends.unresolved(later(61_000)))).toHaveLength(2);
      // The longest given up first, at most the limit; the wait starts over.
      const opened = await as((ctx) => ctx.mailSends.reopen(1, later(9)));
      expect(opened).toMatchObject([
        { key: 'a', abandonedAt: null, attempts: 0, refusedAt: later(3), refusedSince: later(9) },
      ]);
      // Another tenant's mail is out of reach.
      await uow.run(adminOf(tenantId), (ctx) => ctx.mailSends.reopen(1000, later(9)));
      expect((await get('b'))?.abandonedAt).toEqual(later(5));
      expect(await as((ctx) => ctx.mailSends.reopen(10, later(9)))).toHaveLength(1);
      expect(await as((ctx) => ctx.mailSends.reopen(10, later(9)))).toEqual([]);
    } finally {
      await closeTenantWork(operatorDb, [own]);
    }
  });

  it('counts mail per day in the zone asked for, by the moment that decided each row', async () => {
    // 2001, so the rows the other tests write today stay out of the days compared here.
    // 23:30 UTC on 24 March is 25 March in Amsterdam.
    const late = new Date('2001-03-24T23:30:00Z');
    const early = new Date('2001-03-24T10:00:00Z');
    const put = (name: string, at: Date, until: Date) =>
      uow.run(adminOf(tenantId), (ctx) =>
        ctx.mailSends.claim(
          {
            key: `${sub}:day-${name}`,
            subscriber: sub,
            eventId: uuidv7(),
            correlation: 'd'.repeat(64),
          },
          { at, until, expected: null }
        )
      );
    await put('sent-late', late, late);
    await put('sent-early', early, early);
    await put('abandoned', early, early);
    await put('unknown', late, late);
    await uow.run(adminOf(tenantId), async (ctx) => {
      await ctx.mailSends.sent(`${sub}:day-sent-late`, late, 'p-1');
      await ctx.mailSends.sent(`${sub}:day-sent-early`, early, 'p-2');
      await ctx.mailSends.abandon(`${sub}:day-abandoned`, early);
    });
    const since = new Date('2001-03-20T00:00:00Z');
    const until = (rows: { day: string }[]) => rows.filter((r) => r.day < '2001-04-01');
    const daily = (zone: string) =>
      uow.run(adminOf(tenantId), (ctx) => ctx.mailSends.daily(since, new Date(), zone));
    expect(until(await daily('Europe/Amsterdam'))).toEqual([
      { day: '2001-03-24', sent: 1, unknown: 0, abandoned: 1 },
      { day: '2001-03-25', sent: 1, unknown: 1, abandoned: 0 },
    ]);
    expect(until(await daily('UTC'))).toEqual([
      { day: '2001-03-24', sent: 2, unknown: 1, abandoned: 1 },
    ]);
  });

  it('confirms once when two clicks on one link race', async () => {
    const submitted = await invoker.run(useCases.submitForm, adminOf(tenantId), {
      formId,
      values: { email: `race-${run}@example.org`, consent: true },
      locale: 'nl',
    });
    if (submitted.status !== 'accepted') throw new Error(submitted.status);
    const token = await signConfirmToken(
      signer,
      { tenantId, submissionId: submitted.submissionId, list: 'newsletter' },
      clock.now()
    );
    const click = () =>
      invoker.run(useCases.confirmSubscription, anonymousPrincipal(tenantId, ['forms:write']), {
        token,
      });
    const results = await Promise.all([click(), click(), click()]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'already_confirmed',
      'already_confirmed',
      'confirmed',
    ]);
    const { rows } = await sql<{ n: string }>`
      select count(*) as n from outbox where tenant_id = ${tenantId} and type = 'consent.given'
    `.execute(operatorDb);
    expect(Number(rows[0]?.n)).toBe(1);
  });

  it('keeps no address in mail_sends: the correlation is a 64-hex hash', async () => {
    const { rows } = await sql<{ column_name: string }>`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'mail_sends'`.execute(operatorDb);
    expect(rows.map((r) => r.column_name)).not.toContain('email');
    expect(rows.map((r) => r.column_name)).not.toContain('recipient');

    const event = { id: uuidv7(), tenantId };
    await sendOnce(deps(new FlakyMailer()), event, sub, message);
    const row = await uow.run(adminOf(tenantId), (ctx) => ctx.mailSends.get(`${sub}:${event.id}`));
    expect(row?.correlation).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain('ada@example.org');
    // The column refuses anything but a hash.
    await expect(
      uow.run(adminOf(tenantId), (ctx) =>
        ctx.mailSends.claim(
          { key: `${sub}:raw`, subscriber: sub, eventId: uuidv7(), correlation: 'ada@example.org' },
          { at: new Date(), until: new Date(), expected: null }
        )
      )
    ).rejects.toThrow(/check constraint/);
  });

  it('lets only the janitor delete expired rate-limit windows', async () => {
    // Windows from two days ago, written through the real limiter with a clock in the past.
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const old = createUnitOfWork(appDb, {
      clock: { now: () => twoDaysAgo },
      ids: uuidv7Ids,
      signer,
      inputHasher: new FakeInputHasher(),
      dns: new FakeDns(),
      platform: memoryPlatform,
    });
    await old.run(adminOf(tenantId), (ctx) =>
      ctx.rateLimits.hit(`janitor-${run}`, { max: 5, windowSeconds: 60 })
    );
    await uow.run(adminOf(tenantId), (ctx) =>
      ctx.rateLimits.hit(`janitor-${run}`, { max: 5, windowSeconds: 60 })
    );
    // Order-independent (TODO #17a): the jobs suite sweeps in parallel and may already have
    // removed the old window, so this asserts what survives the sweep, not a count before it.
    const windows = async () =>
      (
        await sql<{ window_start: Date }>`select window_start from rate_limits
          where tenant_id = ${tenantId} and key = ${`janitor-${run}`}`.execute(operatorDb)
      ).rows.map((r) => new Date(r.window_start));

    await expect(
      uow.run(adminOf(tenantId), () => sql`delete from rate_limits`.execute(appDb))
    ).rejects.toThrow(/permission denied/);

    expect(await sweepRateLimits(operatorDb)).toBeGreaterThanOrEqual(0);
    const left = await windows();
    expect(left.some((w) => w < new Date(Date.now() - 24 * 60 * 60 * 1000))).toBe(false);
    expect(left.length).toBe(1);
  });

  // Brief form-intake § 1: the recipient cooldown, one success per key per window.
  it('lets exactly one of five simultaneous cooldowns through, again after the window, per tenant', async () => {
    const key = `cooldown-${run}`;
    const day = 24 * 60 * 60;
    // Five transactions on separate connections at once; the advisory lock serialises them.
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        uow.run(adminOf(tenantId), (ctx) => ctx.rateLimits.cooldown(key, day))
      )
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    // A refusal recorded nothing: still one row.
    const count = async (t: string) =>
      Number(
        (
          await sql<{ n: string }>`select count(*) as n from rate_limits
            where tenant_id = ${t} and key = ${key}`.execute(operatorDb)
        ).rows[0]?.n
      );
    expect(await count(tenantId)).toBe(1);

    // A day and a second later, through a clock in the future.
    const later = createUnitOfWork(appDb, {
      clock: { now: () => new Date(Date.now() + (day + 1) * 1000) },
      ids: uuidv7Ids,
      signer,
      inputHasher: new FakeInputHasher(),
      dns: new FakeDns(),
      platform: memoryPlatform,
    });
    expect(await later.run(adminOf(tenantId), (ctx) => ctx.rateLimits.cooldown(key, day))).toBe(
      true
    );
    expect(await later.run(adminOf(tenantId), (ctx) => ctx.rateLimits.cooldown(key, day))).toBe(
      false
    );

    // Released, because what it was for did not happen: one more goes through, then none.
    await later.run(adminOf(tenantId), (ctx) => ctx.rateLimits.release(key));
    for (const free of [true, false])
      expect(await later.run(adminOf(tenantId), (ctx) => ctx.rateLimits.cooldown(key, day))).toBe(
        free
      );

    // Another tenant with the same key has a window of its own (RLS on rate_limits).
    const other = (await testTenant(operatorDb, `mail-b-${run}`, { name: 'M2' })).id;
    expect(
      await uow.run(systemPrincipal(other, 'test'), (ctx) => ctx.rateLimits.cooldown(key, day))
    ).toBe(true);
    expect(await count(other)).toBe(1);

    await expect(
      uow.run(adminOf(tenantId), (ctx) => ctx.rateLimits.cooldown(key, day + 1))
    ).rejects.toThrow(/outside/);
  });
  it('pins conditional notification events across edits and isolates private configuration under RLS', async () => {
    const id = uuidv7();
    const admin = adminOf(tenantId);
    await uow.run(admin, (ctx) => ctx.forms.insert(conditionalProbeForm(id)));
    const settings = probeFormMail(id);
    await invoker.run(useCases.updateFormMailSettings, admin, { baseVersion: 0, value: settings });
    const accepted = await invoker.run(useCases.submitForm, admin, {
      formId: id,
      locale: 'en',
      values: {
        email: 'form-mail@example.org',
        contact_only: true,
        topic: 'question',
        message: 'Pinned message',
      },
    });
    if (accepted.status !== 'accepted') throw new Error(accepted.status);
    const submission = await uow.run(admin, (ctx) =>
      ctx.submissions.findById(accepted.submissionId)
    );
    const pin = submission!.evaluation!.mailActions![0]!;
    const event = (await readOutboxEvent(operatorDb, pin.eventId))!;
    expect(event.props).toMatchObject({
      actionId: 'question',
      copy: { text: 'Message: Pinned message' },
    });
    settings.templates[0]!.text.en = 'Later edit';
    await invoker.run(useCases.updateFormMailSettings, admin, { baseVersion: 1, value: settings });
    const mailer = new FlakyMailer();
    const delivery = {
      ...deps(mailer),
      tenants: createTenantDirectory(appDb),
      from: message.from,
      platform: { platformOrigin: 'https://admin.example.org' },
      access: async () => DEFAULT_ACCESS,
    };
    const source = formMailSource(delivery);
    expect((await source(event))?.text).toMatch(
      /^Message: Pinned message\n\nView the submission: /
    );
    // Two workers race on the same durable event/version. Provider call happens once.
    await Promise.all([
      formMailSubscriber(delivery).handle(event),
      formMailSubscriber({ ...delivery, uow: uow2 }).handle(event),
    ]);
    expect(mailer.delivered).toHaveLength(1);
    const status = async () =>
      (
        await invoker.run(useCases.getFormMailStatus, admin, {
          submissionId: accepted.submissionId,
        })
      ).actions.map((a) => a.state);
    expect(await status()).toEqual(['sent']);
    // Retention takes the processed event and its intent (30 days); the submission lives on.
    // The record then reads as past its term, not as mail that never started, and a replay
    // schedules no job that could only fail on the missing event.
    // The worker's part first: the event is processed and the attempt's reconcile job done.
    await asRole(operatorDb, 'mycel_worker', async (trx) => {
      await sql`update outbox set processed_at = now() where id = ${pin.eventId}`.execute(trx);
      await sql`update jobs set done_at = now()
                where type = 'mail.reconcile' and payload->>'eventId' = ${pin.eventId}`.execute(
        trx
      );
    });
    const far = new Date(Date.now() + 3600_000);
    expect(
      await applyRetention(operatorDb, tenantId, {
        outboxBefore: far,
        submissionsBefore: new Date(0),
        admissionsThrough: new Date(0),
        readerActivityBefore: new Date(0),
      })
    ).toMatchObject({ outbox: 1, mailIntents: 1, submissions: 0 });
    expect(await status()).toEqual(['expired']);
    expect(
      await invoker.run(useCases.replayFormMail, admin, {
        submissionId: accepted.submissionId,
        eventId: pin.eventId,
      })
    ).toEqual({ scheduled: false });
    const { rows: reconcile } = await asRole(operatorDb, 'mycel_worker', (trx) =>
      sql`select 1 from jobs where type = 'mail.reconcile' and done_at is null
              and payload->>'eventId' = ${pin.eventId}`.execute(trx)
    );
    expect(reconcile).toEqual([]);
    const other = (await testTenant(operatorDb, `form-mail-other-${run}`)).id;
    expect(await invoker.run(useCases.getFormMailSettings, adminOf(other), {})).toMatchObject({
      version: 0,
    });
    await expect(
      invoker.run(useCases.getFormMailStatus, adminOf(other), {
        submissionId: accepted.submissionId,
      })
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(await formMailSource(delivery)({ ...event, tenantId: other })).toBeNull();
    await closeTenantWork(operatorDb, [other]);
  });

  it('atomically reserves a tenant monthly mail budget and rejects simultaneous stale configuration writes', async () => {
    const id = (await testTenant(operatorDb, `form-budget-${run}`)).id;
    const principal = adminOf(id);
    const settings = { templates: [], forms: [] };
    const writes = await Promise.all([
      uow.run(principal, (ctx) => ctx.formMail.save(0, settings)),
      uow2.run(principal, (ctx) => ctx.formMail.save(0, settings)),
    ]);
    expect(writes.filter(Boolean)).toHaveLength(1);
    const reserve = (u: typeof uow) =>
      u.run(principal, (ctx) => ctx.formMail.reserveBudget('2026-11', 1, 1));
    expect((await Promise.all([reserve(uow), reserve(uow2)])).sort()).toEqual([false, true]);
    // A new runtime sees the reservation; a different month resets it without erasure refunds.
    expect(await reserve(uow2)).toBe(false);
    expect(await uow.run(principal, (ctx) => ctx.formMail.reserveBudget('2026-12', 1, 1))).toBe(
      true
    );
    // The shared tenant sends real mail in the wall-clock month, so probe it with a month no
    // submission can carry; a calendar month here broke on 2026-12-01.
    expect(
      await uow.run(adminOf(tenantId), (ctx) => ctx.formMail.reserveBudget('2000-01', 0, 0))
    ).toBe(true);
    await closeTenantWork(operatorDb, [id]);
  });
  it('persists pinned feeds, deduplicates confirmation delivery across pools and isolates source lookup', async () => {
    const id = (await testTenant(operatorDb, `form-feed-${run}`)).id;
    const admin = adminOf(id);
    const form = uuidv7();
    await uow.run(admin, (ctx) => ctx.forms.insert(probeForm(form)));
    const c = await uow.run(admin, async (ctx) => {
      const created = await ctx.connections.insert(
        {
          id: uuidv7(),
          provider: 'webhook',
          accountRef: null,
          externalOwner: 'Example',
          maintainer: 'Operator',
          purpose: 'Newsletter',
          direction: 'outbound',
          dataAuthority: 'mycel',
          consentAuthority: 'mycel',
          consentScopes: ['newsletter'],
          formIds: [form],
          destination: 'https://hooks.example.org/feed',
          contractVersion: 'v1',
          adapterVersion: 'v1',
        },
        clock.now()
      );
      const credential = (await ctx.connections.replaceCredential(
        created.id,
        created.version,
        'synthetic-secret',
        null,
        clock.now()
      ))!;
      return (await ctx.connections.state(created.id, credential.version, 'active', clock.now()))!;
    });
    const value = {
      feeds: [
        {
          id: 'news',
          formId: form,
          enabled: true,
          connectionId: c.id,
          connectionVersion: c.version,
          scope: 'newsletter',
          confirmationOwner: 'mycel' as const,
          mapping: [{ fieldId: 'email', target: 'email' }],
        },
      ],
    };
    const actor = { kind: 'system' as const, id: 'feed-test' };
    const writes = await Promise.all(
      [uow, uow2].map((u) => u.run(admin, (ctx) => ctx.formFeeds.save(0, value, actor)))
    );
    expect(writes.filter(Boolean)).toHaveLength(1);
    const accepted = await invoker.run(useCases.submitForm, admin, {
      formId: form,
      locale: 'en',
      values: { email: 'feed@example.org', consent: true },
    });
    if (accepted.status !== 'accepted') throw new Error(accepted.status);
    const token = await signConfirmToken(
      signer,
      { tenantId: id, submissionId: accepted.submissionId, list: 'newsletter' },
      clock.now()
    );
    await invoker.run(useCases.confirmSubscription, admin, { token });
    const sub = (await uow2.run(admin, (ctx) => ctx.submissions.findById(accepted.submissionId)))!;
    const pin = sub.evaluation!.feedActions![0]!;
    const event = {
      id: uuidv7(),
      tenantId: id,
      type: 'consent.given',
      occurredAt: sub.confirmedAt!,
      actor: admin.actor,
      props: {
        email: 'feed@example.org',
        submissionId: sub.id,
        formId: form,
        list: 'newsletter',
        locale: 'en',
        consentTextVersion: sub.consentTextVersion,
        confirmedAt: sub.confirmedAt!.toISOString(),
      },
    };
    await Promise.all([uow, uow2].map((u) => formFeedSubscriber(u).handle(event)));
    const rows = await uow.run(admin, (ctx) => ctx.connectionIntents.list(c.id, 10));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      businessId: pin.businessId,
      mappingVersion: pin.version,
      source: FORM_FEED_SOURCE,
    });
    expect(await uow2.run(admin, (ctx) => formFeedSource.prepare(ctx, rows[0]!))).toMatchObject({
      ready: true,
      payload: { data: { fields: { email: 'feed@example.org' } } },
    });
    expect(
      await uow.run(adminOf(tenantId), (ctx) =>
        ctx.submissions.findByFeedBusinessId(pin.businessId)
      )
    ).toBeNull();
    await uow.run(admin, (ctx) => ctx.erasures.register(rows[0]!.supporterId!, 'feed@example.org'));
    // Registration blocks the common dispatch guard immediately, before asynchronous scrubbing.
    expect(await uow.run(admin, (ctx) => ctx.connectionIntents.erased(rows[0]!.supporterId!))).toBe(
      true
    );
    await closeTenantWork(operatorDb, [id]);
  });
});

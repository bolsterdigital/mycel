// Newsletter editions against Postgres (migration 0070; ADR 018 rule 4, ADR 019 rules 5, 6 and
// 8). The memory suite (core `mailing/edition.test.ts`) proves what is sent to whom; this one
// proves what only the database can: the application role cannot change or delete what was
// sent, two workers on one edition make one provider call per recipient, the member page reads
// confirmed consent only and in id order, the intent rows hold no address, and an erasure takes
// the erased supporter's edition intent with it.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  DEFAULT_ACCESS,
  EDITION_SUBSCRIBER,
  Invoker,
  buildRegistry,
  deliverEdition,
  readMailOutcomes,
  runScheduledEdition,
  type Principal,
  recipientIntentKey,
  useCases,
  type EditionMailDeps,
  type MailMessage,
  type Mailer,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryMailer,
  adminOf,
  memoryPlatform,
  pageDocument,
  runSuffix,
} from '@mycel/core/testing';
import {
  applyErasures,
  createDb,
  createTenantDirectory,
  createUnitOfWork,
  uuidv7,
  uuidv7Ids,
  withTenant,
} from './index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from './testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

const SITE = { name: 'M', url: 'http://localhost:5173/m', defaultLocale: 'nl' };
const LIST = 'newsletter';

class RecordingMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  readonly keys: string[] = [];
  async send(message: MailMessage, key: string) {
    this.sent.push(message);
    this.keys.push(key);
    // Long enough for a second worker to meet the claim in flight.
    await new Promise((r) => setTimeout(r, 20));
    return { providerId: `p-${this.sent.length}` };
  }
  async lookup() {
    return { providerIds: this.sent.map((_m, i) => `p-${i + 1}`) };
  }
}

describe.skipIf(skip)('mail editions over Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const appDb2 = createDb(appUrl);
  const clock = { now: () => new Date() };
  const signer = new FakeSigner();
  const uowOn = (db: typeof appDb) =>
    createUnitOfWork(db, {
      clock,
      ids: uuidv7Ids,
      signer,
      connectionCredentialKey: 'ab'.repeat(32),
      inputHasher: new FakeInputHasher(),
      dns: new FakeDns(),
      platform: memoryPlatform,
      emailRenderer: {
        render: (e) => ({
          html: `<h1>${e.title}</h1><a href="${e.unsubscribe?.href}">x</a>`,
          text: `${e.title} ${e.unsubscribe?.href}`,
        }),
      },
    });
  const uow = uowOn(appDb);
  const invoker = new Invoker(buildRegistry(), uow);
  const run = runSuffix();
  let tenantId = '';
  let itemId = '';
  const members: { id: string; email: string }[] = [];

  const depsOn = (mailer: Mailer, db: typeof appDb): EditionMailDeps => ({
    mailer,
    signer,
    clock,
    tenants: createTenantDirectory(appDb),
    uow: uowOn(db),
    from: { email: 'noreply@example.org' },
    platform: memoryPlatform,
    access: async () => DEFAULT_ACCESS,
    reconcileLagMs: 0,
  });
  const supporter = async (name: string, lists: string[], pendingLists: string[] = []) => {
    const row = { id: uuidv7(), email: `${name}-${run}@example.org` };
    const at = new Date().toISOString();
    await uow.run(adminOf(tenantId), (ctx) =>
      ctx.supporters.saveProjection({
        ...row,
        lists,
        pendingLists,
        grants: [],
        lastSeenAt: null,
        mailBlock: null,
        firstSeen: at,
        lastActivity: at,
        appliedThrough: { at, id: 'fixture' },
      })
    );
    return row;
  };
  const send = () =>
    invoker.run(useCases.sendEdition, adminOf(tenantId), { itemId, locales: ['nl'], site: SITE });
  const intents = async (editionId: string) =>
    (
      await withTenant(appDb, adminOf(tenantId), (trx) =>
        trx
          .selectFrom('mail_sends')
          .selectAll()
          .where('event_id', '=', editionId)
          .orderBy('key')
          .execute()
      )
    ).map((r) => r.key);

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    tenantId = (await testTenant(operatorDb, `editions-${run}`, { name: 'M' })).id;
    const admin = adminOf(tenantId);
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: `edition-${run}`,
      document: {
        ...pageDocument({ title: { nl: 'Nieuws', en: 'News' } }),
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
    members.push(await supporter('ada', [LIST]), await supporter('bob', [LIST, 'events']));
    await supporter('pending', [], [LIST]);
    await supporter('other', ['events']);
  });

  afterAll(async () => {
    await closeTenantWork(operatorDb, [tenantId]);
    await operatorDb.destroy();
    await appDb.destroy();
    await appDb2.destroy();
  });

  it('reads confirmed members only, in id order and page by page', async () => {
    const ids = members.map((m) => m.id).sort();
    const page = (after: string | null, limit: number) =>
      uow.run(adminOf(tenantId), async (ctx) =>
        (await ctx.supporters.members(LIST, { after, limit })).map((p) => p.id)
      );
    expect(await page(null, 10)).toEqual(ids);
    expect(await page(null, 1)).toEqual([ids[0]]);
    expect(await page(ids[0]!, 10)).toEqual([ids[1]]);
    expect(await uow.run(adminOf(tenantId), (ctx) => ctx.supporters.countMembers(LIST))).toBe(2);
  });

  it('keeps an edition as it was sent: the application role cannot change or delete it', async () => {
    const { editionId, recipients } = await send();
    expect(recipients).toBe(2);
    const attempt = (statement: ReturnType<typeof sql>) =>
      withTenant(appDb, adminOf(tenantId), (trx) => statement.execute(trx));
    for (const column of [
      'html',
      'text',
      'subject',
      'revision_id',
      'list',
      'recipients',
      'skipped',
    ])
      await expect(
        attempt(sql`update mail_editions set ${sql.ref(column)} = ${sql.ref(column)}
                    where id = ${editionId}`)
      ).rejects.toThrow(/permission denied/);
    await expect(attempt(sql`delete from mail_editions where id = ${editionId}`)).rejects.toThrow(
      /permission denied/
    );
    // The delivery's two columns are the whole of what moves.
    await uow.run(adminOf(tenantId), (ctx) => ctx.mailEditions.advance(editionId, members[0]!.id));
    expect(
      await uow.run(adminOf(tenantId), (ctx) => ctx.mailEditions.get(editionId))
    ).toMatchObject({ deliveredThrough: members[0]!.id, completedAt: null, recipients: 2 });
    // The list of the item's editions carries the subject, not the mail.
    const listed = await uow.run(adminOf(tenantId), (ctx) => ctx.mailEditions.forItem(itemId));
    expect(listed[0]).toEqual({
      id: editionId,
      itemId,
      list: LIST,
      recipients: 2,
      skipped: 0,
      sentAt: expect.any(Date),
      completedAt: null,
      locales: [{ locale: 'nl', subject: 'Het nieuws' }],
    });
  });

  it('reads the previous sent revision of the same edition list and locale', async () => {
    const admin = adminOf(tenantId);
    const made = await invoker.run(useCases.createItem, admin, {
      document: {
        ...pageDocument({ title: { nl: 'Eerdere nieuwsbrief', en: 'Previous newsletter' } }),
        type: 'article',
        profile: 'edition',
        delivery: { email: { listId: LIST, subject: { nl: 'Nieuws' } } },
        blocks: [{ type: 'overview', version: 1, props: { limit: '1' } }],
      },
    });
    await invoker.run(useCases.sendEdition, admin, {
      itemId: made.item.id,
      locales: ['nl'],
      site: SITE,
      expectedRevisionId: made.revision.id,
    });
    const previous = (locale: string, list = LIST, exclude = itemId) =>
      uow.run(admin, (ctx) => ctx.mailEditions.previous(list, locale, exclude));
    const latest = await invoker.run(useCases.getItem, admin, { itemId: made.item.id });
    expect(latest.revision.id).not.toBe(made.revision.id);
    expect(latest.revision.document.blocks[0]?.props).toMatchObject({
      resolved: { items: { nl: [itemId] } },
    });
    expect(await previous('nl')).toEqual({ itemId: made.item.id, revisionId: latest.revision.id });
    expect(await previous('en')).toBeNull();
    expect(await previous('nl', 'different')).toBeNull();
    expect(await previous('nl', LIST, made.item.id)).toBeNull();
  });

  it('stops the newsletter for whoever bounced, at this site alone, until a new address', async () => {
    const admin = adminOf(tenantId);
    const reader = await supporter('dead', ['bounces']);
    await supporter('fine', ['bounces']);
    const other = (await testTenant(operatorDb, `outcomes-${run}`)).id;
    const at = new Date();
    const providerId = `bounced-${run}`;
    const key = recipientIntentKey(EDITION_SUBSCRIBER, reader.id, uuidv7());
    await uow.run(admin, async (ctx) => {
      await ctx.mailSends.claim(
        { key, subscriber: EDITION_SUBSCRIBER, eventId: uuidv7(), correlation: 'c'.repeat(64) },
        { at, until: at, expected: null }
      );
      await ctx.mailSends.sent(key, at, providerId);
    });
    const feedback = new MemoryMailer();
    feedback.reported.push(
      { providerId, kind: 'bounced', recipient: reader.email, at },
      { providerId: 'not-ours', kind: 'complained', recipient: `fine-${run}@example.org`, at }
    );
    const read = (tenants: string[]) =>
      readMailOutcomes({ feedback, uow, clock, tenantIds: async () => tenants });
    const audience = () => uow.run(admin, (ctx) => ctx.supporters.audience('bounces'));
    // Another site cannot recognise the send, so it changes nothing there or here.
    expect(await read([other])).toBe(0);
    expect(await audience()).toEqual({ recipients: 2, skipped: 0 });
    // Two workers on one reading record it once.
    const both = await Promise.all([read([other, tenantId]), read([tenantId])]);
    expect(both.sort()).toEqual([0, 1]);
    expect(await read([tenantId])).toBe(0);
    expect(await audience()).toEqual({ recipients: 1, skipped: 1 });
    const page = await uow.run(admin, (ctx) =>
      ctx.supporters.members('bounces', { after: null, limit: 10 })
    );
    expect(page.map((p) => p.email)).toEqual([`fine-${run}@example.org`]);
    const stored = () =>
      uow.run(admin, async (ctx) => ({
        send: (await ctx.mailSends.get(key))!.outcome,
        block: (await ctx.supporters.getProjectionById(reader.id))!.mailBlock,
        lists: (await ctx.supporters.getProjectionById(reader.id))!.lists,
      }));
    expect((await stored()).send).toBe('bounced');
    expect((await stored()).block).toEqual({ reason: 'bounced', since: at.toISOString() });
    await closeTenantWork(operatorDb, [other]);
  });

  it('leaves the members of other lists out of an edition that names them', async () => {
    const admin = adminOf(tenantId);
    await supporter('told', ['rubriek', 'podcast']);
    await supporter('told-too', ['rubriek', 'stad']);
    const unconfirmed = await supporter('unconfirmed', ['rubriek'], ['podcast']);
    const only = await supporter('only', ['rubriek']);
    const count = (except?: string[]) =>
      uow.run(admin, (ctx) => ctx.supporters.audience('rubriek', except));
    expect(await count()).toEqual({ recipients: 4, skipped: 0 });
    expect(await count(['podcast'])).toEqual({ recipients: 3, skipped: 0 });
    expect(await count(['podcast', 'stad'])).toEqual({ recipients: 2, skipped: 0 });

    const id = uuidv7();
    await uow.run(admin, async (ctx) => {
      const revisionId = (await ctx.content.get(itemId))!.latestRevisionId;
      const mail = { subject: 'Rubriek', html: '<p>x</p>', text: 'x' };
      await ctx.mailEditions.insert({
        id,
        itemId,
        list: 'rubriek',
        recipients: 2,
        skipped: 0,
        exceptLists: ['podcast', 'stad'],
        sentAt: new Date(),
        locales: [{ locale: 'nl', revisionId, ...mail }],
      });
    });
    const mailer = new RecordingMailer();
    await deliverEdition(depsOn(mailer, appDb), tenantId, id);
    expect(mailer.sent.map((m) => m.to.email).sort()).toEqual([only.email, unconfirmed.email]);
  });

  it('serialises two workers on the same scheduled edition and reads the current key', async () => {
    const admin = adminOf(tenantId);
    const key = await invoker.run(useCases.createKey, admin, {
      name: 'Newsletter planner',
      capabilities: ['mailing:send', 'content:publish'],
    });
    const planner: Principal = {
      ...admin,
      actor: { kind: 'api-key', keyId: key.id },
      capabilities: ['mailing:send', 'content:publish'],
    };
    const id = (
      await invoker.run(useCases.createItem, admin, {
        document: {
          ...pageDocument({ title: { nl: 'Scheduled' }, locales: ['nl'] }),
          type: 'article',
          profile: 'edition',
          delivery: { email: { listId: LIST, subject: { nl: 'Scheduled' } } },
        },
      })
    ).item.id;
    const at = new Date(Date.now() + 60_000);
    await invoker.run(useCases.scheduleEdition, planner, {
      itemId: id,
      locales: ['nl'],
      site: SITE,
      at: at.toISOString(),
    });
    const job = await uow.run(admin, async (ctx) => ({
      itemId: id,
      scheduleId: (await ctx.mailEditions.schedule(id))!.id,
    }));
    const run = (db: typeof appDb) =>
      uowOn(db).run(admin, (ctx) => runScheduledEdition({ ...ctx, clock: { now: () => at } }, job));
    await Promise.all([run(appDb), run(appDb2)]);
    const result = await invoker.run(useCases.listEditions, admin, { itemId: id });
    expect(result.editions).toHaveLength(1);
    expect(result.schedule).toBeNull();
  });

  it('makes one provider call per recipient when two workers run one edition', async () => {
    const { editionId } = await send();
    const mailer = new RecordingMailer();
    await Promise.all([
      deliverEdition(depsOn(mailer, appDb), tenantId, editionId),
      deliverEdition(depsOn(mailer, appDb2), tenantId, editionId),
    ]);
    // A run that met a claim in flight leaves it to that claim; a later run finds it sent.
    await deliverEdition(depsOn(mailer, appDb), tenantId, editionId);
    const expected = members
      .map((m) => recipientIntentKey(EDITION_SUBSCRIBER, m.id, editionId))
      .sort();
    expect([...mailer.keys].sort()).toEqual(expected);
    expect(await intents(editionId)).toEqual(expected);
    expect(mailer.sent.map((m) => m.to.email).sort()).toEqual(members.map((m) => m.email).sort());

    // No address in the intent rows or in the edition: ids and a hash only.
    const rows = await withTenant(appDb, adminOf(tenantId), async (trx) => [
      ...(await trx
        .selectFrom('mail_sends')
        .selectAll()
        .where('event_id', '=', editionId)
        .execute()),
      ...(await trx.selectFrom('mail_editions').selectAll().where('id', '=', editionId).execute()),
    ]);
    expect(JSON.stringify(rows)).not.toContain('@example.org');
  });

  it("deletes an erased supporter's edition intent and sends them no later edition", async () => {
    const eve = await supporter('eve', [LIST]);
    const first = await send();
    const mailer = new RecordingMailer();
    await deliverEdition(depsOn(mailer, appDb), tenantId, first.editionId);
    const hers = recipientIntentKey(EDITION_SUBSCRIBER, eve.id, first.editionId);
    expect(await intents(first.editionId)).toContain(hers);

    await invoker.run(useCases.eraseSupporter, adminOf(tenantId), { supporterId: eve.id });
    await applyErasures(operatorDb, tenantId);
    const left = await intents(first.editionId);
    expect(left).not.toContain(hers);
    expect(left).toHaveLength(2);
    expect(await applyErasures(operatorDb, tenantId)).toBe(0);

    const second = await send();
    expect(second.recipients).toBe(2);
    await deliverEdition(depsOn(mailer, appDb), tenantId, second.editionId);
    expect(mailer.sent.filter((m) => m.to.email === eve.email)).toHaveLength(1);
  });
});

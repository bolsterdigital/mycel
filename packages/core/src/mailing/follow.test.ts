// Following a section by mail (ADR 010 rule 10), in memory: which publication announces
// an article, that it does so once, what is skipped, and what reaches the provider through the
// edition delivery. The provider is the outside world: `MemoryMailer` records what it accepted.
// The tables' RLS is in packages/db.

import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ACCESS, type TenantAccess } from '../entitlements/model.js';
import { Invoker } from '../invoke.js';
import type { Subscriber } from '../ports.js';
import { anonymousPrincipal, systemPrincipal } from '../principal.js';
import { ingest, supporterIngestSubscriber } from '../supporters/service.js';
import { SupporterEvent } from '../supporters/events.js';
import {
  expectCode,
  FakeClock,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  pageDocument,
  principal,
  probeForm,
  probeTenant,
  TENANT,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { CONTENT_FIRST_PUBLISHED } from '../content/publication/first-published.js';
import { deliverEdition, type EditionMailDeps } from './edition-delivery.js';
import { EDITION_SENT } from './edition.js';
import { UNSUBSCRIBE_PLACEHOLDER } from './email.js';
import { FOLLOW_TEST_REQUESTED, followSubscriber, followTestMailSubscriber } from './follow.js';
import { ONE_CLICK_VALUE } from './unsubscribe.js';

const LIST = 'de-revolte';
const FORM = '00000000-0000-7000-8002-000000000001';
const OTHER_FORM = '00000000-0000-7000-8002-000000000002';
const DAY = 24 * 60 * 60 * 1000;

describe('mailing.follow', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let mailer: MemoryMailer;
  let access: TenantAccess;
  let deps: EditionMailDeps;
  let subscribers: Subscriber[];
  let revolte: string;
  let vandaag: string;
  let n = 0;

  const admin = systemPrincipal(TENANT, 'test');
  const article = (title: string, sectionId: string | null, over: Record<string, unknown> = {}) =>
    invoker.run(useCases.createItem, admin, {
      slug: `${title.toLowerCase().replace(/\W+/g, '-')}-${++n}`,
      document: {
        ...pageDocument({ title: { nl: title, en: `${title} (en)` } }),
        type: 'article' as const,
        sectionId,
        lead: { nl: `Over ${title}`, en: `About ${title}` },
        ...over,
      },
    });
  const publish = async (itemId: string, revisionId: string, locales = ['nl', 'en']) => {
    for (const locale of locales)
      await invoker.run(useCases.publishItem, admin, { itemId, revisionId, locale });
  };
  const follow = (enabled = true, sectionId = revolte, formId = FORM) =>
    invoker.run(useCases.updateFollow, admin, { sectionId, formId, enabled });
  const join = (email: string, props: Record<string, unknown> = {}) =>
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
          props: { list: LIST, confirmed: true, locale: 'nl', ...props },
        })
      )
    );
  const editions = () => uow.store.outbox.filter((e) => e.type === EDITION_SENT);
  const announcements = () =>
    [...uow.store.tenants.get(TENANT)!.mailFollowAnnouncements.values()].map((a) => ({
      itemId: a.itemId,
      skipped: a.skipped,
      sent: !!a.editionId,
    }));
  /** Hand the outbox to the subscribers, then deliver every edition that was stored. */
  const settle = async () => {
    const sent = new Set(editions().map((e) => e.id));
    await uow.drain(subscribers);
    for (const id of new Set(editions().map((e) => e.id)))
      if (!sent.has(id)) await deliverEdition(deps, TENANT, id);
  };
  const subjects = () => mailer.sent.map((m) => `${m.to.email} ${m.subject}`);

  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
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
    subscribers = [supporterIngestSubscriber(uow), followSubscriber(deps)];
    await uow.run(admin, async (ctx) => {
      await ctx.forms.insert({ ...probeForm(FORM), list: LIST });
      await ctx.forms.insert({ ...probeForm(OTHER_FORM), kind: 'contact' });
    });
    revolte = (
      await invoker.run(useCases.createSection, admin, {
        slug: 'de-revolte',
        title: { nl: 'De Revolte', en: 'The Revolt' },
      })
    ).id;
    vandaag = (
      await invoker.run(useCases.createSection, admin, {
        slug: 'vandaag',
        title: { nl: 'Vandaag' },
      })
    ).id;
    uow.store.outbox.splice(0);
  });

  it('announces a new article once, as an edition with a short mail per locale', async () => {
    await join('ada@example.org');
    await join('bob@example.org', { locale: 'en' });
    await follow();
    clock.advance(1000);
    const { item, revision } = await article('Wordt Nederland België?', revolte);
    await publish(item.id, revision.id);
    await settle();

    expect(editions()).toHaveLength(1);
    expect(announcements()).toEqual([{ itemId: item.id, skipped: null, sent: true }]);
    expect(subjects().sort()).toEqual([
      'ada@example.org De Revolte: Wordt Nederland België?',
      'bob@example.org The Revolt: Wordt Nederland België? (en)',
    ]);
    const mail = mailer.sent.find((m) => m.to.email === 'ada@example.org')!;
    expect(mail.stream).toBe('bulk');
    expect(mail.headers?.['List-Unsubscribe-Post']).toBe(ONE_CLICK_VALUE);
    expect(mail.html).not.toContain(UNSUBSCRIBE_PLACEHOLDER);
    expect(mail.text).toContain('Over Wordt Nederland België?');
    expect(mail.text).toContain('Nieuw in De Revolte');
    expect(mail.text).toContain('Lees het artikel');
    // The trigger and the edition event name ids only.
    expect(JSON.stringify(uow.store.outbox.map((e) => e.props))).not.toContain('@');
  });

  it('sends nothing for a correction, a republication or a translation published later', async () => {
    await join('ada@example.org');
    await follow();
    clock.advance(1000);
    const { item, revision } = await article('Eerste aflevering', revolte);
    await publish(item.id, revision.id, ['nl']);
    await settle();
    expect(mailer.sent).toHaveLength(1);

    const saved = await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: {
        ...pageDocument({ title: { nl: 'Eerste aflevering, verbeterd', en: 'First' } }),
        type: 'article' as const,
        sectionId: revolte,
      },
    });
    await publish(item.id, saved.revision.id, ['nl']);
    await invoker.run(useCases.unpublishItem, admin, { itemId: item.id, locale: 'nl' });
    await publish(item.id, saved.revision.id, ['nl', 'en']);
    // Only the first publication of `en` raises the trigger again; the announcement is taken.
    expect(
      uow.store.outbox.filter((e) => e.type === CONTENT_FIRST_PUBLISHED).map((e) => e.props.locale)
    ).toEqual(['en']);
    await settle();
    expect(mailer.sent).toHaveLength(1);
    expect(announcements()).toEqual([{ itemId: item.id, skipped: null, sent: true }]);
  });

  it('announces nothing for a locale taken offline before the trigger is handled', async () => {
    await join('ada@example.org');
    await follow();
    clock.advance(1000);
    const { item, revision } = await article('Even online', revolte);
    await publish(item.id, revision.id, ['nl']);
    await invoker.run(useCases.unpublishItem, admin, { itemId: item.id, locale: 'nl' });
    await settle();
    expect(mailer.sent).toEqual([]);
    expect(announcements()).toEqual([]);
  });

  it('handles the same trigger twice as once', async () => {
    await join('ada@example.org');
    await follow();
    clock.advance(1000);
    const { item, revision } = await article('Twee keer', revolte);
    await publish(item.id, revision.id, ['nl']);
    const trigger = uow.store.outbox.find((e) => e.type === CONTENT_FIRST_PUBLISHED)!;
    const sub = followSubscriber(deps);
    await sub.handle(trigger);
    await sub.handle(trigger);
    expect(editions()).toHaveLength(1);
  });

  it('announces nothing published before it was on, while off, restricted, elsewhere or a page', async () => {
    await join('ada@example.org');
    const before = await article('Van vroeger', revolte);
    await publish(before.item.id, before.revision.id);
    await follow(false);
    const off = await article('Terwijl het uit stond', revolte);
    await publish(off.item.id, off.revision.id);
    clock.advance(1000);
    await follow();
    clock.advance(1000);
    // An import keeps its first publication from before switching on.
    const imported = await article('Uit het archief', revolte);
    await invoker.run(useCases.publishItem, admin, {
      itemId: imported.item.id,
      revisionId: imported.revision.id,
      locale: 'nl',
      firstPublishedAt: new Date(clock.now().getTime() - 30 * DAY).toISOString(),
    });
    const closed = await article('Voor steuners', revolte, {
      access: { level: 'members', teaser: 'lead' },
    });
    await publish(closed.item.id, closed.revision.id);
    const elsewhere = await article('Andere rubriek', vandaag);
    await publish(elsewhere.item.id, elsewhere.revision.id);
    const none = await article('Zonder rubriek', null);
    await publish(none.item.id, none.revision.id);
    await settle();
    expect(mailer.sent).toEqual([]);
    expect(announcements()).toEqual([]);
  });

  it('starts over from the moment it is switched on again', async () => {
    await join('ada@example.org');
    await follow();
    await follow(false);
    clock.advance(1000);
    const off = await article('Uit', revolte);
    await publish(off.item.id, off.revision.id);
    await settle();
    clock.advance(1000);
    await follow();
    const since = (await invoker.run(useCases.listFollows, admin, {})).follows[0]!.enabledSince;
    expect(since).toBe(clock.now().toISOString());
    clock.advance(1000);
    const on = await article('Aan', revolte);
    await publish(on.item.id, on.revision.id);
    await settle();
    expect(subjects()).toEqual(['ada@example.org De Revolte: Aan']);
  });

  it('records a skip for an empty list and past the monthly limit, and sends nothing', async () => {
    await follow();
    clock.advance(1000);
    const empty = await article('Niemand', revolte);
    await publish(empty.item.id, empty.revision.id);
    await settle();
    await join('ada@example.org');
    await join('bob@example.org');
    clock.advance(1000);
    access = {
      ...DEFAULT_ACCESS,
      entitlements: { ...DEFAULT_ACCESS.entitlements, 'mail.monthly_max': 1 },
    };
    const full = await article('Te veel', revolte);
    await publish(full.item.id, full.revision.id);
    await settle();
    expect(mailer.sent).toEqual([]);
    expect(announcements()).toEqual([
      { itemId: empty.item.id, skipped: 'no_recipients', sent: false },
      { itemId: full.item.id, skipped: 'monthly_limit', sent: false },
    ]);
    const { follows } = await invoker.run(useCases.listFollows, admin, {});
    expect(follows[0]).toMatchObject({
      sectionId: revolte,
      list: LIST,
      enabled: true,
      followers: 2,
      latest: { itemId: full.item.id, editionId: null, skipped: 'monthly_limit' },
    });
    expect(JSON.stringify(follows)).not.toContain('@');
  });

  it.each(['site', 'none'] as const)(
    'records an article as skipped where the site may send no bulk mail (%s)',
    async (sendsFrom) => {
      await join('ada@example.org');
      await follow();
      uow.bulkMail.sendsFrom = sendsFrom;
      clock.advance(1000);
      const { item, revision } = await article('Zonder afzender', revolte);
      await publish(item.id, revision.id);
      await settle();
      expect(mailer.sent).toEqual([]);
      expect(announcements()).toEqual([
        { itemId: item.id, skipped: 'no_sending_domain', sent: false },
      ]);
    }
  );

  it('is switched by mailing:send, never by publishing alone, and only to a signup form', async () => {
    const publisher = principal({ capabilities: ['content:read', 'content:publish'] });
    await expectCode(
      invoker.run(useCases.updateFollow, publisher, {
        sectionId: revolte,
        formId: FORM,
        enabled: true,
      }),
      'forbidden'
    );
    await expectCode(follow(true, revolte, OTHER_FORM), 'conflict');
    await expectCode(follow(true, '00000000-0000-7000-8000-00000000ffff'), 'conflict');
    await expectCode(follow(true, revolte, '00000000-0000-7000-8000-00000000ffff'), 'conflict');
  });

  it('sends a test announcement to the operator who asked, and to nobody else', async () => {
    await join('ada@example.org');
    await follow(false);
    const { item, revision } = await article('Proef', revolte, {
      presentation: { profile: 'media' },
    });
    await publish(item.id, revision.id);
    await settle();
    const member = await invoker.run(useCases.inviteMember, admin, {
      email: 'editor@example.org',
      capabilities: ['content:read', 'mailing:send'],
    });
    const editor = principal({
      actor: { kind: 'operator', operatorId: member.operatorId },
      capabilities: ['content:read', 'mailing:send'],
    });
    expect(
      await invoker.run(useCases.testFollow, editor, { sectionId: revolte, itemId: item.id })
    ).toEqual({ status: 'queued' });
    const events = uow.store.outbox.filter((e) => e.type === FOLLOW_TEST_REQUESTED);
    const send = followTestMailSubscriber(deps);
    for (const event of [...events, events[0]!]) await send.handle(event);
    expect(mailer.sent.map((m) => [m.to.email, m.subject, m.stream])).toEqual([
      ['editor@example.org', '[Test] De Revolte: Proef', 'transactional'],
    ]);
    expect(mailer.sent[0]!.text).toContain('Bekijk de aflevering');
    expect(announcements()).toEqual([]);

    await expectCode(
      invoker.run(useCases.testFollow, editor, { sectionId: vandaag, itemId: item.id }),
      'conflict'
    );
    await expectCode(
      invoker.run(
        useCases.testFollow,
        principal({ actor: { kind: 'api-key', keyId: 'k' }, capabilities: ['mailing:send'] }),
        { sectionId: revolte, itemId: item.id }
      ),
      'forbidden'
    );
  });
  it('names the signup form on the public section only while following is on', async () => {
    const visitor = anonymousPrincipal(TENANT, ['content:read']);
    const shown = async () =>
      (
        await invoker.run(useCases.getPublicSection, visitor, {
          slug: 'de-revolte',
          locale: 'nl',
        })
      ).section.follow;
    expect(await shown()).toBeNull();
    await follow();
    expect(await shown()).toEqual({ formId: FORM });
    await follow(false);
    expect(await shown()).toBeNull();
  });
});

// An article as a newsletter (ADR 010 rules 8 and 9, ADR 018 rule 4, ADR 019 rules 5 and 6), in
// memory: what `mailing.edition.send` stores and refuses, and what the delivery job hands to the
// provider, to whom, how often and how fast. The provider is the outside world: `MemoryMailer`
// records what it accepted. The edition's immutability under the database grant and the member
// query are in packages/db/src/mailing.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { chartExamples } from '../content/blocks/chart.js';
import { DEFAULT_ACCESS, type TenantAccess } from '../entitlements/model.js';
import { Invoker } from '../invoke.js';
import { systemPrincipal } from '../principal.js';
import { ingest } from '../supporters/service.js';
import { SupporterEvent } from '../supporters/events.js';
import { DEFAULT_THEME } from '../theme/presets.js';
import {
  expectCode,
  FakeClock,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  pageDocument,
  principal,
  probeTenant,
  TENANT,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { exampleId } from '../util/ids.js';
import {
  deliverEdition,
  EDITION_SUBSCRIBER,
  editionMailSource,
  editionTestMailSubscriber,
  type EditionMailDeps,
} from './edition-delivery.js';
import { EDITION_SENT, EDITION_TEST_REQUESTED } from './edition.js';
import { runScheduledEdition } from './edition-schedule.js';
import { parseJobPayload } from '../jobs/types.js';
import { inboxPreview, UNSUBSCRIBE_PLACEHOLDER, type EmailDocument } from './email.js';
import { mailImageKey } from './images.js';
import { MailRefusedError, type Mailer } from './ports.js';
import { recipientIntentKey } from './send-attempts.js';
import { ONE_CLICK_VALUE } from './unsubscribe.js';

const SITE = { name: 'Probe', url: 'http://localhost:5173/probe', defaultLocale: 'nl' };
const MINUTE = 60 * 1000;
const LIST = 'newsletter';

describe('mailing.edition', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let mailer: MemoryMailer;
  let access: TenantAccess;
  let deps: EditionMailDeps;
  let itemId: string;
  let n = 0;

  const admin = systemPrincipal(TENANT, 'test');
  const article = (over: Record<string, unknown> = {}) => ({
    ...pageDocument({ title: { nl: 'Nieuws van november', en: 'News of November' } }),
    type: 'article' as const,
    delivery: { email: { listId: LIST, subject: { nl: 'Het nieuws', en: 'The news' } } },
    ...over,
  });
  const publish = async (id: string, revisionId: string, locales = ['nl', 'en']) => {
    for (const locale of locales)
      await invoker.run(useCases.publishItem, admin, { itemId: id, revisionId, locale });
  };
  const signup = (
    email: string,
    props: Record<string, unknown> = {},
    type = 'newsletter.subscribed'
  ) =>
    uow.run(admin, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `signup-${++n}`,
          type,
          email,
          occurred_at: new Date(clock.now().getTime() - 60_000 + n).toISOString(),
          source: 'test',
          source_site: 'urn:test',
          source_ref: `test:${n}`,
          props: { list: LIST, confirmed: true, locale: 'nl', ...props },
        })
      )
    );
  const idOf = async (email: string) =>
    (await uow.run(admin, (ctx) => ctx.supporters.getProjection(email)))!.id;
  const send = (locales = ['nl', 'en'], as = admin) =>
    invoker.run(useCases.sendEdition, as, { itemId, locales, site: SITE });
  const edition = (id: string) => uow.run(admin, (ctx) => ctx.mailEditions.get(id));
  const deliver = (id: string) => deliverEdition(deps, TENANT, id);
  const to = () => mailer.sent.map((m) => m.to.email).sort();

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
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: 'november',
      document: article(),
    });
    itemId = item.id;
    await publish(item.id, revision.id);
  });

  it('uses the localized preview line and shortens the lead at a word boundary', () => {
    expect(inboxPreview('Override', 'Original')).toBe('Override');
    const lead = `${'a'.repeat(140)} additional words come after the limit`;
    expect(inboxPreview(undefined, lead)).toBe('a'.repeat(140));
  });

  describe('scheduled editions', () => {
    const plannedDraft = async () => {
      await signup('scheduled-reader@example.org');
      const created = await invoker.run(useCases.createItem, admin, {
        document: article({ profile: 'edition' }),
      });
      const member = await invoker.run(useCases.inviteMember, admin, {
        email: 'planner@example.org',
        capabilities: ['mailing:send', 'content:publish', 'content:write'],
      });
      const planner = principal({
        actor: { kind: 'operator', operatorId: member.operatorId },
        capabilities: member.capabilities,
      });
      const input = {
        itemId: created.item.id,
        locales: ['nl'],
        site: SITE,
        at: new Date(clock.now().getTime() + MINUTE).toISOString(),
      };
      return { created, planner, member, input };
    };
    const latestJob = () =>
      parseJobPayload(
        'mailing.edition.schedule',
        uow.store.jobs.filter((j) => j.type === 'mailing.edition.schedule').at(-1)!.payload
      );
    const run = (job = latestJob()) => uow.run(admin, (ctx) => runScheduledEdition(ctx, job));
    const detail = (id: string) => invoker.run(useCases.listEditions, admin, { itemId: id });

    it.each([
      ['a site needs its own sending domain and has none', 'site', 'no-sending-domain'],
      ['the installation sends no newsletters', 'none', 'not-offered'],
    ] as const)('plans nothing where %s', async (_where, sendsFrom, issue) => {
      const { planner, input } = await plannedDraft();
      uow.bulkMail.sendsFrom = sendsFrom;
      await expectCode(
        invoker.run(useCases.scheduleEdition, planner, input),
        'conflict',
        `mailing.edition.${issue}`
      );
      expect((await detail(input.itemId)).schedule).toBeNull();
    });

    it('sends the latest revision at the minute, with the original planner and one delivery', async () => {
      const { created, planner, input } = await plannedDraft();
      await invoker.run(useCases.scheduleEdition, planner, input);
      expect((await detail(input.itemId)).schedule).toEqual({ at: input.at, failure: null });
      expect(
        (
          await invoker.run(useCases.listItems, admin, {
            profile: 'edition',
            editionScheduled: true,
          })
        ).items.map((i) => i.id)
      ).toEqual([input.itemId]);
      await expectCode(
        invoker.run(useCases.updateItem, principal({ capabilities: ['content:write'] }), {
          itemId: input.itemId,
          baseRevisionId: created.revision.id,
          document: article({ profile: 'edition', title: { nl: 'New copy', en: 'English' } }),
        }),
        'forbidden',
        'mailing.edition.scheduled-write'
      );
      await expectCode(
        invoker.run(useCases.scheduleItem, planner, {
          itemId: input.itemId,
          revisionId: created.revision.id,
          locale: 'nl',
          at: input.at,
        }),
        'conflict',
        'mailing.edition.schedule-web'
      );
      const saved = await invoker.run(useCases.updateItem, planner, {
        itemId: input.itemId,
        baseRevisionId: created.revision.id,
        document: article({
          profile: 'edition',
          delivery: { email: { listId: LIST, subject: { nl: 'Latest subject', en: 'Subject' } } },
        }),
      });
      expect(await run()).toEqual({ next: new Date(input.at) });
      clock.advance(MINUTE);
      await run();
      await run();
      const result = await detail(input.itemId);
      expect(result.schedule).toBeNull();
      expect(result.editions).toHaveLength(1);
      const sent = (await edition(result.editions[0]!.id))!;
      expect(sent.locales[0]).toMatchObject({
        revisionId: saved.revision.id,
        subject: 'Latest subject',
      });
      const published = await invoker.run(useCases.getItem, admin, { itemId: input.itemId });
      expect(published.item.publication[0]).toMatchObject({
        status: 'published',
        publishedRevisionId: saved.revision.id,
      });
      await deliver(sent.id);
      expect(to()).toEqual(['scheduled-reader@example.org']);
    });

    it('withdraws or replaces a plan before it is due and ignores the earlier job', async () => {
      const { planner, input } = await plannedDraft();
      await invoker.run(useCases.scheduleEdition, planner, input);
      const first = latestJob();
      await invoker.run(useCases.unscheduleEdition, planner, { itemId: input.itemId });
      await invoker.run(useCases.scheduleEdition, planner, {
        ...input,
        at: new Date(clock.now().getTime() + 2 * MINUTE).toISOString(),
      });
      clock.advance(MINUTE);
      await run(first);
      expect((await detail(input.itemId)).editions).toEqual([]);
      await invoker.run(useCases.unscheduleEdition, planner, { itemId: input.itemId });
      clock.advance(MINUTE);
      await run();
      expect(await detail(input.itemId)).toEqual({ editions: [], schedule: null });
    });

    it.each(['operator', 'api-key', 'agent', 'late'] as const)(
      'records why a %s plan did not send or publish',
      async (kind) => {
        const { planner, input, member } = await plannedDraft();
        const keyId = exampleId(0xbeef);
        const actor =
          kind === 'api-key'
            ? ({ kind, keyId } as const)
            : kind === 'agent'
              ? ({ kind, keyId, sessionId: 'schedule-probe' } as const)
              : planner.actor;
        const sender = principal({ actor, capabilities: ['mailing:send', 'content:publish'] });
        if (kind === 'api-key' || kind === 'agent')
          await uow.run(admin, (ctx) =>
            ctx.apiKeys.insert({
              id: keyId,
              name: 'planner',
              keyHash: 'fixture',
              prefix: 'probe',
              capabilities: ['mailing:send', 'content:publish'],
              createdBy: admin.actor,
              createdAt: clock.now(),
              expiresAt: null,
            })
          );
        await invoker.run(useCases.scheduleEdition, sender, input);
        if (kind === 'operator')
          await uow.run(admin, (ctx) => ctx.members.remove(member.operatorId));
        if (kind === 'agent' || kind === 'api-key')
          await uow.run(admin, (ctx) => ctx.apiKeys.revoke(keyId, clock.now()));
        clock.advance(kind === 'late' ? 62 * MINUTE : MINUTE);
        await run();
        expect(await detail(input.itemId)).toMatchObject({
          editions: [],
          schedule: { failure: kind === 'late' ? 'late' : 'authorization' },
        });
        expect(
          (
            await invoker.run(useCases.getItem, admin, { itemId: input.itemId })
          ).item.publication.every((state) => state.status === 'draft')
        ).toBe(true);
        expect(to()).toEqual([]);
      }
    );
  });

  it('sends an edition draft once with both capabilities, publishing only a web edition', async () => {
    await signup('edition-reader@example.org');
    const source = await invoker.run(useCases.createItem, admin, {
      slug: 'issue',
      document: article({
        profile: 'edition',
        delivery: {
          web: false,
          email: {
            listId: LIST,
            subject: { nl: 'Onderwerp', en: 'Subject' },
            preheader: { nl: 'Voorbeeldregel' },
          },
        },
      }),
    });
    const input = {
      itemId: source.item.id,
      locales: ['nl', 'en'],
      site: SITE,
      expectedRevisionId: source.revision.id,
    };
    const preview = await invoker.run(useCases.getEdition, admin, {
      itemId: source.item.id,
      locale: 'nl',
      site: SITE,
    });
    expect(preview.subject).toBe('Onderwerp');
    await expect(
      invoker.run(useCases.sendEdition, principal({ capabilities: ['mailing:send'] }), input)
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      invoker.run(useCases.sendEdition, admin, { ...input, expectedRevisionId: exampleId(0xff) })
    ).rejects.toMatchObject({ code: 'conflict' });
    const made = await invoker.run(useCases.sendEdition, admin, input);
    expect((await edition(made.editionId))?.recipients).toBe(1);
    expect(
      (
        await invoker.run(useCases.getItem, admin, { itemId: source.item.id })
      ).item.publication.every((p) => p.status === 'draft')
    ).toBe(true);
    await expect(invoker.run(useCases.sendEdition, admin, input)).rejects.toMatchObject({
      code: 'conflict',
    });
    const copy = await invoker.run(useCases.duplicateItem, admin, { itemId: source.item.id });
    expect(copy.revision.document).toMatchObject({
      profile: 'edition',
      delivery: {
        web: false,
        email: { listId: LIST, subject: { nl: 'Onderwerp' }, preheader: { nl: 'Voorbeeldregel' } },
      },
    });
    expect(copy.item.slug).not.toBe(source.item.slug);
    expect(
      (await invoker.run(useCases.listEditions, admin, { itemId: copy.item.id })).editions
    ).toEqual([]);
    const web = await invoker.run(useCases.createItem, admin, {
      document: article({ profile: 'edition' }),
    });
    await invoker.run(useCases.sendEdition, admin, {
      ...input,
      itemId: web.item.id,
      expectedRevisionId: web.revision.id,
    });
    expect(
      (await invoker.run(useCases.getItem, admin, { itemId: web.item.id })).item.publication.every(
        (p) => p.status === 'published'
      )
    ).toBe(true);
    const sent = await invoker.run(useCases.listItems, admin, {
      type: 'article',
      profile: 'edition',
      editionSent: true,
    });
    expect(sent.items.map((i) => i.id)).toEqual(
      expect.arrayContaining([source.item.id, web.item.id])
    );
    expect(
      (
        await invoker.run(useCases.listItems, admin, {
          type: 'article',
          profile: 'edition',
          editionSent: false,
        })
      ).items.map((i) => i.id)
    ).toEqual([copy.item.id]);
  });

  it('freezes automatic lists per locale at send and refreshes them on duplication', async () => {
    await signup('edition-reader@example.org');
    const make = async (slug: string, title: string, locales = ['nl', 'en']) => {
      clock.advance(1000);
      const made = await invoker.run(useCases.createItem, admin, {
        slug,
        document: article({ title: { nl: title, en: title } }),
      });
      await publish(made.item.id, made.revision.id, locales);
      return made;
    };
    const old = await make('old-story', 'Old story');
    const dutch = await make('dutch-story', 'Dutch story', ['nl']);
    const draft = await invoker.run(useCases.createItem, admin, {
      document: article({
        profile: 'edition',
        blocks: [
          { type: 'overview', version: 1, props: { limit: '1' } },
          {
            type: 'overview',
            version: 1,
            props: { source: 'selection', pinned: [{ itemId: old.item.id }] },
          },
        ],
      }),
    });
    const sent = await invoker.run(useCases.sendEdition, admin, {
      itemId: draft.item.id,
      locales: ['nl', 'en'],
      site: SITE,
      expectedRevisionId: draft.revision.id,
    });
    const stored = (await edition(sent.editionId))!;
    const live = await invoker.run(useCases.getItem, admin, { itemId: draft.item.id });
    const block = live.revision.document.blocks[0]!;
    if (block.type !== 'overview') throw new Error('overview expected');
    expect(block.props.resolved?.items).toEqual({ nl: [dutch.item.id], en: [old.item.id] });
    expect(stored.locales.every((l) => l.revisionId === live.revision.id)).toBe(true);
    expect(live.item.publication.every((l) => l.publishedRevisionId === live.revision.id)).toBe(
      true
    );
    expect(JSON.parse(stored.locales[0]!.html).blocks[0].title).toBe('Dutch story');
    expect(JSON.parse(stored.locales[1]!.html).blocks[0].title).toBe('Old story');
    const newer = await make('new-story', 'New story');
    const listed = (props: typeof block.props, locale: string) =>
      invoker.run(useCases.getOverview, admin, { props, locale });
    expect((await listed(block.props, 'nl')).entries.map((e) => e.id)).toEqual([dutch.item.id]);
    const corrected = await invoker.run(useCases.updateItem, admin, {
      itemId: dutch.item.id,
      baseRevisionId: dutch.revision.id,
      document: { ...dutch.revision.document, title: { nl: 'Corrected story', en: 'Dutch story' } },
    });
    await publish(dutch.item.id, corrected.revision.id, ['nl']);
    expect((await listed(block.props, 'nl')).entries[0]?.title).toBe('Corrected story');
    await invoker.run(useCases.unpublishItem, admin, { itemId: dutch.item.id, locale: 'nl' });
    expect((await listed(block.props, 'nl')).entries).toEqual([]);
    const copy = await invoker.run(useCases.duplicateItem, admin, { itemId: draft.item.id });
    const copied = copy.revision.document.blocks[0]!;
    if (copied.type !== 'overview') throw new Error('overview expected');
    expect(copied.props.resolved).toBeUndefined();
    expect((await listed(copied.props, 'nl')).entries.map((e) => e.id)).toEqual([newer.item.id]);
    const { resolved: _resolved, ...automatic } = block.props;
    const saved = await invoker.run(useCases.updateItem, admin, {
      itemId: draft.item.id,
      baseRevisionId: live.revision.id,
      document: {
        ...live.revision.document,
        blocks: [{ ...block, props: automatic }, ...live.revision.document.blocks.slice(1)],
      },
    });
    expect(saved.revision.document.blocks[0]).toEqual(block);
    expect(copy.revision.document.blocks[1]).toEqual(live.revision.document.blocks[1]);
    expect(
      await invoker.run(useCases.previousEditionPieces, admin, {
        itemId: copy.item.id,
        locale: 'nl',
      })
    ).toEqual({ items: [dutch.item.id, old.item.id], urls: [] });
    expect(await edition(sent.editionId)).toEqual(stored);
  });

  it('keeps the mailed campaign count while a frozen overview reads the live count', async () => {
    await signup('edition-reader@example.org');
    const landing = await invoker.run(useCases.createItem, admin, {
      document: pageDocument({ title: { nl: 'Bibliotheek', en: 'Library' } }),
    });
    await publish(landing.item.id, landing.revision.id);
    const campaign = await invoker.run(useCases.createCampaign, admin, {
      kind: 'petition',
      landingItemId: landing.item.id,
      startingCount: 3214,
      goal: { target: 5000 },
    });
    const draft = await invoker.run(useCases.createItem, admin, {
      document: article({
        profile: 'edition',
        blocks: [
          { type: 'overview', version: 1, props: { source: 'campaign' } },
          { type: 'campaign-card', version: 1, props: { campaignId: campaign.id } },
        ],
      }),
    });
    const sent = await invoker.run(useCases.sendEdition, admin, {
      itemId: draft.item.id,
      locales: ['nl'],
      site: SITE,
      expectedRevisionId: draft.revision.id,
    });
    const stored = (await edition(sent.editionId))!;
    expect(
      JSON.parse(stored.locales[0]!.html).blocks.map((b: { counter: unknown }) => b.counter)
    ).toEqual([
      { text: '3.214 van 5.000 handtekeningen', percent: 64 },
      { text: '3.214 van 5.000 handtekeningen', percent: 64 },
    ]);
    await invoker.run(useCases.updateCampaign, admin, {
      campaignId: campaign.id,
      baseUpdatedAt: campaign.updatedAt,
      startingCount: 4000,
    });
    const block = (await invoker.run(useCases.getItem, admin, { itemId: draft.item.id })).revision
      .document.blocks[0]!;
    if (block.type !== 'overview') throw new Error('overview expected');
    const current = await invoker.run(useCases.getOverview, admin, {
      props: block.props,
      locale: 'nl',
    });
    expect(current.entries[0]?.campaign?.counter?.participants).toBe(4000);
    expect(await edition(sent.editionId)).toEqual(stored);
  });

  it('stores one edition with a row per locale, publishes its event and plans the delivery', async () => {
    await signup('ada@example.org');
    await signup('bob@example.org');
    await signup('pending@example.org', { confirmed: false });
    const out = await send();
    expect(out).toMatchObject({ list: LIST, recipients: 2, locales: ['nl', 'en'] });

    const stored = (await edition(out.editionId))!;
    expect(stored).toMatchObject({ itemId, list: LIST, recipients: 2, completedAt: null });
    expect(stored.locales.map((l) => [l.locale, l.subject])).toEqual([
      ['nl', 'Het nieuws'],
      ['en', 'The news'],
    ]);
    // One mail for everyone: the recipient's own link is not in what is stored.
    expect(stored.locales[0]!.html).toContain(UNSUBSCRIBE_PLACEHOLDER);

    const event = uow.store.outbox.find((e) => e.type === EDITION_SENT)!;
    expect(event.id).toBe(out.editionId);
    expect(JSON.stringify(event.props)).not.toContain('@');
    expect(uow.store.jobs.filter((j) => j.type === 'mailing.edition.deliver')).toMatchObject([
      { key: `mailing.edition.deliver:${out.editionId}`, payload: { editionId: out.editionId } },
    ]);
    expect(mailer.sent).toEqual([]);
  });

  it('delivers to confirmed members only, each with their own unsubscribe link and headers', async () => {
    await signup('ada@example.org');
    await signup('bob@example.org', { locale: 'en' });
    await signup('pending@example.org', { confirmed: false });
    await signup('other@example.org', { list: 'events' });
    await signup('gone@example.org');
    await signup('gone@example.org', {}, 'newsletter.unsubscribed');
    const { editionId } = await send();

    expect(await deliver(editionId)).toEqual({});
    expect(to()).toEqual(['ada@example.org', 'bob@example.org']);
    expect((await edition(editionId))!.completedAt).toEqual(clock.now());

    const ada = mailer.sent.find((m) => m.to.email === 'ada@example.org')!;
    expect(ada).toMatchObject({
      stream: 'bulk',
      subject: 'Het nieuws',
      from: { email: 'noreply@example.org', name: 'Probe' },
      headers: { 'List-Unsubscribe-Post': ONE_CLICK_VALUE },
    });
    const oneClick = ada.headers!['List-Unsubscribe']!.slice(1, -1);
    expect(oneClick).toMatch(/^http:\/\/localhost:5173\/probe\/unsubscribe\/one-click\?token=/);
    const link = oneClick.replace('/one-click', '');
    expect(ada.text).toContain(link);
    expect(ada.html).not.toContain(UNSUBSCRIBE_PLACEHOLDER);
    expect(ada.text).not.toContain(UNSUBSCRIBE_PLACEHOLDER);
    // The link is this recipient's: it unsubscribes Ada and nobody else.
    const token = decodeURIComponent(new URL(link).searchParams.get('token')!);
    await invoker.run(useCases.confirmOptOut, admin, { token });
    expect(await uow.run(admin, (ctx) => ctx.supporters.countMembers(LIST))).toBe(1);

    // The locale of the signup when the edition has it.
    expect(mailer.sent.find((m) => m.to.email === 'bob@example.org')!.subject).toBe('The news');
    expect([...mailer.keys].sort()).toEqual(
      [await idOf('ada@example.org'), await idOf('bob@example.org')]
        .map((id) => recipientIntentKey(EDITION_SUBSCRIBER, id, editionId))
        .sort()
    );
  });

  it("falls back to the site's default locale for a signup in a locale the edition lacks", async () => {
    await signup('claire@example.org', { locale: 'fr' });
    await signup('dan@example.org', { locale: 'en' });
    const { editionId } = await send(['nl']);
    await deliver(editionId);
    expect(mailer.sent.map((m) => m.subject)).toEqual(['Het nieuws', 'Het nieuws']);
  });

  it('sends nothing to a supporter whose erasure is registered but not applied yet', async () => {
    await signup('ada@example.org');
    await signup('erased@example.org');
    const erased = await idOf('erased@example.org');
    const { editionId } = await send();
    await uow.run(admin, (ctx) => ctx.erasures.register(erased, 'erased@example.org'));
    await deliver(editionId);
    expect(to()).toEqual(['ada@example.org']);
  });

  it('does not send twice when the job runs again, from the start or in parallel', async () => {
    await signup('ada@example.org');
    await signup('bob@example.org');
    const { editionId } = await send();
    await Promise.all([deliver(editionId), deliver(editionId)]);
    expect(to()).toEqual(['ada@example.org', 'bob@example.org']);

    // A worker that died before it recorded its place starts over: the intents hold.
    const row = uow.store.for(TENANT).mailEditions.get(editionId)!;
    row.deliveredThrough = null;
    row.completedAt = null;
    await deliver(editionId);
    expect(mailer.sent).toHaveLength(2);
  });

  it('stops at the first refusal and goes on from that member later', async () => {
    for (const name of ['ada', 'bob', 'cas']) await signup(`${name}@example.org`);
    const { editionId } = await send();
    let taken = 0;
    const refusing: Mailer = {
      lookup: (message) => mailer.lookup(message),
      send: async (message, key) => {
        if (taken === 1) throw new MailRefusedError('quota');
        taken++;
        return mailer.send(message, key);
      },
    };
    const { next } = await deliverEdition({ ...deps, mailer: refusing }, TENANT, editionId);
    expect(next!.getTime() - clock.now().getTime()).toBe(15 * MINUTE);
    // One waits, not everyone after it.
    expect(uow.store.for(TENANT).mailSends.size).toBe(2);
    expect((await edition(editionId))!.completedAt).toBeNull();

    clock.advance(15 * MINUTE);
    expect(await deliver(editionId)).toEqual({});
    expect(to()).toEqual(['ada@example.org', 'bob@example.org', 'cas@example.org']);
  });

  it('keeps the edition as sent when the article is corrected afterwards', async () => {
    await signup('ada@example.org');
    const first = await send();
    const before = await edition(first.editionId);

    const item = (await uow.run(admin, (ctx) => ctx.content.get(itemId)))!;
    const { revision } = await invoker.run(useCases.updateItem, admin, {
      itemId,
      baseRevisionId: item.latestRevisionId,
      document: article({
        title: { nl: 'Nieuws van november (gecorrigeerd)', en: 'News of November (corrected)' },
        delivery: { email: { listId: LIST, subject: { nl: 'Correctie', en: 'Correction' } } },
      }),
    });
    await publish(itemId, revision.id);

    expect(await edition(first.editionId)).toEqual(before);
    await deliver(first.editionId);
    expect(mailer.sent.map((m) => m.subject)).toEqual(['Het nieuws']);

    // Sending again is a new edition, of what is published now.
    const second = await send();
    expect(second.editionId).not.toBe(first.editionId);
    expect((await edition(second.editionId))!.locales[0]!.subject).toBe('Correctie');
    await deliver(second.editionId);
    expect(mailer.sent.map((m) => m.subject)).toEqual(['Het nieuws', 'Correctie']);

    // The list names both, newest first; reading the first shows it as it went out.
    const { editions } = await invoker.run(useCases.listEditions, admin, { itemId });
    expect(editions.map((e) => e.id)).toEqual([second.editionId, first.editionId]);
    expect(editions[1]).toEqual({
      id: first.editionId,
      list: LIST,
      recipients: 1,
      skipped: 0,
      sentAt: first.sentAt,
      completedAt: expect.any(String),
      locales: [
        { locale: 'en', subject: 'The news' },
        { locale: 'nl', subject: 'Het nieuws' },
      ],
    });
    const sent = await invoker.run(useCases.getEdition, admin, {
      itemId,
      locale: 'nl',
      site: SITE,
      editionId: first.editionId,
    });
    expect(sent).toMatchObject({
      subject: 'Het nieuws',
      recipients: 1,
      revisionId: before!.locales.find((l) => l.locale === 'nl')!.revisionId,
    });
    expect(sent.html).toContain('Nieuws van november');
    expect(sent.html).not.toContain('gecorrigeerd');
    expect(sent.text).not.toContain(UNSUBSCRIBE_PLACEHOLDER);
    // Only an edition of this item, in a locale it went out in.
    for (const wrong of [
      { itemId, locale: 'de', editionId: first.editionId },
      { itemId: exampleId(0x9), locale: 'nl', editionId: first.editionId },
    ])
      await expectCode(
        invoker.run(useCases.getEdition, admin, { ...wrong, site: SITE }),
        'not_found'
      );
  });

  it('refuses a locale that is not published, restricted content and an article without a list', async () => {
    const make = async (slug: string, over: Record<string, unknown>, locales: string[]) => {
      const { item, revision } = await invoker.run(useCases.createItem, admin, {
        slug,
        document: article(over),
      });
      await publish(item.id, revision.id, locales);
      return item.id;
    };
    const issue = async (id: string, locales: string[]) => {
      const e = await expectCode(
        invoker.run(useCases.sendEdition, admin, { itemId: id, locales, site: SITE }),
        'conflict'
      );
      return e.issues[0]!.message;
    };
    expect(await issue(await make('half', {}, ['nl']), ['nl', 'en'])).toBe(
      'mailing.edition.not-published'
    );
    const restricted = await make(
      'leden',
      { access: { level: 'members', teaser: 'lead' }, lead: { nl: 'Alleen voor leden.' } },
      ['nl']
    );
    expect(await issue(restricted, ['nl'])).toBe('mailing.edition.restricted');
    expect(await issue(await make('web', { delivery: {} }, ['nl']), ['nl'])).toBe(
      'mailing.edition.no-delivery'
    );
    expect(uow.store.for(TENANT).mailEditions.size).toBe(0);
    // The same answer before anything is sent.
    await expectCode(
      invoker.run(useCases.getEdition, admin, { itemId: restricted, locale: 'nl', site: SITE }),
      'conflict'
    );
  });

  it('needs mailing:send: writing and publishing content sends nothing', async () => {
    const editor = principal({
      actor: { kind: 'operator', operatorId: '01900000-0000-7000-8000-00000000a001' },
      capabilities: ['content:read', 'content:write', 'content:publish'],
    });
    await expectCode(send(['nl'], editor), 'forbidden');
    await expectCode(
      invoker.run(useCases.testEdition, editor, { itemId, locale: 'nl', site: SITE }),
      'forbidden'
    );
    // Reading what would be sent is content:read.
    const preview = await invoker.run(useCases.getEdition, editor, {
      itemId,
      locale: 'nl',
      site: SITE,
    });
    expect(preview).toMatchObject({ subject: 'Het nieuws', list: LIST, recipients: 0 });
    expect(preview.text).toContain(`${SITE.url}/unsubscribe`);
    expect(uow.store.for(TENANT).mailEditions.size).toBe(0);
  });

  it('refuses a send that would pass the monthly mail limit', async () => {
    await signup('ada@example.org');
    await signup('bob@example.org');
    const tight = principal({ entitlements: { 'mail.monthly_max': 1 } });
    await expectCode(send(['nl'], tight), 'limit_exceeded');
    expect(uow.store.for(TENANT).mailEditions.size).toBe(0);
  });

  it('sends past a soft monthly mail limit, up to its ceiling', async () => {
    await signup('ada@example.org');
    await signup('bob@example.org');
    const soft = (ceiling: number) =>
      principal({
        entitlements: {
          'mail.monthly_max': 1,
          soft_limits: ['mail.monthly_max'],
          'mail.monthly_ceiling': ceiling,
        },
      });
    await expectCode(send(['nl'], soft(1)), 'limit_exceeded');
    expect(uow.store.for(TENANT).mailEditions.size).toBe(0);
    await send(['nl'], soft(2));
    expect(uow.store.for(TENANT).mailEditions.size).toBe(1);
  });

  it('starts at most the tenant throughput per minute, over all its editions', async () => {
    for (const name of ['a', 'b', 'c', 'd', 'e']) await signup(`${name}@example.org`);
    access = {
      ...DEFAULT_ACCESS,
      entitlements: { ...DEFAULT_ACCESS.entitlements, 'mail.bulk_per_minute': 2 },
    };
    const first = await send(['nl']);
    const second = await send(['nl']);

    const next = await deliver(first.editionId);
    expect(mailer.sent).toHaveLength(2);
    expect(next).toEqual({ next: new Date(clock.now().getTime() + MINUTE) });
    // The minute is used: another edition of the same tenant waits for it.
    expect(await deliver(second.editionId)).toEqual({
      next: new Date(clock.now().getTime() + MINUTE),
    });
    expect(mailer.sent).toHaveLength(2);

    clock.advance(MINUTE + 1);
    await deliver(first.editionId);
    expect(mailer.sent).toHaveLength(4);
    clock.advance(MINUTE + 1);
    expect(await deliver(first.editionId)).toEqual({});
    expect(mailer.sent).toHaveLength(5);
    expect(new Set(mailer.sent.map((m) => m.to.email)).size).toBe(5);
  });

  it('waits a day for a suspended tenant and for one without mailing', async () => {
    await signup('ada@example.org');
    const { editionId } = await send(['nl']);
    const day = { next: new Date(clock.now().getTime() + 24 * 60 * MINUTE) };
    access = { ...DEFAULT_ACCESS, status: 'suspended' };
    expect(await deliver(editionId)).toEqual(day);
    access = {
      ...DEFAULT_ACCESS,
      entitlements: { ...DEFAULT_ACCESS.entitlements, 'mailing.enabled': false },
    };
    expect(await deliver(editionId)).toEqual(day);
    expect(mailer.sent).toEqual([]);
  });

  it('rebuilds one recipient for a reconcile, and nothing once they unsubscribed', async () => {
    await signup('ada@example.org', { locale: 'en' });
    const ada = await idOf('ada@example.org');
    const { editionId } = await send();
    const event = uow.store.outbox.find((e) => e.id === editionId)!;
    const source = editionMailSource(deps);
    const key = recipientIntentKey(EDITION_SUBSCRIBER, ada, editionId);

    expect(await source(event, key)).toMatchObject({
      to: { email: 'ada@example.org' },
      subject: 'The news',
      stream: 'bulk',
    });
    expect(await source(event)).toBeNull();
    await signup('ada@example.org', {}, 'newsletter.unsubscribed');
    expect(await source(event, key)).toBeNull();
  });

  it('sends a test to the operator who asked, and to nobody on the list', async () => {
    await signup('ada@example.org');
    const member = await invoker.run(useCases.inviteMember, admin, {
      email: 'editor@example.org',
      capabilities: ['content:read', 'mailing:send'],
    });
    const editor = principal({
      actor: { kind: 'operator', operatorId: member.operatorId },
      capabilities: ['content:read', 'mailing:send'],
    });
    expect(
      await invoker.run(useCases.testEdition, editor, { itemId, locale: 'en', site: SITE })
    ).toEqual({ status: 'queued' });
    const event = uow.store.outbox.find((e) => e.type === EDITION_TEST_REQUESTED)!;
    expect(JSON.stringify(event.props)).not.toContain('@');

    await editionTestMailSubscriber(deps).handle(event);
    await editionTestMailSubscriber(deps).handle(event);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({
      to: { email: 'editor@example.org' },
      subject: '[Test] The news',
      stream: 'transactional',
    });
    expect(mailer.sent[0]!.headers).toBeUndefined();
    expect(uow.store.for(TENANT).mailEditions.size).toBe(0);

    // An API key has no address of its own.
    await expectCode(
      invoker.run(
        useCases.testEdition,
        principal({ actor: { kind: 'api-key', keyId: 'k' }, capabilities: ['mailing:send'] }),
        { itemId, locale: 'en', site: SITE }
      ),
      'forbidden'
    );
  });

  describe('with charts', () => {
    const example = (name: string) => chartExamples.find((e) => e.name === name)!.props;
    const charted = (title: string) =>
      article({
        title: { nl: title, en: `${title} (en)` },
        blocks: [
          { id: 'eerste', type: 'chart', version: 1, props: example('chart-line') },
          { id: 'tweede', type: 'chart', version: 1, props: example('chart-bars') },
        ],
      });
    /** The image addresses of a mail, which the memory renderer keeps as JSON. */
    const images = (html: string) =>
      (JSON.parse(html) as EmailDocument).blocks.flatMap((b) =>
        b.type === 'chart' ? [b.image?.src ?? null] : []
      );
    const idIn = (src: string | null) => /\/_mail\/([0-9a-f-]{36})\.png$/.exec(src ?? '')![1]!;
    const stored = () => uow.store.for(TENANT).mailImages;
    const save = async (title: string) => {
      const { item } = await invoker.run(useCases.getItem, admin, { itemId });
      const { revision } = await invoker.run(useCases.updateItem, admin, {
        itemId,
        baseRevisionId: item.latestRevisionId,
        document: charted(title),
      });
      await publish(itemId, revision.id);
    };
    const mailsOf = async (editionId: string) =>
      Object.fromEntries((await edition(editionId))!.locales.map((l) => [l.locale, l.html]));

    beforeEach(async () => {
      await signup('ada@example.org');
      await save('Cijfers');
    });

    it('gives each chart and locale an image on the site, the same in the test and the send', async () => {
      const member = await invoker.run(useCases.inviteMember, admin, {
        email: 'editor@example.org',
        capabilities: ['content:read', 'mailing:send'],
      });
      const editor = principal({
        actor: { kind: 'operator', operatorId: member.operatorId },
        capabilities: ['content:read', 'mailing:send'],
      });
      // Reading and asking for a test store nothing; the job that makes the test does.
      const preview = await invoker.run(useCases.getEdition, editor, {
        itemId,
        locale: 'nl',
        site: SITE,
      });
      expect(images(preview.html)).toEqual([null, null]);
      await invoker.run(useCases.testEdition, editor, { itemId, locale: 'nl', site: SITE });
      expect(stored().size).toBe(0);
      const event = uow.store.outbox.find((e) => e.type === EDITION_TEST_REQUESTED)!;
      await editionTestMailSubscriber(deps).handle(event);
      const tested = images(mailer.sent[0]!.html);
      expect(stored().size).toBe(2);

      const mails = await mailsOf((await send()).editionId);
      expect(images(mails['nl']!)).toEqual(tested);
      const all = [...tested, ...images(mails['en']!)];
      expect(new Set(all).size).toBe(4);
      expect(stored().size).toBe(4);
      for (const src of all) {
        expect(src).toBe(`${SITE.url}/_mail/${idIn(src)}.png`);
        expect(await uow.blobs.get(mailImageKey(TENANT, idIn(src)))).not.toBeNull();
      }
    });

    it('keeps the images of a sent edition when the article or the theme changes', async () => {
      const first = await mailsOf((await send(['nl'])).editionId);
      const before = images(first['nl']!);
      const bytes = await uow.blobs.get(mailImageKey(TENANT, idIn(before[0]!)));

      await save('Gecorrigeerd');
      const second = images((await mailsOf((await send(['nl'])).editionId))['nl']!);
      expect(second.filter((src) => before.includes(src))).toEqual([]);

      // Same revision, other colours: a new drawing beside the old one.
      const { version } = await invoker.run(useCases.getSiteTheme, admin, {});
      await invoker.run(useCases.updateSiteTheme, admin, {
        baseVersion: version,
        theme: { ...DEFAULT_THEME, bodyFont: 'mycel-serif' },
      });
      const third = images((await mailsOf((await send(['nl'])).editionId))['nl']!);
      expect(third.filter((src) => [...before, ...second].includes(src))).toEqual([]);
      expect(await uow.blobs.get(mailImageKey(TENANT, idIn(before[0]!)))).toEqual(bytes);
    });
  });
});

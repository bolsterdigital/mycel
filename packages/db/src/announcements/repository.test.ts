// The announcement bar over both adapters (0113, ADR 045). One scenario, so the memory adapter
// core's own tests run on answers as Postgres does: what is stored and read back, where each bar
// stands per locale while time passes, and that another site sees none of it. Then what only the
// database can show: the rows it refuses whatever wrote them, and that switching a bar on and
// deleting its target cannot pass each other (rule 9).
//
// The Postgres half skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  anonymousPrincipal,
  buildRegistry,
  Invoker,
  useCases,
  type Announcement,
  type TransactionContext,
  type UnitOfWork,
} from '@mycel/core';
import {
  adminOf,
  expectCode,
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  MemoryUnitOfWork,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from '../index.js';
import { uuidv7 } from '../infra/ids.js';
import { enterTenant } from '../infra/roles.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from '../testing.js';

const START = '2027-01-01T12:00:00.000Z';

interface Setup {
  uow: UnitOfWork;
  clock: FakeClock;
  tenants: readonly [string, string];
}

/** What each locale's visitors see and where every bar stands, at three moments. */
async function scenario({ uow, clock, tenants: [tenant, elsewhere] }: Setup) {
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = adminOf(tenant);
  const publish = async (itemId: string, locales: string[]) => {
    const { item } = await invoker.run(useCases.getItem, admin, { itemId });
    const revisionId = item.latestRevisionId;
    for (const locale of locales)
      await invoker.run(useCases.publishItem, admin, { itemId, revisionId, locale });
  };
  const item = async (slug: string, document: object, live = ['nl', 'en']) => {
    const base = { type: 'page', defaultLocale: 'nl', locales: ['nl', 'en'], blocks: [] };
    const made = await invoker.run(useCases.createItem, admin, {
      slug,
      document: { ...base, title: { nl: `${slug} nl`, en: `${slug} en` }, ...document } as never,
    });
    await publish(made.item.id, live);
    return { kind: 'content' as const, itemId: made.item.id };
  };
  const bar = async (input: Parameters<typeof useCases.createAnnouncement.input.parse>[0]) => {
    clock.advance(1000);
    const made = await invoker.run(useCases.createAnnouncement, admin, input as never);
    return invoker.run(useCases.publishAnnouncement, admin, named(made));
  };

  const petition = await invoker.run(useCases.composeCampaign, admin, {
    kind: 'petition',
    title: { nl: 'Red het park', en: 'Save the park' },
    ...{ defaultLocale: 'nl', locales: ['nl', 'en'], slug: 'teken' },
  });
  await publish(petition.landingItemId, ['nl', 'en']);
  await invoker.run(useCases.openCampaign, admin, {
    campaignId: petition.id,
    baseUpdatedAt: petition.updatedAt,
  });
  const landing = { kind: 'content' as const, itemId: petition.landingItemId };
  const debate = await item('debat', { profile: 'event', event: { startsAt: '2027-01-14T20:00' } });
  const read = await item('verhaal', { featured: { title: { nl: 'Kort verhaal' } } }, ['nl']);

  const whole = await bar({
    target: { kind: 'url', href: '/steun-ons' },
    label: { nl: 'Actie' },
    text: { nl: 'Steun ons', en: 'Support us' },
    action: { en: 'Give' },
    startsAt: '2026-12-01T00:00:00+01:00',
    end: { kind: 'at', at: '2027-01-20T00:00:00+01:00' },
  });
  await bar({ target: landing });
  await bar({ target: read });
  await bar({ target: debate, startsAt: '2027-01-10T08:00:00Z' });
  clock.advance(1000);
  await invoker.run(useCases.createAnnouncement, admin, { target: read, text: { nl: 'Later' } });

  const seen = async (locale: string) => {
    const visitor = anonymousPrincipal(tenant, ['content:read']);
    const { announcement } = await invoker.run(useCases.resolveAnnouncement, visitor, { locale });
    const { announcements } = await invoker.run(useCases.listAnnouncements, admin, { locale });
    return [
      announcement && `${announcement.kind}: ${announcement.text}`,
      ...announcements.map(({ standing: s }) => `${s.state} ${s.text}, until ${s.endsAt}`),
    ];
  };
  const moments: Record<string, unknown> = {};
  for (const moment of ['2027-01-02T00:00Z', '2027-01-10T08:00Z', '2027-01-15T12:00:03Z']) {
    clock.current = new Date(moment);
    moments[moment] = { nl: await seen('nl'), en: await seen('en') };
  }

  // Another site: no bar, no list, and this site's page and bar do not exist there.
  const other = adminOf(elsewhere);
  await expectCode(
    invoker.run(useCases.createAnnouncement, other, { target: landing }),
    'invalid_input',
    'site.announcement.target.unknown'
  );
  await expectCode(invoker.run(useCases.publishAnnouncement, other, named(whole)), 'not_found');
  const get = { announcementId: whole.id, locale: 'nl' };
  const { standing: _, ...stored } = await invoker.run(useCases.getAnnouncement, admin, get);
  await invoker.run(useCases.deleteAnnouncement, admin, named(stored));
  await expectCode(invoker.run(useCases.getAnnouncement, admin, get), 'not_found');
  return {
    stored: { ...stored, id: stored.id === whole.id },
    moments,
    elsewhere: await invoker.run(useCases.listAnnouncements, other, { locale: 'nl' }),
  };
}

const named = ({ id, version }: Announcement) => ({ announcementId: id, baseVersion: version });

const petitionNl = 'Red het park, until null';
const petitionEn = 'Save the park, until null';
const event = 'until 2027-01-14T19:00:00.000Z';
const support = 'until 2027-01-19T23:00:00.000Z';
const story = 'until 2027-01-15T12:00:03.000Z';
const draft = 'until 2027-01-15T12:00:05.000Z';
const expected = {
  stored: {
    id: true,
    target: { kind: 'url', href: '/steun-ons' },
    label: { nl: 'Actie' },
    text: { nl: 'Steun ons', en: 'Support us' },
    action: { en: 'Give' },
    startsAt: '2026-11-30T23:00:00.000Z',
    end: { kind: 'at', at: '2027-01-19T23:00:00.000Z' },
    publishedAt: '2027-01-01T12:00:01.000Z',
    version: 2,
    createdAt: '2027-01-01T12:00:01.000Z',
    updatedAt: '2027-01-01T12:00:01.000Z',
  },
  moments: {
    // The page began last, but only in Dutch; in English the petition is next.
    '2027-01-02T00:00Z': {
      nl: [
        'page: Kort verhaal',
        `draft Later, ${draft}`,
        `planned debat nl, ${event}`,
        `showing Kort verhaal, ${story}`,
        `waiting ${petitionNl}`,
        `waiting Steun ons, ${support}`,
      ],
      en: [
        'petition: Save the park',
        `draft null, ${draft}`,
        `planned debat en, ${event}`,
        `hidden null, ${story}`,
        `showing ${petitionEn}`,
        `waiting Support us, ${support}`,
      ],
    },
    '2027-01-10T08:00Z': {
      nl: [
        'event: debat nl',
        `draft Later, ${draft}`,
        `showing debat nl, ${event}`,
        `waiting Kort verhaal, ${story}`,
        `waiting ${petitionNl}`,
        `waiting Steun ons, ${support}`,
      ],
      en: [
        'event: debat en',
        `draft null, ${draft}`,
        `showing debat en, ${event}`,
        `hidden null, ${story}`,
        `waiting ${petitionEn}`,
        `waiting Support us, ${support}`,
      ],
    },
    // The event has started and the page's fortnight ends on this very second.
    '2027-01-15T12:00:03Z': {
      nl: [
        'petition: Red het park',
        `draft Later, ${draft}`,
        `over debat nl, ${event}`,
        `over Kort verhaal, ${story}`,
        `showing ${petitionNl}`,
        `waiting Steun ons, ${support}`,
      ],
      en: [
        'petition: Save the park',
        `draft null, ${draft}`,
        `over debat en, ${event}`,
        `over null, ${story}`,
        `showing ${petitionEn}`,
        `waiting Support us, ${support}`,
      ],
    },
  },
  elsewhere: { announcements: [], nextOffset: null },
};

describe('announcement bars, memory', () => {
  it('stores and places them', async () => {
    const clock = new FakeClock(new Date(START));
    const uow = new MemoryUnitOfWork({ clock });
    expect(await scenario({ uow, clock, tenants: [uuidv7(), uuidv7()] })).toEqual(expected);
  });
});

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('announcement bars, postgres', () => {
  const owner = createDb(operatorUrl);
  const app = createDb(appUrl);
  const clock = new FakeClock(new Date(START));
  const uow = createUnitOfWork(app, {
    clock,
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const run = runSuffix();
  const tenants: string[] = [];
  const tenant = async () => {
    const slug = `bars-${run}-${tenants.length}`;
    const { id } = await testTenant(owner, slug, { locales: ['nl', 'en'] });
    tenants.push(id);
    return id;
  };

  beforeAll(() => migrateSchema(operatorUrl));
  afterAll(async () => {
    await closeTenantWork(owner, tenants);
    await app.destroy();
    await owner.destroy();
  });

  it('stores and places them as memory does', async () => {
    const result = await scenario({ uow, clock, tenants: [await tenant(), await tenant()] });
    expect(result).toEqual(expected);
  });

  it('refuses a row no use case would write', async () => {
    const tenantId = await tenant();
    const insert = (row: {
      item?: string;
      href?: string;
      starts?: string;
      ends?: string;
      on?: string;
    }) =>
      app.transaction().execute(async (trx) => {
        await enterTenant(trx, tenantId);
        await sql`insert into site_announcements
          (tenant_id, id, target_item_id, target_href, texts, starts_at, ends_at, published_at,
           version, created_at, updated_at)
          values (${tenantId}, ${uuidv7()}, ${row.item ?? null}, ${row.href ?? null}, '{}',
                  ${row.starts ?? null}, ${row.ends ?? null}, ${row.on ?? null}, 1, now(), now())`.execute(
          trx
        );
      });
    const href = '/steun-ons';
    const [early, late] = ['2027-01-01T00:00:00Z', '2027-01-15T00:00:00Z'];
    const one = 'site_announcements_one_target';
    await expect(insert({ ends: late })).rejects.toThrow(one);
    await expect(insert({ item: uuidv7(), href, ends: late })).rejects.toThrow(one);
    await expect(insert({ href })).rejects.toThrow('site_announcements_address_ends');
    const order = 'site_announcements_end_after_begin';
    await expect(insert({ href, starts: late, ends: early })).rejects.toThrow(order);
    await expect(insert({ href, on: late, ends: late })).rejects.toThrow(order);
    await expect(insert({ item: uuidv7() })).rejects.toThrow('foreign key');
    await insert({ href, starts: early, ends: late });
  });

  /** Runs `first`, and `second` while `first` still holds what it locked; both outcomes. */
  async function race(
    tenantId: string,
    first: (ctx: TransactionContext) => Promise<unknown>,
    second: () => Promise<unknown>
  ) {
    let commit!: () => void;
    let ran!: () => void;
    const held = new Promise<void>((resolve) => (commit = resolve));
    const hasRun = new Promise<void>((resolve) => (ran = resolve));
    const one = uow.run(adminOf(tenantId), async (ctx) => {
      await first(ctx);
      ran();
      await held;
    });
    await hasRun;
    const two = second().then(
      () => null,
      (e: { issues: { message: string }[] }) => e.issues[0]!.message
    );
    await expect
      .poll(async () => {
        const waiting = await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity
          where wait_event_type = 'Lock' and query like '%"content_items"%for update%'`.execute(
          owner
        );
        return waiting.rows[0]!.n;
      })
      .toBeGreaterThan(0);
    commit();
    await one;
    return two;
  }

  it('lets a deletion and a bar that goes on wait for each other, whoever is first', async () => {
    const tenantId = await tenant();
    const admin = adminOf(tenantId);
    const target = async (slug: string) => {
      const { item } = await invoker.run(useCases.createItem, admin, {
        slug,
        document: {
          ...{ type: 'page', defaultLocale: 'nl', locales: ['nl'], blocks: [] },
          title: { nl: slug },
        } as never,
      });
      const bar = await invoker.run(useCases.createAnnouncement, admin, {
        target: { kind: 'content', itemId: item.id },
      });
      return { trash: { itemId: item.id }, on: named(bar) };
    };
    const a = await target('eerst-aan');
    expect(
      await race(
        tenantId,
        (ctx) => useCases.publishAnnouncement.handler(ctx, a.on),
        () => invoker.run(useCases.deleteItem, admin, a.trash)
      )
    ).toBe('content.delete.announcement');

    const b = await target('eerst-weg');
    expect(
      await race(
        tenantId,
        (ctx) => useCases.deleteItem.handler(ctx, b.trash),
        () => invoker.run(useCases.publishAnnouncement, admin, b.on)
      )
    ).toBe('site.announcement.target.unknown');
  });
});

// Asking for the examples and placing them: only an empty site takes them, asking twice changes
// nothing, and a run that broke off at any point is finished by the next one, without a second copy
// of anything and without touching what a person made meanwhile. Storage under row-level security is
// packages/db/src/starter/starter.test.ts.

import { describe, expect, it } from 'vitest';
import { effectiveEntitlements } from '../entitlements/model.js';
import { Invoker } from '../invoke.js';
import { parseJobPayload } from '../jobs/types.js';
import { systemPrincipal } from '../principal.js';
import {
  FakeClock,
  MemoryErrorReporter,
  MemoryUnitOfWork,
  TENANT,
  adminOf,
  expectCode,
} from '../testing/index.js';
import type { UseCase } from '../registry.js';
import { buildRegistry, useCases } from '../use-cases.js';
import type { StarterInput } from './model.js';
import { STARTER_ATTEMPTS, STARTER_SENDER, requestStarter, runStarter } from './service.js';

const NOW = new Date('2027-01-05T10:00:00.000Z');
/** An AVIF's first bytes: all the memory image processor reads of one. */
const PHOTO = new TextEncoder().encode('\0\0\0\x1cftypavif');
const SITE = { name: 'Wilgenpark', defaultLocale: 'nl', locales: ['nl', 'en'] };
const BY = { actorId: '0a1b2c3d', requestId: 'req-1' };
const INPUT = { name: 'Vrienden van het Wilgenpark', locale: 'nl', topic: 'nature_climate' };

/** An invoker that stops the run at the command `breaks` names, as a worker that is killed there. */
class BreakingInvoker extends Invoker {
  commands = 0;
  breaks: (name: string, nth: number) => boolean = () => false;
  override run: Invoker['run'] = async (useCase, principal, input) => {
    const { kind, name } = useCase as unknown as UseCase;
    if (kind === 'command' && this.breaks(name, ++this.commands))
      throw new Error(`broke off at ${name}`);
    return super.run(useCase, principal, input);
  };
}

function fresh(plan: Record<string, boolean | number> = {}) {
  const clock = new FakeClock(NOW);
  const uow = new MemoryUnitOfWork({ clock });
  const invoker = new BreakingInvoker(buildRegistry(), uow);
  const errors = new MemoryErrorReporter();
  const admin = adminOf();
  const sender = systemPrincipal(TENANT, STARTER_SENDER, {
    entitlements: effectiveEntitlements(plan),
    status: 'active',
  });
  const ask = (input: unknown = INPUT, site = SITE) =>
    uow.run(admin, (ctx) => requestStarter(ctx, site, input, BY));
  const jobs = () => uow.store.jobs.filter((j) => j.type === 'starter.place');
  /** What the worker does with the open job, and what the queue keeps of it. */
  const work = async (attempt = 1) => {
    const job = jobs().find((j) => !j.doneAt)!;
    const input = parseJobPayload('starter.place', job.payload) as StarterInput;
    await runStarter({ uow, invoker, load: async () => PHOTO, errors }, sender, input, attempt);
    job.doneAt = clock.now();
  };
  const row = () => uow.run(admin, (ctx) => ctx.starter.get());
  const items = async () => (await invoker.run(useCases.listItems, admin, { limit: 100 })).items;
  return { clock, uow, invoker, errors, admin, ask, jobs, work, row, items };
}

/** What a finished site has, without the ids and times that differ per run. */
async function shapeOf({ invoker, admin, items }: ReturnType<typeof fresh>) {
  const { forms } = await invoker.run(useCases.listForms, admin, {});
  const { campaigns } = await invoker.run(useCases.listCampaigns, admin, {});
  const media = await invoker.run(useCases.listMedia, admin, { kind: 'image' });
  const { publication, document } = await invoker.run(useCases.getNavigation, admin, {});
  return {
    items: (await items()).map((i) => [i.slug, i.title, i.publication[0]!.status]).sort(),
    forms: forms.map((f) => [f.kind, f.name]).sort(),
    campaigns: campaigns.map((c) => c.participation.state),
    media: media.items.map((m) => m.filename).sort(),
    menus: document.menus.map((m) => [m.id, m.nodes.length]),
    navigation: publication.length,
  };
}

async function finished() {
  const site = fresh();
  await site.ask();
  await site.work();
  return site;
}

describe('asking for the examples', () => {
  it('puts the site in the queue with one job, and says nothing of who asked', async () => {
    const { ask, jobs, row } = fresh();
    const queued = {
      pack: 'campaign',
      locale: 'nl',
      topic: 'nature_climate',
      state: 'queued',
      requestedAt: NOW,
      settledAt: null,
      steps: {},
    };
    expect(await ask()).toEqual(queued);
    expect(await ask()).toEqual(queued);
    expect(jobs().map((j) => [j.tenantId, j.key])).toEqual([[TENANT, `starter.place:${TENANT}`]]);
    expect(await row()).toEqual(queued);
  });

  it('leaves one audit row per time the site enters the queue, and none for a refusal', async () => {
    const { ask, uow, admin } = fresh();
    const rows = () => uow.store.for(TENANT).audit.filter((r) => r.actorKind === 'platform');
    await expectCode(ask({ ...INPUT, topic: 'cats' }), 'invalid_input');
    expect(rows()).toEqual([]);
    await ask();
    await ask();
    expect(rows()).toEqual([
      expect.objectContaining({
        tenantId: TENANT,
        actorId: BY.actorId,
        operation: 'platform.starter.request',
        effect: null,
        result: 'ok',
        requestId: BY.requestId,
        subjectId: TENANT,
      }),
    ]);
    // The answers are in no row: only their keyed hash is.
    expect(JSON.stringify(rows())).not.toContain('Wilgenpark');
    await uow.run(admin, (ctx) => ctx.starter.settle('failed', NOW));
    await ask();
    expect(rows()).toHaveLength(2);
  });

  it("takes the site's own name and first language for what is left out, and only from an object", async () => {
    const { ask, jobs } = fresh();
    await ask({ topic: 'other' });
    expect(jobs()[0]!.payload).toMatchObject({ name: SITE.name, locale: 'nl' });
    for (const none of [null, 5, 'nl', []]) await expectCode(fresh().ask(none), 'invalid_input');
  });

  it('puts the job back when the queue lost it', async () => {
    const { ask, jobs, uow } = fresh();
    await ask();
    uow.store.jobs.length = 0;
    await ask();
    expect(jobs()).toHaveLength(1);
  });

  it('refuses a site with content of its own, a draft or a form too', async () => {
    const page = fresh();
    await page.invoker.run(useCases.createItem, page.admin, {
      slug: 'eigen',
      document: {
        type: 'page',
        title: { nl: 'Eigen' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [],
      },
    });
    await expectCode(page.ask(), 'conflict');
    const form = fresh();
    await form.invoker.run(useCases.createForm, form.admin, { kind: 'signup' });
    await expectCode(form.ask(), 'conflict');
    for (const site of [page, form]) {
      expect(site.jobs()).toEqual([]);
      expect(await site.row()).toBeNull();
    }
  });

  it('refuses what it has no examples for, a language the site lacks and a suspended site', async () => {
    const { ask, row, uow, admin } = fresh();
    await expectCode(ask({ ...INPUT, locale: 'en' }), 'invalid_input', 'there are no examples');
    await expectCode(ask({ ...INPUT, topic: 'cats' }), 'invalid_input');
    await expectCode(ask({ ...INPUT, nmae: 'typo' }), 'invalid_input');
    const english = { ...SITE, locales: ['en'] };
    await expectCode(ask(INPUT, english), 'invalid_input', 'the site is not in "nl"');
    await expectCode(
      uow.run({ ...admin, tenantStatus: 'suspended' }, (ctx) =>
        requestStarter(ctx, SITE, INPUT, BY)
      ),
      'suspended'
    );
    expect(await row()).toBeNull();
  });
});

describe('placing the examples', () => {
  it('fills the site, sent by the starter itself, and a second request changes nothing', async () => {
    const site = await finished();
    expect(await site.row()).toMatchObject({ state: 'placed', settledAt: NOW });
    const before = await shapeOf(site);
    expect(before).toMatchObject({ campaigns: ['open'], navigation: 1 });
    // Seven pages and articles, and what any site gets with its first signup form: a draft for the
    // archive of the newsletter.
    expect(before.items.filter(([, , status]) => status === 'published')).toHaveLength(7);
    expect(before.items.filter(([, , status]) => status !== 'published')).toEqual([
      ['nieuwsbrief', expect.anything(), 'draft'],
    ]);
    for (const { id } of await site.items()) {
      const { revisions } = await site.invoker.run(useCases.listRevisions, site.admin, {
        itemId: id,
      });
      expect(revisions.map((r) => r.actor)).toEqual(
        revisions.map(() => ({ kind: 'system', job: 'starter' }))
      );
    }

    const commands = site.invoker.commands;
    expect(await site.ask({ ...INPUT, goals: ['news'] })).toMatchObject({ state: 'placed' });
    expect(site.jobs().filter((j) => !j.doneAt)).toEqual([]);
    expect(site.invoker.commands).toBe(commands);
    expect(await shapeOf(site)).toEqual(before);
  });

  it('gives a site that says nothing about itself the neutral examples, whole', async () => {
    const site = fresh();
    const { name, locale } = INPUT;
    expect(await site.ask({ name, locale })).toMatchObject({ topic: 'other', state: 'queued' });
    await site.work();
    expect(await site.row()).toMatchObject({ topic: 'other', state: 'placed' });
    // The same pages, menus and forms as any topic gives; only the words and the photos differ.
    const { items, media, ...rest } = await shapeOf(site);
    const topical = await shapeOf(await finished());
    expect(rest).toMatchObject({ campaigns: ['open'], menus: topical.menus });
    expect(items.map(([slug, , status]) => [slug, status])).toEqual(
      topical.items.map(([slug, , status]) => [slug, status])
    );
    expect(media).toHaveLength(4);
    expect(media.filter((file) => topical.media.includes(file))).toEqual([]);
  });

  it('fits the smallest plan a hoster sells, with nothing extra switched on', async () => {
    const extras = ['donations.enabled', 'custom_domain', 'public_site', 'api_keys', 'ai.assist'];
    const site = fresh({
      ...Object.fromEntries(extras.map((name) => [name, false])),
      'supporters.max': 0,
      'operators.max': 0,
    });
    await site.ask();
    await site.work();
    expect(await shapeOf(site)).toEqual(await shapeOf(await finished()));
  });

  it('is finished by the next run, wherever the first one broke off', async () => {
    const whole = await finished();
    const expected = await shapeOf(whole);
    const commands = whole.invoker.commands;
    expect(commands).toBeGreaterThan(30);
    for (let at = 1; at <= commands; at++) {
      const site = fresh();
      await site.ask();
      site.invoker.breaks = (_, nth) => nth === at;
      await expect(site.work()).rejects.toThrow('broke off at');
      expect(await site.row()).toMatchObject({ state: 'queued' });
      await site.work(2);
      expect(await site.row(), `after breaking off at command ${at}`).toMatchObject({
        state: 'placed',
      });
      expect(await shapeOf(site), `after breaking off at command ${at}`).toEqual(expected);
    }
  });

  it('leaves alone what a person did between two runs', async () => {
    const site = fresh();
    const { invoker, admin } = site;
    await site.ask();
    // Every item is there as an empty draft, and none is filled.
    invoker.breaks = (name) => name === useCases.updateItem.name;
    await expect(site.work()).rejects.toThrow('broke off at');
    invoker.breaks = () => false;
    const about = (await site.items()).find((i) => i.slug === 'over-ons')!;
    const { revision } = await invoker.run(useCases.getItem, admin, { itemId: about.id });
    await invoker.run(useCases.updateItem, admin, {
      itemId: about.id,
      baseRevisionId: revision.id,
      document: { ...revision.document, title: { nl: 'Wie wij zijn' } },
    });
    await site.work(2);
    const after = (await site.items()).find((i) => i.id === about.id)!;
    expect(after.title).toEqual({ nl: 'Wie wij zijn' });
    expect(after.publication[0]!.status).toBe('draft');
    expect(await site.row()).toMatchObject({ state: 'placed' });
  });

  it('says it failed after the last attempt, and a new request finishes the site', async () => {
    const site = fresh();
    await site.ask();
    site.invoker.breaks = (name) => name === useCases.createCampaign.name;
    for (let attempt = 1; attempt < STARTER_ATTEMPTS; attempt++)
      await expect(site.work(attempt)).rejects.toThrow('broke off at');
    expect(site.errors.captured).toEqual([]);
    await site.work(STARTER_ATTEMPTS);
    expect(await site.row()).toMatchObject({ state: 'failed', settledAt: NOW });
    expect(site.errors.captured).toHaveLength(1);

    site.invoker.breaks = () => false;
    expect(await site.ask()).toMatchObject({ state: 'queued', settledAt: null });
    await site.work();
    expect(await shapeOf(site)).toEqual(await shapeOf(await finished()));
  });

  it('gives up on a job whose runs never came back', async () => {
    const site = fresh();
    await site.ask();
    await site.work(STARTER_ATTEMPTS + 1);
    expect(await site.row()).toMatchObject({ state: 'failed' });
    expect(await site.items()).toEqual([]);
  });
});

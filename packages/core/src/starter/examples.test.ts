// What is still an example, and putting the examples away: which ones go, what the site keeps of
// its own whatever it leads to, and that menu and home page lead nowhere afterwards. On the whole
// pack, for every choice of parts, because the pack decides what leads to what. The read over
// Postgres is packages/db/src/starter/examples.test.ts.

import { describe, expect, it } from 'vitest';
import { effectiveEntitlements } from '../entitlements/model.js';
import { Invoker } from '../invoke.js';
import { systemPrincipal, type Principal } from '../principal.js';
import {
  FakeClock,
  MemoryErrorReporter,
  MemoryUnitOfWork,
  TENANT,
  adminOf,
  expectCode,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import type { ContentDocument } from '../content/model.js';
import { STARTER_SENDER, StarterInput, type StarterGoal } from './model.js';
import { runStarter } from './service.js';

const HOUR = 60 * 60 * 1000;
const PHOTO = new TextEncoder().encode('\0\0\0\x1cftypavif');
const PETITION = 'petitie';
const HOW_TO = 'zo-maak-je-deze-site-van-jullie';
const ARTICLES = [HOW_TO, 'nieuwsbericht-1', 'nieuwsbericht-2'];
/** Every example but the home page. */
const ALL = [PETITION, 'nieuws', 'over-ons', ...ARTICLES].sort();

/** A site an hour after it got its examples. */
async function placed(goals: StarterGoal[] = []) {
  const clock = new FakeClock(new Date('2027-01-05T10:00:00.000Z'));
  const uow = new MemoryUnitOfWork({ clock });
  // Placing takes time, as it does in a worker: what the starter changed is from before it settled.
  const invoker = new (class extends Invoker {
    override run: Invoker['run'] = (...call) => (clock.advance(1000), super.run(...call));
  })(buildRegistry(), uow);
  const admin = adminOf();
  const input = StarterInput.parse({ name: 'Wilgenpark', locale: 'nl', goals });
  await uow.run(admin, (ctx) => ctx.starter.request(input, clock.now()));
  const sender = systemPrincipal(TENANT, STARTER_SENDER, {
    entitlements: effectiveEntitlements({}),
    status: 'active',
  });
  const errors = new MemoryErrorReporter();
  await runStarter({ uow, invoker, load: async () => PHOTO, errors }, sender, input, 1);
  clock.advance(HOUR);

  const { run } = invoker;
  const items = async () => (await run(useCases.listItems, admin, { limit: 100 })).items;
  const bySlug = async (slug: string) => (await items()).find((item) => item.slug === slug)!;
  const documentOf = async (slug: string) =>
    (await run(useCases.getItem, admin, { itemId: (await bySlug(slug)).id })).revision.document;
  /** What a person does: save the page with something of their own in it. */
  const edit = async (slug: string, change: Partial<ContentDocument> = {}, by = admin) => {
    const { id, latestRevisionId } = await bySlug(slug);
    const document = { ...(await documentOf(slug)), lead: { nl: 'Van onszelf' }, ...change };
    return run(useCases.updateItem, by, {
      itemId: id,
      baseRevisionId: latestRevisionId,
      document: document as never,
    });
  };
  const list = () => run(useCases.listExamples, admin, {});
  const stays = async () =>
    Object.fromEntries(
      (await list()).examples
        .filter((example) => example.stays)
        .map(({ slug, stays: why }) => [slug, [why!.reason, ...why!.by.map((item) => item.slug)]])
    );
  const goes = async () => (await list()).examples.filter((e) => !e.stays);
  const clear = async (by: Principal = admin) =>
    run(useCases.deleteExamples, by, { itemIds: (await goes()).map((e) => e.id) });
  return { clock, uow, run, admin, items, bySlug, documentOf, edit, list, stays, goes, clear };
}
type Placed = Awaited<ReturnType<typeof placed>>;

const slugs = (items: readonly { slug: string }[]) => items.map((item) => item.slug).sort();
const labelled = async ({ list }: Placed) => slugs((await list()).examples);
/** The menu a visitor gets, as the slugs its lines lead to. */
async function menuOf({ run, admin }: Placed) {
  const { main, actions, footer } = await run(useCases.resolveNavigation, admin, { locale: 'nl' });
  const lead = (nodes: readonly object[] = []) =>
    nodes.map((node) => (node as { target: { slug: string } }).target.slug);
  return { main: lead(main?.nodes), actions: lead(actions), columns: footer.length };
}

describe('what is still an example', () => {
  it('is what the starter sent and nobody saved since, home page included', async () => {
    const site = await placed();
    // The archive of the newsletter came with the signup form and is not one.
    expect(slugs(await site.items())).toEqual([...ALL, 'index', 'nieuwsbrief'].sort());
    expect(await labelled(site)).toEqual([...ALL, 'index'].sort());
    // The launch checklist warns with how many there are, and the home page counts.
    const { phases } = await site.run(useCases.getLaunchChecklist, site.admin, {});
    expect(phases.flatMap((p) => p.steps).find((s) => s.id === 'examples')).toMatchObject({
      status: 'warn',
      detail: { code: 'examples.left', params: { count: String(ALL.length + 1) } },
    });

    await site.edit('over-ons');
    await site.edit('index', {}, systemPrincipal(TENANT, 'import'));
    expect(await labelled(site)).toEqual(ALL.filter((slug) => slug !== 'over-ons'));
  });

  it('is nothing on a site that never asked, or that is still waiting for them', async () => {
    const site = await placed();
    const starter = site.uow.store.for(TENANT);
    starter.starter = { ...starter.starter!, state: 'queued', settledAt: null };
    expect(await labelled(site)).toEqual([]);
    starter.starter = null;
    expect(await labelled(site)).toEqual([]);
  });
});

describe('putting the examples away', () => {
  it('takes them all out in one go, and leaves a home page and a menu that lead nowhere wrong', async () => {
    const site = await placed();
    const { stays, clear, run, admin, bySlug, documentOf } = site;
    expect(slugs(await site.goes())).toEqual(ALL);
    expect(await stays()).toEqual({ index: ['home'] });
    // The petition says that it closes, and which form stays behind.
    const { forms } = await run(useCases.listForms, admin, {});
    const form = forms.find((f) => f.kind === 'petition')!;
    expect((await site.goes()).flatMap((e) => (e.petition ? [[e.slug, e.petition]] : []))).toEqual([
      [PETITION, { formId: form.id, formName: form.name }],
    ]);
    expect(await menuOf(site)).toEqual({
      main: ['nieuws', 'over-ons'],
      actions: [PETITION],
      columns: 1,
    });

    await clear();
    expect(slugs(await site.items())).toEqual(['index', 'nieuwsbrief']);
    expect(slugs((await run(useCases.listContentTrash, admin, {})).items)).toEqual(ALL);
    expect(await menuOf(site)).toEqual({ main: [], actions: [], columns: 0 });

    // The home page keeps its words and its signup, live too, and is still an example.
    const home = await bySlug('index');
    expect(home.publication).toMatchObject([
      { status: 'published', publishedRevisionId: home.latestRevisionId },
    ]);
    const document = await documentOf('index');
    expect(document.blocks.map((block) => block.type)).toEqual([
      'heading',
      'rich-text',
      'signup-form',
    ]);
    expect(document).toMatchObject({ presentation: { header: 'split', layout: 'frame' } });
    expect(JSON.stringify(document)).not.toContain('"action"');
    expect(await labelled(site)).toEqual(['index']);

    // The petition takes no more signatures; its form is still there.
    const { campaigns } = await run(useCases.listCampaigns, admin, { archived: true });
    expect(campaigns).toMatchObject([
      { participation: { state: 'closed' }, archivedAt: expect.any(String) },
    ]);
    expect((await run(useCases.listForms, admin, {})).forms).toHaveLength(2);

    // Nothing is left to do, and a second click on the same button does nothing.
    expect(await site.goes()).toEqual([]);
    await expectCode(run(useCases.deleteExamples, admin, { itemIds: [home.id] }), 'conflict');
  });

  it.each<StarterGoal[][]>([
    [['petition']],
    [['news']],
    [['newsletter']],
    [['petition', 'news']],
    [['petition', 'newsletter']],
    [['news', 'newsletter']],
  ])('does the same on a site with only %s', async (goals) => {
    const site = await placed(goals);
    await site.clear();
    expect(slugs(await site.items()).filter((slug) => slug !== 'nieuwsbrief')).toEqual(['index']);
    expect(await menuOf(site)).toEqual({ main: [], actions: [], columns: 0 });
    const { blocks } = await site.documentOf('index');
    expect(blocks.map((block) => block.type)).toEqual(
      goals.includes('newsletter') ? ['heading', 'rich-text', 'signup-form'] : []
    );
  });

  it('keeps the one that was changed, with everything that leads to it', async () => {
    const site = await placed();
    await site.edit(PETITION);
    expect(slugs(await site.goes())).toEqual(ALL.filter((slug) => slug !== PETITION));
    expect((await site.list()).examples.every((example) => !example.petition)).toBe(true);
    await site.clear();
    expect(slugs(await site.items())).toEqual(['index', 'nieuwsbrief', PETITION]);
    expect(await menuOf(site)).toEqual({ main: [], actions: [PETITION], columns: 0 });
    const home = await site.documentOf('index');
    expect(home.blocks.map((block) => block.type)).toEqual([
      'rich-text',
      'campaign-card',
      'heading',
      'rich-text',
      'signup-form',
    ]);
    expect(JSON.stringify(home)).toContain('"action"');
    const { campaigns } = await site.run(useCases.listCampaigns, site.admin, {});
    expect(campaigns).toMatchObject([{ participation: { state: 'open' }, archivedAt: null }]);
  });

  it('keeps the list of news on the home page while an article is left in it', async () => {
    const site = await placed();
    await site.edit('nieuwsbericht-1');
    await site.clear();
    expect((await site.documentOf('index')).blocks.map((block) => block.type)).toEqual([
      'heading',
      'overview',
      'heading',
      'rich-text',
      'signup-form',
    ]);
  });
});

describe('an example the site still needs', () => {
  it('stays while a page of its own leads to it, and says which', async () => {
    const site = await placed();
    // Their own home page has the petition's card and a button to it.
    await site.edit('index');
    const text = { type: 'text', text: 'zie', marks: [{ type: 'link', attrs: {} as object }] };
    text.marks[0]!.attrs = { itemId: (await site.bySlug('over-ons')).id };
    const content = { type: 'doc', content: [{ type: 'paragraph', content: [text] }] };
    await site.run(useCases.createItem, site.admin, {
      slug: 'eigen',
      document: {
        type: 'page',
        title: { nl: 'Eigen' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [{ type: 'rich-text', version: 1, props: { content: { nl: content } } }],
      } as never,
    });
    expect(await site.stays()).toEqual({
      [PETITION]: ['linked', 'index'],
      'over-ons': ['linked', 'eigen'],
    });
    await site.clear();
    expect(slugs(await site.items())).toEqual(
      ['eigen', 'index', 'nieuwsbrief', 'over-ons', PETITION].sort()
    );
    // Their own home page is as they saved it.
    expect(await site.documentOf('index')).toMatchObject({ lead: { nl: 'Van onszelf' } });
    expect(await menuOf(site)).toEqual({ main: ['over-ons'], actions: [PETITION], columns: 1 });
  });

  it('stays for a button in the header of their own home page alone', async () => {
    const site = await placed();
    const { blocks } = await site.documentOf('index');
    await site.edit('index', { blocks: blocks.filter((b) => b.type !== 'campaign-card') });
    const home = await site.bySlug('index');
    await site.run(useCases.publishItem, site.admin, {
      itemId: home.id,
      revisionId: home.latestRevisionId,
      locale: 'nl',
    });
    expect(await site.stays()).toEqual({ [PETITION]: ['linked', 'index'] });
  });

  it('stays when the petition itself was set, or a bar that is on leads to it', async () => {
    const site = await placed();
    const { run, admin } = site;
    const { campaigns } = await run(useCases.listCampaigns, admin, {});
    const { id: campaignId, updatedAt: baseUpdatedAt } = campaigns[0]!;
    await run(useCases.closeCampaign, admin, { campaignId, baseUpdatedAt });
    const bar = await run(useCases.createAnnouncement, admin, {
      target: { kind: 'content', itemId: (await site.bySlug('over-ons')).id },
    });
    expect(await site.stays()).toEqual({ index: ['home'], [PETITION]: ['campaign'] });
    await run(useCases.publishAnnouncement, admin, {
      announcementId: bar.id,
      baseVersion: bar.version,
    });
    expect(await site.stays()).toEqual({
      index: ['home'],
      [PETITION]: ['campaign'],
      'over-ons': ['announcement'],
    });
  });

  it('stays while other lines hang under it, and their own draft of the menu stays a draft', async () => {
    const site = await placed();
    const { run, admin } = site;
    const { revisionId, document } = await run(useCases.getNavigation, admin, {});
    const [main, ...menus] = document.menus;
    const own = {
      id: 'eigen',
      kind: 'link' as const,
      target: { kind: 'url' as const, href: '/doe-mee' },
    };
    const nodes = main!.nodes.map((node) =>
      node.id === 'about' ? { ...node, children: [{ ...own, label: { nl: 'Doe mee' } }] } : node
    );
    await run(useCases.updateNavigation, admin, {
      baseRevisionId: revisionId,
      document: { ...document, menus: [{ ...main!, nodes }, ...menus] } as never,
    });
    expect(await site.stays()).toEqual({ index: ['home'], 'over-ons': ['menu'] });

    await site.clear();
    const after = await run(useCases.getNavigation, admin, {});
    expect(after.document.menus.map((menu) => menu.nodes.map((node) => node.id))).toEqual([
      ['about'],
      [],
    ]);
    expect(after.document.placements.main).toEqual({ menuId: 'main', bar: ['about'] });
    expect(JSON.stringify(after.document)).toContain('Doe mee');
    // What visitors get lost its dead lines too, and none of the draft came along.
    expect(after.publication[0]!.revisionId).not.toBe(after.revisionId);
    expect(await menuOf(site)).toEqual({ main: ['over-ons'], actions: [], columns: 1 });
    const live = await run(useCases.getNavigation, admin, {
      revisionId: after.publication[0]!.revisionId,
    });
    expect(JSON.stringify(live.document)).not.toContain('Doe mee');
  });
});

describe('asking for it', () => {
  it('does nothing when something changed since it was shown', async () => {
    const site = await placed();
    const shown = (await site.goes()).map((example) => example.id);
    await site.edit('over-ons');
    await expectCode(site.run(useCases.deleteExamples, site.admin, { itemIds: shown }), 'conflict');
    expect(slugs(await site.items())).toEqual([...ALL, 'index', 'nieuwsbrief'].sort());
    expect(await menuOf(site)).toMatchObject({ main: ['nieuws', 'over-ons'] });
  });

  it('takes the right to publish and to write', async () => {
    const site = await placed();
    for (const capabilities of [['content:write'], ['content:publish']] as const)
      await expectCode(
        site.clear({ ...site.admin, capabilities: ['content:read', ...capabilities] } as never),
        'forbidden'
      );
  });
});

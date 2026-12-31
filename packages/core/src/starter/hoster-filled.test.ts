// A site that the hoster's own software filled with a key for it: its pages are examples until
// somebody saves them, they go in one go although they lead to each other, the site has first
// steps, and nothing the key did counts as somebody's work. Over Postgres and HTTP:
// packages/api/src/tenants/hoster-filled.test.ts.

import { describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { EXAMPLE_PNG } from '../media/service.js';
import { apiKeyPrincipal } from '../operators/authenticate.js';
import { HosterKeyInput, issueHosterKey, revokeHosterKey } from '../operators/hoster-keys.js';
import { systemPrincipal, type Principal } from '../principal.js';
import {
  BUILT_SITE,
  FakeClock,
  MemoryIdentityStore,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  adminOf,
  buildSite,
  expectCode,
  pageDocument,
  principal,
  probeTenant,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { exampleId } from '../util/ids.js';
import { requestStarter } from './service.js';
import { siteChanges, starterStanding } from './standing.js';

const BY = { actorId: 'token-fp', requestId: null };
const SITE = { ...probeTenant(TENANT), locales: ['nl'] };
const HOUR = 60 * 60 * 1000;
const ALL = [BUILT_SITE.petition, ...BUILT_SITE.others].sort();
const registry = buildRegistry();
const me = principal({
  actor: { kind: 'operator', operatorId: exampleId(0x91) },
  capabilities: ['tenant:admin'],
});

async function emptySite() {
  const clock = new FakeClock(new Date('2027-01-05T10:00:00.000Z'));
  const uow = new MemoryUnitOfWork({ clock });
  const invoker = new (class extends Invoker {
    override run: Invoker['run'] = (...call) => (clock.advance(1000), super.run(...call));
  })(registry, uow);
  const { run } = invoker;
  const identity = new MemoryIdentityStore(uow.store, new MemoryTenants([SITE]), clock, uow.ids);
  const platform = systemPrincipal(TENANT, 'platform');
  const issue = async () => {
    const { id, token } = await uow.run(platform, (ctx) =>
      issueHosterKey(ctx, HosterKeyInput.parse({ name: 'Builder' }), BY)
    );
    const key = (await apiKeyPrincipal(identity, `Bearer ${token}`, clock.now()))!.principal;
    const end = () => uow.run(platform, (ctx) => revokeHosterKey(ctx, id, BY));
    return { key, end };
  };
  const as = (who: Principal) => (name: string, input: unknown) =>
    run(
      registry.list().find((u) => u.name === name)!,
      who,
      input as never
    );
  const items = async () => (await run(useCases.listItems, adminOf(), { limit: 100 })).items;
  const slugs = async () => (await items()).map((item) => item.slug).sort();
  const bySlug = async (slug: string) => (await items()).find((item) => item.slug === slug)!;
  const document = async (slug: string) =>
    (await run(useCases.getItem, me, { itemId: (await bySlug(slug)).id })).revision.document;
  const save = async (slug: string, who = me) => {
    const { id: itemId, latestRevisionId: baseRevisionId } = await bySlug(slug);
    const next = { ...(await document(slug)), lead: { nl: 'Van onszelf' } };
    await run(useCases.updateItem, who, { itemId, baseRevisionId, document: next as never });
  };
  const examples = async () => (await run(useCases.listExamples, me, {})).examples;
  const labelled = async () => (await examples()).map((example) => example.slug).sort();
  const stays = async () =>
    Object.fromEntries(
      (await examples()).flatMap(({ slug, stays: why }) =>
        why ? [[slug, [why.reason, ...why.by.map((item) => item.slug)]]] : []
      )
    );
  const clear = async () =>
    run(useCases.deleteExamples, me, {
      itemIds: (await examples()).filter((e) => !e.stays).map((e) => e.id),
    });
  const read = () => uow.run(platform, (ctx) => starterStanding(ctx, SITE, siteChanges(registry)));
  const steps = async () =>
    Object.fromEntries(
      (await run(useCases.listFirstSteps, me, {})).steps.map(({ step, done }) => [step, done])
    );
  return {
    ...{ clock, uow, run, issue, as, items, slugs, bySlug, document, save },
    ...{ examples, labelled, stays, clear, read, steps },
  };
}

/** An hour after the builder was done and handed its key in. */
async function builtSite() {
  const site = await emptySite();
  const { key, end } = await site.issue();
  const { petitionId } = await buildSite(site.as(key));
  await end();
  site.clock.advance(HOUR);
  return { ...site, petitionId };
}

describe('what a key of the hoster placed', () => {
  it('is an example until somebody saves it, and the archive of the newsletter is none', async () => {
    const { labelled, slugs, save, run } = await builtSite();
    expect(await labelled()).toEqual([...ALL, 'index'].sort());
    expect(await slugs()).toEqual([...ALL, 'index', 'nieuwsbrief'].sort());
    const { phases } = await run(useCases.getLaunchChecklist, me, {});
    expect(phases.flatMap((p) => p.steps).find((s) => s.id === 'examples')).toMatchObject({
      status: 'warn',
    });
    await save('over');
    await save('contact', principal({ actor: { kind: 'api-key', keyId: exampleId(0x92) } }));
    expect(await labelled()).toEqual(
      [...ALL, 'index'].filter((slug) => slug !== 'over' && slug !== 'contact').sort()
    );
  });

  it('is an example too on a site of their own, which gets no first steps for it', async () => {
    const { run, issue, as, clock, labelled, steps, read } = await emptySite();
    await run(useCases.createItem, me, {
      slug: 'eigen',
      document: pageDocument({ locales: ['nl'], title: { nl: 'Eigen' } }) as never,
    });
    clock.advance(HOUR);
    const { key } = await issue();
    await buildSite(as(key));
    expect(await labelled()).toEqual([...ALL, 'index'].sort());
    expect(await steps()).toEqual({});
    expect(await read()).toBeNull();
  });
});

describe('clearing a site that a key of the hoster filled', () => {
  it('takes everything in one go, though the pages lead to each other', async () => {
    const { stays, clear, slugs, document, run, labelled, steps } = await builtSite();
    expect(await stays()).toEqual({ index: ['home'] });
    expect((await clear()).itemIds).toHaveLength(ALL.length);
    expect(await slugs()).toEqual(['index', 'nieuwsbrief']);
    const { document: menu } = await run(useCases.getNavigation, me, {});
    expect(menu.menus[0]!.nodes).toEqual([]);
    expect(menu.placements.prefooter).toBeNull();

    // The words stay and no button or link leads nowhere. What only led there is gone, and the two
    // texts around it are one, or the next save would be refused.
    const home = await document('index');
    expect(home.blocks.map((block) => block.type)).toEqual(['hero', 'rich-text', 'heading']);
    const words = JSON.stringify(home.blocks);
    expect(words).toContain('Red het park');
    expect(words).toContain('Wie we zijn staat ');
    expect(words).toContain('Het park is van iedereen.');
    expect(words).not.toContain('itemId');
    expect(await labelled()).toEqual(['index']);
    expect(await steps()).toMatchObject({ examples: true });
  });

  it('keeps what a page they saved leads to, and what that leads to', async () => {
    const { save, stays, clear, slugs, run, as, bySlug } = await builtSite();
    await save('contact');
    // It leads to the petition, which leads to `over`, and it hangs under `over` in the menu.
    expect(await stays()).toEqual({
      index: ['home'],
      over: ['menu'],
      [BUILT_SITE.petition]: ['linked', 'contact'],
    });
    await clear();
    expect(await slugs()).toEqual(
      ['contact', 'index', 'nieuwsbrief', 'over', BUILT_SITE.petition].sort()
    );
    const { campaigns } = await run(useCases.listCampaigns, me, {});
    expect(campaigns).toMatchObject([{ participation: { state: 'open' }, archivedAt: null }]);
    // Every page that is left can be saved as it is.
    for (const slug of ['index', 'over', BUILT_SITE.petition]) {
      const { id: itemId } = await bySlug(slug);
      const { revision } = await run(useCases.getItem, me, { itemId });
      const { document } = revision;
      const input = { itemId, baseRevisionId: revision.id, document };
      await expect(as(me)('content.item.update', input)).resolves.toBeDefined();
    }
  });

  it('keeps a petition that somebody set, also when the key came back after that', async () => {
    const { run, petitionId, issue, stays, clock, uow } = await builtSite();
    const change = async (who: Principal, goal: number) => {
      const { updatedAt: baseUpdatedAt } = await run(useCases.getCampaign, me, {
        campaignId: petitionId,
      });
      await run(useCases.updateCampaign, who, {
        ...{ campaignId: petitionId, baseUpdatedAt },
        goal: { target: goal, milestones: [] },
      });
    };
    const again = await issue();
    await change(again.key, 100);
    expect(await stays()).toEqual({ index: ['home'] });
    await change(me, 200);
    await change(again.key, 300);
    clock.advance(HOUR);
    expect((await stays())[BUILT_SITE.petition]).toEqual(['campaign']);

    // Without the log nobody knows, and closing is for good.
    uow.store.for(TENANT).audit.length = 0;
    expect((await stays())[BUILT_SITE.petition]).toEqual(['campaign']);
  });
});

describe('the first steps of such a site, and what its hoster reads', () => {
  it('has all of them, and nobody touched it until somebody does', async () => {
    const { read, bySlug, run, save, clock, steps, uow } = await builtSite();
    const fresh = (await read())!;
    expect(fresh).toMatchObject({ pack: 'hoster', state: 'placed', touched_at: null });
    expect(fresh.steps).toEqual({
      ...{ branding: null, petition: null, signature: null, team: null, examples: null },
    });
    const { id } = await bySlug(BUILT_SITE.petition);
    expect(fresh.links!.petition).toMatch(new RegExp(`/content/${id}$`));
    expect(fresh.links!.news).toContain((await bySlug('eerste-bericht')).id);
    // Reading finds nothing done, so there is no row yet.
    expect(uow.store.for(TENANT).starter).toBeNull();

    // Another key of the hoster is not somebody either; a person is.
    await save(BUILT_SITE.petition);
    const { touched_at, steps: after } = (await read())!;
    expect(touched_at).toBe(clock.now().toISOString());
    expect(after!.petition).toEqual(expect.any(String));
    expect(uow.store.for(TENANT).starter).toMatchObject({ pack: 'hoster', topic: null });

    // The software chose the colours for this organisation, so the logo is what is left of it.
    expect(await steps()).toMatchObject({ petition: true, branding: false });
    const { version: baseVersion } = await run(useCases.getBrandAsset, me, { kind: 'logo' });
    await run(useCases.putBrandAsset, me, {
      ...{ kind: 'logo', baseVersion, contentType: 'image/png', bytes: EXAMPLE_PNG },
    });
    expect(await steps()).toMatchObject({ branding: true });
  });

  it('refuses our own examples on top, before and after its row is there', async () => {
    const { uow, save, read } = await builtSite();
    const ask = () => uow.run(adminOf(), (ctx) => requestStarter(ctx, SITE, {}, BY));
    await expectCode(ask(), 'conflict');
    await save('over');
    await save(BUILT_SITE.petition);
    await read();
    expect(uow.store.for(TENANT).starter).not.toBeNull();
    await expectCode(ask(), 'conflict');
  });
});

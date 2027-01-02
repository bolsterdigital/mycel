// The first steps on a site that came filled: each is done once the site says so and stays done when
// what it followed from goes again, which steps a site has, and who sees them. What the hoster reads
// of them is `standing.test.ts`; that of two readers the first moment stays is
// packages/db/src/starter/steps.test.ts, over Postgres.

import { describe, expect, it } from 'vitest';
import { EXAMPLE_PNG } from '../media/service.js';
import { anonymousPrincipal, type Capability } from '../principal.js';
import { TENANT, expectCode, placedSite, principal } from '../testing/index.js';
import { useCases } from '../use-cases.js';
import { exampleId } from '../util/ids.js';
import {
  SITE_PASS_TTL_MS,
  issueSitePassCode,
  redeemSitePassCode,
  startSitePass,
} from '../visibility/pass.js';
import { FirstStep, type StarterGoal } from './model.js';
import { TOPIC_LOOKS } from './topics/index.js';

const PETITION = 'petitie';
const SIGNER = exampleId(0x51);
const OWN_COLOURS = TOPIC_LOOKS.equal_rights.theme;

/** A closed site that came filled, with the one administrator who got its welcome mail. */
async function newSite(goals: StarterGoal[] = []) {
  const site = await placedSite(goals);
  const { run, admin, uow } = site;
  await run(useCases.updateSiteVisibility, admin, { visibility: 'closed' });
  const { operatorId } = await run(useCases.inviteMember, admin, {
    email: 'eerste@example.org',
    capabilities: ['tenant:admin'],
  });
  const as = (capabilities: Capability[], id = operatorId) =>
    principal({ actor: { kind: 'operator', operatorId: id }, capabilities });
  const me = as(['tenant:admin']);
  const list = (who = me) => run(useCases.listFirstSteps, who, {});
  const complete = async () => (await run(useCases.completeFirstSteps, me, {})).steps;
  const stateOf = async (step: FirstStep) => (await list()).steps.find((s) => s.step === step);
  /** Each step of the site and whether it is done. */
  const standing = async (who = me) =>
    Object.fromEntries((await list(who)).steps.map(({ step, done }) => [step, done]));
  /** The newest petition. */
  const campaign = async () => (await run(useCases.listCampaigns, admin, {})).campaigns[0]!;
  const setLogo = async (bytes: string | null) => {
    const { version: baseVersion } = await run(useCases.getBrandAsset, admin, { kind: 'logo' });
    const asked = { kind: 'logo' as const, baseVersion };
    await (bytes
      ? run(useCases.putBrandAsset, admin, { ...asked, contentType: 'image/png', bytes })
      : run(useCases.removeBrandAsset, admin, asked));
  };
  const setTheme = async (theme: typeof OWN_COLOURS) => {
    const { version: baseVersion } = await run(useCases.getSiteTheme, admin, {});
    await run(useCases.updateSiteTheme, admin, { baseVersion, theme });
  };
  const view = async () => {
    const { secret, state } = await startSitePass();
    const code = await uow.run(admin, (ctx) => issueSitePassCode(ctx, operatorId, state));
    return uow.run(anonymousPrincipal(TENANT, []), (ctx) => redeemSitePassCode(ctx, code!, secret));
  };
  return {
    ...{ ...site, me, as, list, complete, stateOf, standing },
    ...{ campaign, setLogo, setTheme, view },
  };
}
type Site = Awaited<ReturnType<typeof newSite>>;

/** What a team does for each step, and what then takes away what the step followed from. */
const TEAM_DOES: Record<FirstStep, (site: Site) => Promise<() => Promise<unknown>>> = {
  async view({ view, clock }) {
    await view();
    return async () => clock.advance(SITE_PASS_TTL_MS);
  },
  async branding({ setTheme, setLogo }) {
    await setTheme(OWN_COLOURS);
    await setLogo(EXAMPLE_PNG);
    return () => setLogo(null);
  },
  async petition({ edit, uow, admin }) {
    const { item } = await edit(PETITION);
    return () => uow.run(admin, (ctx) => ctx.content.trash(item.id, ctx.clock.now()));
  },
  async signature({ uow, admin, clock, campaign }) {
    const signed = { campaignId: (await campaign()).id, supporterId: SIGNER };
    const at = clock.now().toISOString();
    await uow.run(admin, (ctx) =>
      ctx.campaigns.recordParticipation({ ...signed, submissionId: SIGNER, confirmedAt: at })
    );
    return () =>
      uow.run(admin, (ctx) => ctx.campaigns.withdrawParticipation(signed.campaignId, SIGNER, at));
  },
  async team({ run, admin }) {
    const { operatorId } = await run(useCases.inviteMember, admin, {
      email: 'collega@example.org',
      capabilities: ['content:read'],
    });
    return () => run(useCases.removeMember, admin, { operatorId });
  },
  async examples({ clear, run, admin }) {
    const [itemId] = (await clear()).itemIds;
    return () => run(useCases.restoreItem, admin, { itemId: itemId! });
  },
};

describe('a first step', () => {
  it.each(FirstStep.options)('%s is done when the site says so, and stays done', async (step) => {
    const site = await newSite();
    const { clock, complete, stateOf } = site;
    expect(await stateOf(step)).toMatchObject({ done: false, doneAt: null });
    expect(await complete()).toEqual([]);

    const undo = await TEAM_DOES[step](site);
    // Only of a pass there would be nothing left to find, so that moment is kept at once.
    const atOnce = step === 'view';
    expect(await stateOf(step)).toMatchObject({
      done: true,
      doneAt: atOnce ? expect.any(String) : null,
    });
    expect(await complete()).toEqual(atOnce ? [] : [step]);
    const { doneAt } = (await stateOf(step))!;
    expect(Math.abs(+new Date(doneAt!) - +clock.now())).toBeLessThan(10_000);

    await undo();
    clock.advance(SITE_PASS_TTL_MS);
    expect(await stateOf(step)).toMatchObject({ done: true, doneAt });
    expect(await complete()).toEqual([]);
  });

  it('about the colours and the logo asks for both, and the topic’s own colour is not theirs', async () => {
    const { setLogo, setTheme, stateOf } = await newSite();
    const done = async () => (await stateOf('branding'))!.done;
    await setLogo(EXAMPLE_PNG);
    expect(await done()).toBe(false);
    const { palettes, ...look } = TOPIC_LOOKS.other.theme;
    const { primary } = palettes.light;
    const light = {
      ...palettes.light,
      primary: { ...primary, background: primary.background.toUpperCase() },
    };
    await setTheme({ ...look, palettes: { ...palettes, light } });
    expect(await done()).toBe(false);
    await setTheme(OWN_COLOURS);
    expect(await done()).toBe(true);
    await setLogo(null);
    expect(await done()).toBe(false);
  });

  it('about the petition finds it under another address, and names its page until that is gone', async () => {
    const { run, admin, bySlug, stateOf, edit, campaign } = await newSite();
    const { id: itemId } = await bySlug(PETITION);
    await run(useCases.updateSlug, admin, { itemId, slug: 'red-het-park' });
    expect(await stateOf('petition')).toMatchObject({ done: false, itemId });
    await edit('red-het-park');
    expect(await stateOf('petition')).toMatchObject({ done: true, itemId });
    expect(await stateOf('signature')).toMatchObject({ done: false, itemId });

    // A petition of their own beside it is not the one the step is about.
    const { id: ownId } = await run(useCases.composeCampaign, admin, {
      kind: 'petition',
      title: { nl: 'Nog een petitie' },
      defaultLocale: 'nl',
      locales: ['nl'],
      slug: 'nog-een',
    });
    expect((await campaign()).id).toBe(ownId);
    expect(await stateOf('petition')).toMatchObject({ itemId });
  });
});

describe('which first steps a site has', () => {
  const ALL = Object.fromEntries(FirstStep.options.map((step) => [step, false]));

  it('is all six with a petition, and four without', async () => {
    expect(await (await newSite()).standing()).toEqual(ALL);
    const { petition: _, signature: __, ...four } = ALL;
    expect(await (await newSite(['news', 'newsletter'])).standing()).toEqual(four);
  });

  it('is none before the examples are there, and on a site without them', async () => {
    const { uow, standing, complete, view } = await newSite();
    const rows = uow.store.for(TENANT);
    for (const row of [
      { ...rows.starter!, state: 'queued' as const, settledAt: null },
      { ...rows.starter!, state: 'failed' as const },
      null,
    ]) {
      rows.starter = row;
      await view();
      expect(await standing()).toEqual({});
      expect(await complete()).toEqual([]);
      expect(rows.starter?.steps ?? {}).toEqual({});
    }
  });

  it('loses a look past the door once everybody can enter, unless somebody looked', async () => {
    const { run, admin, standing, view } = await newSite();
    const set = (visibility: 'public' | 'closed') =>
      run(useCases.updateSiteVisibility, admin, { visibility });
    await set('public');
    expect(await standing()).not.toHaveProperty('view');
    await view();
    expect(await standing()).not.toHaveProperty('view');
    await set('closed');
    await view();
    await set('public');
    expect(await standing()).toMatchObject({ view: true });
  });

  it('loses a petition that was cleared away unused, and does not call it done', async () => {
    const { clear, standing, complete } = await newSite();
    await clear();
    expect(await standing()).toEqual({ view: false, branding: false, team: false, examples: true });
    expect(await complete()).toEqual(['examples']);
  });
});

describe('who sees the first steps', () => {
  it('is everybody on the team, each the steps they may do', async () => {
    const { as, standing } = await newSite();
    const stepsFor = async (...capabilities: Capability[]) =>
      Object.keys(await standing(as(capabilities)));
    expect(await stepsFor('tenant:admin')).toEqual(FirstStep.options);
    expect(await stepsFor('content:read', 'content:write')).toEqual([
      ...['view', 'branding', 'petition', 'signature'],
    ]);
    expect(await stepsFor('content:read', 'content:write', 'content:publish')).toEqual([
      ...['view', 'branding', 'petition', 'signature', 'examples'],
    ]);
    expect(await stepsFor('content:read')).toEqual(['view', 'signature']);
  });

  it('is not somebody who put them away, and that is nobody else’s choice', async () => {
    const { run, admin, list, me, as } = await newSite();
    const { operatorId } = await run(useCases.inviteMember, admin, {
      email: 'collega@example.org',
      capabilities: ['tenant:admin'],
    });
    const colleague = as(['tenant:admin'], operatorId);
    const put = (hidden: boolean) => run(useCases.updateFirstSteps, me, { hidden });
    expect(await put(true)).toEqual({ hidden: true });
    expect(await list()).toEqual({ hidden: true, steps: [] });
    expect((await list(colleague)).steps).toHaveLength(6);
    await put(false);
    expect((await list()).steps).toHaveLength(6);
  });

  it('is a key too, which has nothing to put away', async () => {
    const { run, as, list } = await newSite();
    const key = principal({
      actor: { kind: 'api-key', keyId: exampleId(2) },
      capabilities: ['content:read'],
    });
    expect((await list(key)).steps.map(({ step }) => step)).toEqual(['view', 'signature']);
    await expectCode(run(useCases.updateFirstSteps, key, { hidden: true }), 'forbidden');
    // Somebody who left the team while the page was open.
    const gone = as(['content:read'], exampleId(9));
    await expectCode(run(useCases.updateFirstSteps, gone, { hidden: true }), 'not_found');
  });
});

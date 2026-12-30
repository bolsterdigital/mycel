// What the dashboard makes of the first steps, over the memory adapter: the screen each is done on
// and the hoster's page about it, that a step found done gets its moment once, and when the block is
// not there. What makes a step done is core's `starter/steps.test.ts`; that each address opens, and
// the block itself, is the browser's (`e2e/lib/starter/first-steps.ts`).

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { siteUrl, useCases, type Capability, type Principal } from '@mycel/core';
import { TENANT, memoryPlatform, placedSite, principal } from '@mycel/core/testing';
import { RUNTIME_KEY } from '../../../runtime-key.js';
import { dashboardSteps } from './first-steps.js';

const ORIGIN = `${memoryPlatform.platformOrigin}/wilg`;
const PASS = `${ORIGIN}/_pass`;
const MANUAL = 'https://docs.example.org/{locale}/cms-{topic}/';

const holder = globalThis as unknown as Record<symbol, unknown>;
const before = holder[RUNTIME_KEY];
const config: { ADMIN_MANUAL_URL?: string } = {};
beforeEach(() => void delete config.ADMIN_MANUAL_URL);
afterAll(() => void (holder[RUNTIME_KEY] = before));

/** A closed site that came filled, as its administrator and others see its dashboard. */
async function site() {
  const placed = await placedSite();
  const { run, admin, uow } = placed;
  holder[RUNTIME_KEY] = {
    ...{ uow, config, invoker: { run } },
    siteUrl: (at: Parameters<typeof siteUrl>[0], path: string) => siteUrl(at, memoryPlatform, path),
  };
  await run(useCases.updateSiteVisibility, admin, { visibility: 'closed' });
  const invite = async (email: string, ...capabilities: Capability[]) => {
    const { operatorId } = await run(useCases.inviteMember, admin, { email, capabilities });
    return principal({ actor: { kind: 'operator', operatorId }, capabilities });
  };
  const me = await invite('eerste@example.org', 'tenant:admin');
  const dashboard = (who: Principal = me, from = {}) =>
    dashboardSteps(
      who,
      { slug: 'wilg', defaultLocale: 'nl' },
      { locale: 'nl', work: 'nl', pass: PASS, front: null, ...from }
    );
  const links = async (who?: Principal, from = {}) =>
    Object.fromEntries((await dashboard(who, from))!.map(({ step, href }) => [step, href]));
  /** How often a moment was kept, from the audit log. */
  const kept = async () =>
    (await run(useCases.listAudit, admin, { operation: 'tenant.first_step.complete' })).items
      .length;
  return { ...placed, invite, me, dashboard, links, kept };
}

describe('the first steps on the dashboard', () => {
  it('lead to the screen where each is done, and to the site through its door', async () => {
    const { links, bySlug, run, admin } = await site();
    const petition = await bySlug('petitie');
    expect(await links()).toEqual({
      view: PASS,
      branding: '/admin/wilg/site?section=brand',
      petition: `/admin/wilg/content/${petition.id}`,
      signature: `${PASS}?return=${encodeURIComponent('/wilg/petitie')}`,
      team: '/admin/wilg/leden',
      examples: '/admin/wilg/content/examples',
    });
    // In a language the petition is not in, it opens in the site's own.
    expect((await links(undefined, { work: 'en' }))['signature']).toContain('petitie');
    // Not on the site yet: there is nothing to sign, so the way there is its editor.
    await run(useCases.unpublishItem, admin, { itemId: petition.id, locale: 'nl' });
    expect((await links())['signature']).toBe(`/admin/wilg/content/${petition.id}`);
  });

  it('lead to the site itself once anybody may enter', async () => {
    const { links, run, admin, uow, me } = await site();
    await uow.run(admin, (ctx) => ctx.starter.keepSteps(['view'], new Date()));
    await run(useCases.updateSiteVisibility, admin, { visibility: 'public' });
    const { view, signature } = await links(me, { pass: null, front: `${ORIGIN}/` });
    expect(view).toBe(`${ORIGIN}/`);
    expect(signature).toBe(`${ORIGIN}/petitie`);
  });

  it('get their moment from whoever looks first, once', async () => {
    const { dashboard, invite, kept, run, me } = await site();
    await dashboard();
    expect(await kept()).toBe(0);
    const reader = await invite('lezer@example.org', 'content:read');
    // The team is complete, which this member does not see; the moment is kept all the same.
    await run(useCases.completeFirstSteps, reader, {});
    expect(await kept()).toBe(1);
    const team = (await dashboard())!.find(({ step }) => step === 'team');
    expect(team).toMatchObject({ done: true });
    await dashboard(me);
    expect(await kept()).toBe(1);
  });

  it('come with the hoster’s page about each, in the language of the admin', async () => {
    const { dashboard } = await site();
    const pages = async (locale: string) =>
      (await dashboard(undefined, { locale }))!.map(({ manual }) => manual);
    expect(new Set(await pages('nl'))).toEqual(new Set([null]));
    config.ADMIN_MANUAL_URL = MANUAL;
    expect(await pages('nl')).toContain('https://docs.example.org/nl/cms-branding/');
    expect(await pages('en')).toContain('https://docs.example.org/en/cms-examples/');
  });

  it('are gone once this member did them all, put them away, or can do none', async () => {
    const { dashboard, invite, run, uow, admin, me } = await site();
    const reader = await invite('lezer@example.org', 'content:read');
    expect((await dashboard(reader))!.map(({ step }) => step)).toEqual(['view', 'signature']);
    await uow.run(admin, (ctx) => ctx.starter.keepSteps(['view', 'signature'], new Date()));
    expect(await dashboard(reader)).toBeNull();
    expect(await dashboard()).not.toBeNull();

    await run(useCases.updateFirstSteps, me, { hidden: true });
    expect(await dashboard()).toBeNull();
    await run(useCases.updateFirstSteps, me, { hidden: false });
    expect(await dashboard()).not.toBeNull();

    expect(await dashboard({ ...me, tenantStatus: 'suspended' })).toBeNull();
    expect(await dashboard({ ...me, capabilities: ['supporters:read'] })).toBeNull();
    expect(me.tenantId).toBe(TENANT);
  });
});

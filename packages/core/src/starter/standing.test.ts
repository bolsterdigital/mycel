// What the hoster reads back about a new site's examples: whole addresses, only of what is there,
// and the moment somebody first changed the site, which nothing but a change to the site sets. That
// the worker's own work and the queue behave is `starter.test.ts`; the same answer over HTTP and
// under row-level security is packages/api/src/tenants/platform-starter.test.ts.

import { describe, expect, it } from 'vitest';
import type { UseCaseError } from '../errors.js';
import { Invoker } from '../invoke.js';
import { anonymousPrincipal, systemPrincipal } from '../principal.js';
import {
  FakeClock,
  MemoryUnitOfWork,
  TENANT,
  adminOf,
  memoryPlatform,
  principal,
  probeTenant,
} from '../testing/index.js';
import { exampleId } from '../util/ids.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { StarterInput } from './model.js';
import { STARTER_SENDER, requestStarter, runStarter } from './service.js';
import { siteChanges, starterStanding } from './standing.js';

const PHOTO = new TextEncoder().encode('\0\0\0\x1cftypavif');
const SITE = { ...probeTenant(TENANT), slug: 'wilg', defaultLocale: 'nl', locales: ['nl'] };
const BY = { actorId: '0a1b2c3d', requestId: null };
const registry = buildRegistry();
const operator = principal({ actor: { kind: 'operator', operatorId: exampleId(1) } });

function site() {
  const clock = new FakeClock(new Date('2027-01-05T10:00:00.000Z'));
  const platform = {
    ...memoryPlatform,
    platformOrigin: 'https://cms.example',
    siteUrlMode: 'hostnames' as const,
  };
  const uow = new MemoryUnitOfWork({ clock, platform });
  uow.store.addPlatformHostname(SITE, 'sites.example');
  const invoker = new Invoker(registry, uow);
  const ask = (goals: string[] = []) =>
    uow.run(adminOf(), (ctx) => requestStarter(ctx, SITE, { goals }, BY));
  const place = (goals: string[] = []) =>
    runStarter(
      { uow, invoker, load: async () => PHOTO },
      systemPrincipal(TENANT, STARTER_SENDER),
      StarterInput.parse({ name: SITE.name, locale: 'nl', goals }),
      1
    );
  const read = () => uow.run(adminOf(), (ctx) => starterStanding(ctx, SITE, siteChanges(registry)));
  const itemAt = async (slug: string) => {
    const { items } = await invoker.run(useCases.listItems, adminOf(), { limit: 100 });
    return items.find((i) => i.slug === slug)!;
  };
  return { clock, uow, invoker, ask, place, read, itemAt };
}

async function filled(goals: string[] = []) {
  const made = site();
  await made.ask(goals);
  await made.place(goals);
  return made;
}

describe('the examples as their hoster reads them', () => {
  it('is nothing for a site that never asked, and has no links while it waits', async () => {
    const { ask, read } = site();
    expect(await read()).toBeNull();
    await ask();
    expect(await read()).toEqual({ pack: 'campaign', state: 'queued', touched_at: null });
  });

  it('gives whole addresses once they are placed', async () => {
    const { read, itemAt } = await filled();
    const admin = 'https://cms.example/admin/wilg';
    expect(await read()).toEqual({
      pack: 'campaign',
      state: 'placed',
      links: {
        site: 'https://wilg.sites.example/_pass',
        petition: `${admin}/content/${(await itemAt('petitie')).id}`,
        news: `${admin}/content/${(await itemAt('nieuwsbericht-1')).id}`,
        branding: `${admin}/site?section=brand`,
        team: `${admin}/leden`,
      },
      // Everybody can enter this site, so a look past the door is no step on it.
      steps: { branding: null, petition: null, signature: null, team: null, examples: null },
      touched_at: null,
    });
  });

  it('names only the examples a site asked for and still has', async () => {
    const small = await filled(['newsletter']);
    expect(Object.keys((await small.read())!.links!)).toEqual(['site', 'branding', 'team']);

    const { invoker, read, itemAt } = await filled();
    const itemId = async (slug: string) => (await itemAt(slug)).id;
    const second = await itemId('nieuwsbericht-2');
    await invoker.run(useCases.deleteItem, operator, { itemId: await itemId('nieuwsbericht-1') });
    expect((await read())!.links!.news).toContain(second);
    await invoker.run(useCases.deleteItem, operator, { itemId: second });
    await invoker.run(useCases.updateSlug, operator, {
      itemId: await itemId('petitie'),
      slug: 'red-het-park',
    });
    expect(Object.keys((await read())!.links!)).toEqual(['site', 'branding', 'team']);
  });
});

describe('the first steps as their hoster reads them', () => {
  it('have the moment they were first found done, whoever looked first, and keep it', async () => {
    const { clock, invoker, read, itemAt } = await filled();
    await invoker.run(useCases.updateSiteVisibility, operator, { visibility: 'closed' });
    const steps = async () => (await read())!.steps;
    const none = { view: null, branding: null, petition: null, signature: null };
    expect(await steps()).toEqual({ ...none, team: null, examples: null });

    const { id } = await itemAt('petitie');
    const { revision } = await invoker.run(useCases.getItem, operator, { itemId: id });
    const asked = { itemId: id, baseRevisionId: revision.id };
    await invoker.run(useCases.updateItem, operator, { ...asked, document: revision.document });
    clock.advance(60_000);
    const petition = clock.now().toISOString();
    expect(await steps()).toMatchObject({ petition, team: null });

    // The dashboard saw this one before the hoster asked.
    for (const email of ['een@example.org', 'twee@example.org'])
      await invoker.run(useCases.inviteMember, adminOf(), {
        email,
        capabilities: ['tenant:admin'],
      });
    clock.advance(60_000);
    const team = clock.now().toISOString();
    await invoker.run(useCases.completeFirstSteps, operator, {});
    clock.advance(60_000);
    expect(await steps()).toEqual({ ...none, petition, team, examples: null });
  });
});

describe('when somebody first changed the site', () => {
  it('is not set by the starter, a visitor, a look around or a refusal', async () => {
    const { invoker, read, itemAt, uow } = await filled();
    const about = await itemAt('over-ons');
    await invoker.run(useCases.getItem, operator, { itemId: about.id });
    const at = uow.clock.now();
    uow.store
      .for(TENANT)
      .members.set(exampleId(1), { capabilities: operator.capabilities, createdAt: at });
    await invoker.run(useCases.updateAttentionSeenAt, operator, { at: at.toISOString() });
    const { forms } = await invoker.run(useCases.listForms, operator, {});
    await invoker.run(useCases.submitForm, anonymousPrincipal(TENANT, ['forms:write']), {
      formId: forms.find((f) => f.kind === 'petition')!.id,
      values: { email: 'tekenaar@example.org', consent: true },
      locale: 'nl',
    });
    const reader = principal({ ...operator, capabilities: ['content:read'] });
    const refused = await invoker
      .run(useCases.deleteItem, reader, { itemId: about.id })
      .catch((e: UseCaseError) => e.code);
    expect(refused).toBe('forbidden');
    const seen = new Set(
      uow.store.for(TENANT).audit.map((r) => `${r.actorKind} ${r.operation} ${r.result}`)
    );
    for (const row of [
      'system content.item.publish ok',
      'operator attention.seen_at.update ok',
      'anonymous form.submit ok',
      'operator content.item.delete forbidden',
    ])
      expect(seen).toContain(row);
    expect((await read())!.touched_at).toBeNull();
  });

  it.each([
    ['somebody in the admin', operator],
    ['a key', principal({ actor: { kind: 'api-key', keyId: exampleId(2) } })],
    ['an agent', principal({ actor: { kind: 'agent', keyId: exampleId(2), sessionId: 's' } })],
  ])('is the first change by %s, and stays that', async (_, who) => {
    const { clock, invoker, read, itemAt } = await filled();
    const { id } = await itemAt('over-ons');
    const change = async (title: string) => {
      const { revision } = await invoker.run(useCases.getItem, who, { itemId: id });
      await invoker.run(useCases.updateItem, who, {
        itemId: id,
        baseRevisionId: revision.id,
        document: { ...revision.document, title: { nl: title } },
      });
    };
    clock.advance(60_000);
    const first = clock.now().toISOString();
    await change('Wie wij zijn');
    clock.advance(60_000);
    await change('Wie we zijn');
    expect((await read())!.touched_at).toBe(first);
  });

  it('counts work on the site, and not who works on it or what it is joined to', () => {
    const changes = siteChanges(registry);
    for (const counted of [
      useCases.updateItem,
      useCases.publishItem,
      useCases.resumeBulk,
      useCases.putBrandAsset,
      useCases.updateSiteTheme,
      useCases.updateNavigation,
      useCases.updateForm,
      useCases.uploadMedia,
    ])
      expect(changes, counted.name).toContain(counted.name);
    for (const left of [
      useCases.createBulk,
      useCases.inviteMember,
      useCases.createKey,
      useCases.submitForm,
      useCases.updateAttentionSeenAt,
      useCases.requestExport,
      useCases.getItem,
    ])
      expect(changes, left.name).not.toContain(left.name);
  });
});

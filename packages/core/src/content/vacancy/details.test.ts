import { expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { FakeClock, MemoryUnitOfWork, principal, pageDocument } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
it('closes a vacancy at midnight in the site zone without another publication', async () => {
  const clock = new FakeClock(new Date('2027-01-04T22:59:59Z'));
  const invoker = new Invoker(buildRegistry(), new MemoryUnitOfWork({ clock }));
  const admin = principal({ capabilities: ['content:read', 'content:write', 'content:publish'] });
  await invoker.run(useCases.updateSiteGeneral, admin, {
    baseVersion: 0,
    general: { timeZone: 'Europe/Amsterdam' },
  });
  const { item, revision } = await invoker.run(useCases.createItem, admin, {
    slug: 'redacteur',
    document: {
      ...pageDocument(),
      profile: 'vacancy',
      vacancy: { closesOn: '2027-01-04', apply: { email: 'team@example.org' } },
    },
  });
  await invoker.run(useCases.publishItem, admin, {
    itemId: item.id,
    revisionId: revision.id,
    locale: 'nl',
  });
  const get = () => invoker.run(useCases.getPublished, admin, { type: 'page', slug: 'redacteur' });
  expect((await get()).vacancy).toMatchObject({
    closed: false,
    apply: { email: 'team@example.org' },
  });
  clock.advance(1000);
  const closed = await get();
  expect(closed.vacancy?.closed).toBe(true);
  expect(closed.vacancy?.apply).toBeUndefined();
  expect(closed.seo.noindex).toBe(true);
  expect((await invoker.run(useCases.listPublished, admin, {})).items[0]?.noindex).toBe(true);
});

it('resolves current facet labels and refuses a retired key on the next save', async () => {
  const invoker = new Invoker(buildRegistry(), new MemoryUnitOfWork());
  const admin = principal({ capabilities: ['content:read', 'content:write', 'content:publish'] });
  const facets = {
    sectors: [{ key: 'news', label: { nl: 'Nieuws' } }],
    regions: [{ key: 'west', label: { nl: 'West' } }],
  };
  await invoker.run(useCases.updateSiteGeneral, admin, {
    baseVersion: 0,
    general: { timeZone: 'UTC', vacancyFacets: facets },
  });
  const document = {
    ...pageDocument(),
    profile: 'vacancy' as const,
    vacancy: { sectors: ['news'], region: 'west', education: 'hbo' as const },
  };
  const { item, revision } = await invoker.run(useCases.createItem, admin, {
    slug: 'press-editor',
    document,
  });
  await invoker.run(useCases.publishItem, admin, {
    itemId: item.id,
    revisionId: revision.id,
    locale: 'nl',
  });
  const read = async () =>
    (await invoker.run(useCases.getPublished, admin, { type: 'page', slug: 'press-editor' }))
      .vacancy;
  expect(await read()).toMatchObject({ sectors: ['Nieuws'], region: 'West', education: 'hbo' });
  await invoker.run(useCases.updateSiteGeneral, admin, {
    baseVersion: 1,
    general: { timeZone: 'UTC', vacancyFacets: { sectors: [], regions: [] } },
  });
  expect((await read())?.sectors).toEqual([]);
  expect((await read())?.region).toBeUndefined();
  await expect(
    invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: { ...document, title: { nl: 'Nieuwe titel' } },
    })
  ).rejects.toMatchObject({ code: 'invalid_input' });
});

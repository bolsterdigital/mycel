// The addresses in a hoster's welcome mail are composed in core (`starterStanding`), which knows
// no route of this app. So a screen that moves fails here, and not in a mail that was already sent.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { Invoker, buildRegistry, starterStanding, useCases } from '@mycel/core';
import { MemoryUnitOfWork, adminOf } from '@mycel/core/testing';
import { MANAGE, SETTINGS } from './nav.js';

const route = (path: string) =>
  existsSync(fileURLToPath(new URL(`../../routes/${path}`, import.meta.url)));

it('sends people to screens and routes that exist', async () => {
  const uow = new MemoryUnitOfWork();
  const invoker = new Invoker(buildRegistry(), uow);
  const page = { defaultLocale: 'nl', locales: ['nl'], title: { nl: 'x' }, blocks: [] };
  const make = async (type: 'page' | 'article', slug: string) =>
    (await invoker.run(useCases.createItem, adminOf(), { slug, document: { ...page, type } })).item
      .id;
  const petition = await make('page', 'petitie');
  const news = await make('article', 'nieuwsbericht-1');
  const { links } = (await uow.run(adminOf(), async (ctx) => {
    await ctx.starter.request({ pack: 'campaign', locale: 'nl', topic: 'other' }, new Date());
    await ctx.starter.settle('placed', new Date());
    return starterStanding(ctx, { slug: 'wilg' }, []);
  }))!;

  const base = `${uow.platform.platformOrigin}/admin/wilg/`;
  const label = (address: string) =>
    [...MANAGE.screens, ...SETTINGS.screens].find((s) => base + s.path === address)?.label;
  expect(label(links!.team)).toBe('admin.nav.members');
  expect(label(links!.branding)).toBe('admin.site.brand');

  expect(links!.petition).toBe(`${base}content/${petition}`);
  expect(links!.news).toBe(`${base}content/${news}`);
  expect(route('(admin)/admin/[tenant]/content/[itemId]/+page.svelte')).toBe(true);

  expect(links!.site).toBe(`${uow.platform.platformOrigin}/wilg/_pass`);
  expect(route('(public)/[tenant]/_pass/+server.ts')).toBe(true);
});

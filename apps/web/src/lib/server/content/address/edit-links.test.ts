// Where "Edit this page" on the team's bar leads (ADR 047 rule 11), over the memory adapter: from
// the address of everything that has an edit screen to that screen, in the language of the address,
// and to nowhere for an address that is somebody else's, made up, or out of this member's reach.
// The other way around is `view-links.test.ts`, whose addresses are read back here.

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  Invoker,
  MAX_PAGE_SIZE,
  buildRegistry,
  contentPath,
  systemPrincipal,
  useCases,
  type ContentType,
} from '@mycel/core';
import { MemoryUnitOfWork, TENANT, principal } from '@mycel/core/testing';
import { personPath } from '../../../public/person-path.js';
import { podcastPath } from '../../../public/podcast-path.js';
import { sectionPath } from '../../../public/section-path.js';
import { RUNTIME_KEY } from '../../../runtime-key.js';
import { editLink } from './edit-links.js';

const system = systemPrincipal(TENANT, 'test');
const site = { slug: 'otterdam', defaultLocale: 'nl', locales: ['nl', 'en'] };
const holder = globalThis as unknown as Record<symbol, unknown>;
const before = holder[RUNTIME_KEY];
let invoker: Invoker;

beforeEach(() => {
  invoker = new Invoker(buildRegistry(), new MemoryUnitOfWork());
  holder[RUNTIME_KEY] = { invoker };
});
afterAll(() => void (holder[RUNTIME_KEY] = before));

const link = (path: string, who = system) => editLink(who, site, path);

async function item(type: ContentType, slug: string): Promise<string> {
  const { item } = await invoker.run(useCases.createItem, system, {
    slug,
    document: {
      type,
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      title: { nl: 'Over ons', en: 'About us' },
      blocks: [],
    } as never,
  });
  return item.id;
}

describe('"Edit this page"', () => {
  it.each(site.locales)('finds a page, the front page and an article in %s', async (locale) => {
    for (const [type, slug] of [
      ['page', 'over-ons'],
      ['page', 'index'],
      ['article', 'over-ons'],
    ] as const) {
      const id = await item(type, slug);
      const address = contentPath({ type, slug }, locale, 'nl');
      expect(await link(address)).toBe(`/admin/otterdam/content/${id}?locale=${locale}`);
    }
    // An article also answers under the address of an archive it belongs to.
    const archived = contentPath(
      { type: 'article', slug: 'over-ons', archive: 'nieuws' },
      locale,
      'nl'
    );
    expect(await link(archived)).toBe(
      await link(contentPath({ type: 'article', slug: 'over-ons' }, locale, 'nl'))
    );
  });

  it('finds a section, a podcast and a person, past the first page of a long list', async () => {
    const section = await invoker.run(useCases.createSection, system, {
      slug: 'stad',
      title: { nl: 'Stad' },
      order: 0,
      links: [],
    } as never);
    const podcast = await invoker.run(useCases.createPodcast, system, {
      slug: 'onder-water',
      title: { nl: 'Onder water' },
    } as never);
    const person = await invoker.run(useCases.createPerson, system, {
      kind: 'person',
      slug: 'sam',
      name: 'Sam',
    } as never);
    for (let i = 0; i <= MAX_PAGE_SIZE; i++)
      await invoker.run(useCases.createPerson, system, {
        kind: 'person',
        slug: `iemand-${i}`,
        name: `Iemand ${i}`,
      } as never);
    expect(await link(sectionPath('stad', 'en', 'nl'))).toBe(
      `/admin/otterdam/sections/${section.id}?locale=en`
    );
    expect(await link(podcastPath('onder-water', 'nl', 'nl'))).toBe(
      `/admin/otterdam/podcasts/${podcast.id}?locale=nl`
    );
    expect(await link(personPath('sam', 'en', 'nl'))).toBe(
      `/admin/otterdam/people/${person.id}?locale=en`
    );
  });

  it.each([
    ['nothing'],
    ['/weg'],
    ['/sections/weg'],
    ['/people/weg'],
    ['/podcasts'],
    ['/de/over-ons'],
    ['/nl/over-ons'],
    ['//evil.example/over-ons'],
    ['https://evil.example/over-ons'],
    ['/../ander/content/over-ons'],
    ['/over-ons/../../ander'],
    ['/over%2Dons'],
    [''],
  ])('leads nowhere for %s', async (path) => {
    await item('page', 'over-ons');
    expect(await link(path)).toBeNull();
  });

  it('leads nowhere for a member who may not read content', async () => {
    await item('page', 'over-ons');
    const mailer = principal({ capabilities: ['supporters:read'] });
    expect(await link('/over-ons', mailer)).toBeNull();
  });
});

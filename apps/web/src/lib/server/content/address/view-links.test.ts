// Where "View on the site" and "View the site" lead, over the memory adapter: only to an address
// that opens, in the language asked for, and on a closed site through the view pass and back to
// the same page. The buttons that carry them are the e2e flows (`e2e/lib/content-admin`).

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCESS,
  Invoker,
  buildRegistry,
  siteUrl,
  systemPrincipal,
  useCases,
  type ContentItem,
  type PlatformConfig,
} from '@mycel/core';
import { MemoryUnitOfWork, TENANT, principal } from '@mycel/core/testing';
import { RUNTIME_KEY } from '../../../runtime-key.js';
import { returnPathOf } from '../../public/closed/pass.js';
import { frontPageLink, itemLinks } from './view-links.js';

const system = systemPrincipal(TENANT, 'test');
const site = { slug: 'otterdam', defaultLocale: 'nl' };
const ORIGIN = 'https://beheer.example/otterdam';
const PASS = `${ORIGIN}/_pass`;

const holder = globalThis as unknown as Record<symbol, unknown>;
const before = holder[RUNTIME_KEY];
let invoker: Invoker;

beforeEach(() => {
  const uow = new MemoryUnitOfWork();
  invoker = new Invoker(buildRegistry(), uow);
  const platform = { platformOrigin: 'https://beheer.example', siteUrlMode: 'path' } as const;
  holder[RUNTIME_KEY] = {
    uow,
    invoker,
    siteUrl: (address: Parameters<typeof siteUrl>[0], path: string) =>
      siteUrl(address, platform satisfies Partial<PlatformConfig>, path),
  };
});
afterAll(() => void (holder[RUNTIME_KEY] = before));

/** An item in both languages, live in `live`; as the admin reads it. */
async function item(
  slug: string,
  live: readonly string[],
  document: Record<string, unknown> = { type: 'page' }
): Promise<ContentItem> {
  const { item, revision } = await invoker.run(useCases.createItem, system, {
    slug,
    document: {
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      title: { nl: 'Over ons', en: 'About us' },
      blocks: [],
      ...document,
    } as never,
  });
  for (const locale of live)
    await invoker.run(useCases.publishItem, system, {
      itemId: item.id,
      revisionId: revision.id,
      locale,
    });
  return (await invoker.run(useCases.getItem, system, { itemId: item.id })).item;
}

describe('"View on the site"', () => {
  const links = async (of: ContentItem, pass: string | null = null) => {
    const link = await itemLinks(system, site, of, pass);
    return { nl: link('nl'), en: link('en') };
  };

  it('leads to the address of each language that is live, and is absent for the rest', async () => {
    expect(await links(await item('over-ons', ['nl']))).toEqual({
      nl: `${ORIGIN}/over-ons`,
      en: null,
    });
    expect(await links(await item('beide', ['nl', 'en'], { type: 'article' }))).toEqual({
      nl: `${ORIGIN}/articles/beide`,
      en: `${ORIGIN}/en/articles/beide`,
    });
    expect(await links(await item('concept', []))).toEqual({ nl: null, en: null });
  });

  it('is absent for a zone, which has no address of its own', async () => {
    const zone = await item('onder-elke-pagina', ['nl'], { type: 'page', profile: 'zone' });
    expect(zone.publication.some((p) => p.publishedRevisionId)).toBe(true);
    expect(await links(zone)).toEqual({ nl: null, en: null });
  });

  it('goes through the view pass on a closed site, and back to the same page', async () => {
    const { en } = await links(await item('over-ons', ['nl', 'en']), PASS);
    expect(en).toBe(`${PASS}?return=${encodeURIComponent('/otterdam/en/over-ons')}`);
    const closed = {
      tenant: { id: TENANT, name: 'Otterdam', locales: ['nl', 'en'], ...site },
      form: 'path' as const,
      access: { ...DEFAULT_ACCESS, visibility: 'closed' as const },
    };
    expect(returnPathOf(closed, new URL(en!).searchParams.get('return'))).toBe(
      '/otterdam/en/over-ons'
    );
  });
});

describe('"View the site"', () => {
  it('opens the front page in the content language, else in one it is live in', async () => {
    await item('index', ['nl', 'en']);
    expect(await frontPageLink(system, site, 'nl')).toBe(ORIGIN);
    expect(await frontPageLink(system, site, 'en')).toBe(`${ORIGIN}/en`);
    // Live in the site's own language only, and in another one only.
    expect(await frontPageLink(system, site, 'de')).toBe(ORIGIN);
  });

  it('falls back to the one language that is live', async () => {
    await item('index', ['en']);
    expect(await frontPageLink(system, site, 'nl')).toBe(`${ORIGIN}/en`);
  });

  it('is absent without a front page, for a draft of one, and without the right to read', async () => {
    expect(await frontPageLink(system, site, 'nl')).toBeNull();
    await item('index', []);
    expect(await frontPageLink(system, site, 'nl')).toBeNull();
    const reader = principal({ capabilities: ['supporters:read'] });
    expect(await frontPageLink(reader, site, 'nl')).toBeNull();
  });
});

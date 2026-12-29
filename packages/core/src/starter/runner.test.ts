// `refs.existing`: a definition points at items the tenant had before it, such as an
// import, by slug. The runner finds them before it makes anything, links to them, never changes
// them, and stops on a still untouched tenant when a slug is missing or names two items.

import { describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { adminOf } from '../testing/fixtures.js';
import { MemoryUnitOfWork } from '../testing/memory.js';
import { p, text, to } from './rich.js';
import { placeSite, type SiteDefinition } from './runner.js';

const article = (slug: string, title: string, type: 'article' | 'page' = 'article') => ({
  slug,
  document: {
    type,
    title: { nl: title },
    defaultLocale: 'nl',
    locales: ['nl'],
    blocks: [text({ nl: [p('Al aanwezig.')] })],
  },
});

const site = (slug: string, type?: 'article' | 'page'): SiteDefinition => ({
  slug: 'kopie',
  name: 'Kopie',
  defaultLocale: 'nl',
  locales: ['nl'],
  media: [],
  people: [],
  groups: [],
  sections: [],
  tiers: [],
  forms: [],
  patterns: [],
  campaigns: [],
  items: [
    {
      key: 'home',
      slug: 'home',
      document: (r) => ({
        type: 'page',
        title: { nl: 'Voorpagina' },
        defaultLocale: 'nl',
        locales: ['nl'],
        blocks: [
          text({ nl: [p('Lees ', to('het geïmporteerde stuk', r.existing(slug, type)), '.')] }),
        ],
      }),
    },
  ],
});

async function tenant() {
  const uow = new MemoryUnitOfWork();
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = adminOf();
  const { item } = await invoker.run(useCases.createItem, admin, article('verhaal', 'Verhaal'));
  return { invoker, admin, imported: item };
}

const noFiles = async () => new Uint8Array();

describe('refs.existing', () => {
  it('links to an item the tenant already had, leaves it alone, and a second run makes nothing', async () => {
    const { invoker, admin, imported } = await tenant();
    const first = await placeSite(invoker, admin, site('verhaal'), { load: noFiles });
    expect(first.created).toEqual({ item: ['home'] });
    expect(first.refs.existing('verhaal')).toBe(imported.id);

    const home = await invoker.run(useCases.getItem, admin, { itemId: first.refs.item('home') });
    expect(JSON.stringify(home.revision.document.blocks)).toContain(imported.id);
    const { revisions } = await invoker.run(useCases.listRevisions, admin, {
      itemId: imported.id,
    });
    expect(revisions).toHaveLength(1);

    const second = await placeSite(invoker, admin, site('verhaal'), { load: noFiles });
    expect(second.created).toEqual({});
  });

  it('stops before making anything when the slug is missing', async () => {
    const { invoker, admin } = await tenant();
    await expect(placeSite(invoker, admin, site('weg'), { load: noFiles })).rejects.toThrow(
      'the tenant has no item "weg"'
    );
    const { items } = await invoker.run(useCases.listItems, admin, {});
    expect(items.map((i) => i.slug)).toEqual(['verhaal']);
  });

  it('asks for the type when a page and an article share the slug', async () => {
    const { invoker, admin } = await tenant();
    const { item: page } = await invoker.run(
      useCases.createItem,
      admin,
      article('verhaal', 'Verhaal als pagina', 'page')
    );
    await expect(placeSite(invoker, admin, site('verhaal'), { load: noFiles })).rejects.toThrow(
      'both a page and an article'
    );
    const typed = await placeSite(invoker, admin, site('verhaal', 'page'), { load: noFiles });
    expect(typed.refs.existing('verhaal', 'page')).toBe(page.id);
  });
});

// A definition names a signup form's list and follows a section with it; a second run
// leaves the follow as it found it.
describe('follows', () => {
  it('gives a signup form its list, switches the follow on once, and keeps it on a rerun', async () => {
    const { invoker, admin } = await tenant();
    const definition: SiteDefinition = {
      ...site('verhaal'),
      sections: [{ key: 'revolte', slug: 'de-revolte', title: { nl: 'De Revolte' } }],
      forms: [{ key: 'volg', kind: 'signup', name: { nl: 'Volg De Revolte' }, list: 'de-revolte' }],
      follows: [{ section: 'revolte', form: 'volg' }],
    };
    const first = await placeSite(invoker, admin, definition, { load: noFiles });
    expect(first.created['follow']).toEqual(['revolte']);
    const form = await invoker.run(useCases.getFormForAuthoring, admin, {
      id: first.refs.form('volg'),
    });
    expect(form.form.list).toBe('de-revolte');
    const { follows } = await invoker.run(useCases.listFollows, admin, {});
    expect(follows).toMatchObject([
      { sectionId: first.refs.section('revolte'), formId: form.form.id, enabled: true },
    ]);

    await invoker.run(useCases.updateFollow, admin, {
      sectionId: first.refs.section('revolte'),
      formId: form.form.id,
      enabled: false,
    });
    const second = await placeSite(invoker, admin, definition, { load: noFiles });
    expect(second.created).toEqual({});
    const after = await invoker.run(useCases.listFollows, admin, {});
    expect(after.follows[0]?.enabled).toBe(false);
  });
});

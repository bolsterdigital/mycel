// Content use cases in memory: revisions, conflicts, per-locale publication, references and the
// public projection. The database conformance repeats the concurrency and isolation claims
// against Postgres, where locks and RLS are real.

import { beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { Invoker } from '../invoke.js';
import { anonymousPrincipal, systemPrincipal, type Principal } from '../principal.js';
import { FakeClock, MemoryUnitOfWork, TENANT, principal, probeForm } from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { contentPath } from './public.js';

const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const FORM = '01900000-0000-7000-8000-00000000f000';
const PAGE_ABOUT = { type: 'page' as const, slug: 'about' };

const text = (t: string) => ({
  type: 'doc' as const,
  content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: t }] }],
});

const pageDoc = (en?: string) => ({
  type: 'page' as const,
  defaultLocale: 'nl',
  locales: ['nl', 'en'],
  title: { nl: 'Over ons', ...(en ? { en: 'About us' } : {}) },
  blocks: [
    {
      id: 'intro',
      type: 'rich-text' as const,
      version: 1 as const,
      props: { content: { nl: text('Wie we zijn.'), ...(en ? { en: text(en) } : {}) } },
    },
  ],
});

describe('content.item.duplicate', () => {
  const setup = () => {
    const uow = new MemoryUnitOfWork({ clock: new FakeClock() });
    const invoker = new Invoker(buildRegistry(), uow);
    const admin = principal({ capabilities: ['content:read', 'content:write'] });
    return { invoker, admin };
  };
  const article = {
    type: 'article' as const,
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: 'Brood', en: 'Bread' },
    blocks: [],
    corrections: [{ date: '2026-01-01', text: { nl: 'Fout', en: 'Wrong' } }],
  };

  it('copies the latest revision into a draft with its own slug and new titles', async () => {
    const { invoker, admin } = setup();
    const { item } = await invoker.run(useCases.createItem, admin, {
      slug: 'brood',
      document: article,
    });
    const copy = await invoker.run(useCases.duplicateItem, admin, {
      itemId: item.id,
      title: { nl: 'Kopie van Brood' },
    });
    expect(copy.item.id).not.toBe(item.id);
    expect(copy.item.slug).toBe('kopie-van-brood');
    expect(copy.item.title).toEqual({ nl: 'Kopie van Brood', en: 'Bread' });
    expect(copy.item.publication.map((p) => p.status)).toEqual(['draft', 'draft']);
  });

  it('leaves corrections behind and refuses an unknown item', async () => {
    const { invoker, admin } = setup();
    const { item } = await invoker.run(useCases.createItem, admin, { document: article });
    const copy = await invoker.run(useCases.duplicateItem, admin, { itemId: item.id });
    expect(copy.revision.document.type === 'article' && copy.revision.document.corrections).toEqual(
      []
    );
    expect(copy.item.slug).not.toBe(item.slug);
    await expect(
      invoker.run(useCases.duplicateItem, admin, {
        itemId: '00000000-0000-4000-8000-0000000000ff',
      })
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('content items', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let admin: Principal;
  const writer = (): Principal =>
    principal({
      actor: { kind: 'api-key', keyId: 'writer' },
      capabilities: ['content:read', 'content:write'],
    });
  const visitor = () => anonymousPrincipal(TENANT, ['content:read', 'forms:read']);

  beforeEach(() => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
    invoker = new Invoker(buildRegistry(), uow);
    admin = systemPrincipal(TENANT, 'test');
  });

  const create = (
    document: z.input<typeof useCases.createItem.input>['document'] = pageDoc(),
    slug = 'about',
    p = admin
  ) => invoker.run(useCases.createItem, p, { slug, document });

  it('creates a draft with a first revision attributed to the actor, and assigns block ids', async () => {
    const { item, revision } = await create({
      ...pageDoc(),
      blocks: [{ type: 'heading', version: 1, props: { text: { nl: 'Kop' } } }],
    } as never);
    expect(item.publication.map((s) => [s.locale, s.status])).toEqual([
      ['nl', 'draft'],
      ['en', 'draft'],
    ]);
    expect(item.latestRevisionId).toBe(revision.id);
    expect(revision.actor).toEqual(admin.actor);
    expect(revision.document.blocks[0]!.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses reserved and duplicate slugs per type, but pages and articles have their own space', async () => {
    await expect(create(pageDoc(), 'admin')).rejects.toMatchObject({ code: 'invalid_input' });
    await create();
    await expect(create()).rejects.toMatchObject({ code: 'conflict' });
    const article = { ...pageDoc(), type: 'article' as const };
    await expect(create(article as never)).resolves.toBeDefined();
  });

  it('derives a free slug from the default-locale title when none is given', async () => {
    const titled = (nl: string, type: 'page' | 'article' = 'page') =>
      ({ ...pageDoc(), type, title: { nl } }) as never;
    const slugOf = async (doc: never) =>
      (await invoker.run(useCases.createItem, admin, { document: doc })).item.slug;
    expect(await slugOf(titled('Café & Crème: één!'))).toBe('cafe-creme-een');
    expect(await slugOf(titled('Café & Crème: één!'))).toBe('cafe-creme-een-2');
    expect(await slugOf(titled('Café & Crème: één!', 'article'))).toBe('cafe-creme-een');
    expect(await slugOf(titled('Admin'))).toBe('admin-2');
    expect(await slugOf(titled('!!!'))).toBe('page');
  });

  describe('changing the slug (#66 PR 6b)', () => {
    const rename = (itemId: string, slug: string, p: Principal = admin) =>
      invoker.run(useCases.updateSlug, p, { itemId, slug });

    it('moves a never-published item without a new revision, and a reader with write may do it', async () => {
      const { item, revision } = await create(pageDoc(), 'about', writer());
      clock.advance(1000);
      const moved = await rename(item.id, 'wie-we-zijn', writer());
      expect(moved.slug).toBe('wie-we-zijn');
      expect(moved.latestRevisionId).toBe(revision.id);
      expect(moved.updatedAt).not.toBe(item.updatedAt);
      const { items } = await invoker.run(useCases.listItems, admin, { slug: 'about' });
      expect(items).toEqual([]);
      // The same slug again changes nothing and is no conflict with itself.
      expect((await rename(item.id, 'wie-we-zijn')).updatedAt).toBe(moved.updatedAt);
    });

    it('refuses a taken, reserved or malformed slug with the issue the form shows', async () => {
      const { item } = await create();
      await create(pageDoc(), 'taken');
      await create({ ...pageDoc(), type: 'article' } as never, 'article-only');
      await expect(rename(item.id, 'taken')).rejects.toMatchObject({
        code: 'conflict',
        issues: [{ path: 'slug', message: 'content.slug.taken' }],
      });
      await expect(rename(item.id, 'admin')).rejects.toMatchObject({
        code: 'invalid_input',
        issues: [{ path: 'slug', message: 'content.slug.reserved' }],
      });
      await expect(rename(item.id, 'Met Spatie')).rejects.toMatchObject({
        code: 'invalid_input',
        issues: [{ path: 'slug', message: 'content.slug.invalid' }],
      });
      // Pages and articles have their own space.
      expect((await rename(item.id, 'article-only')).slug).toBe('article-only');
    });

    it('needs content:write and a known item of the tenant', async () => {
      const { item } = await create();
      const reader = principal({ capabilities: ['content:read'] });
      await expect(rename(item.id, 'elders', reader)).rejects.toMatchObject({ code: 'forbidden' });
      await expect(rename(OTHER, 'elders')).rejects.toMatchObject({ code: 'not_found' });
    });
  });

  it('saves on the latest revision only: a stale base is a typed conflict with no write', async () => {
    const { item, revision } = await create();
    const first = await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: pageDoc('About us.'),
    });
    await expect(
      invoker.run(useCases.updateItem, admin, {
        itemId: item.id,
        baseRevisionId: revision.id,
        document: pageDoc('Lost update.'),
      })
    ).rejects.toMatchObject({ code: 'conflict' });
    const { revisions } = await invoker.run(useCases.listRevisions, admin, { itemId: item.id });
    expect(revisions.map((r) => r.id)).toEqual([first.revision.id, revision.id]);
  });

  it('keeps old revisions as they were', async () => {
    const { item, revision } = await create();
    await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: pageDoc('Changed.'),
    });
    const old = await invoker.run(useCases.getItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
    });
    expect(old.revision).toEqual(revision);
  });

  it('never changes the type, and keeps a published locale in the document', async () => {
    const { item, revision } = await create(pageDoc('Hello.'));
    await expect(
      invoker.run(useCases.updateItem, admin, {
        itemId: item.id,
        baseRevisionId: revision.id,
        document: { ...pageDoc(), type: 'article' } as never,
      })
    ).rejects.toMatchObject({ code: 'invalid_input' });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'en',
    });
    await expect(
      invoker.run(useCases.updateItem, admin, {
        itemId: item.id,
        baseRevisionId: revision.id,
        document: { ...pageDoc(), locales: ['nl'], title: { nl: 'x' } },
      })
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  describe('publication per locale (ADR 018 rules 3 and 9)', () => {
    it('publishing nl keeps the en draft hidden; a later save changes nothing live', async () => {
      const { item, revision } = await create(pageDoc('ENGLISH DRAFT'));
      const live = await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
      expect(live.publication.find((s) => s.locale === 'en')!.status).toBe('draft');

      const page = await invoker.run(useCases.getPublished, visitor(), {
        type: 'page',
        slug: 'about',
      });
      expect(page.locale).toBe('nl');
      expect(page.locales).toEqual(['nl']);
      expect(JSON.stringify(page)).not.toContain('ENGLISH DRAFT');
      await expect(
        invoker.run(useCases.getPublished, visitor(), { type: 'page', slug: 'about', locale: 'en' })
      ).rejects.toMatchObject({ code: 'not_found' });

      const saved = await invoker.run(useCases.updateItem, admin, {
        itemId: item.id,
        baseRevisionId: revision.id,
        document: { ...pageDoc('x'), title: { nl: 'Nieuwe titel', en: 'x' } },
      });
      const nl = saved.item.publication.find((s) => s.locale === 'nl')!;
      expect(nl.publishedRevisionId).toBe(revision.id);
      expect(nl.hasUnpublishedChanges).toBe(true);
      expect((await invoker.run(useCases.getPublished, visitor(), PAGE_ABOUT)).title).toBe(
        'Over ons'
      );
    });

    it('publishing an older revision keeps the newer draft; publishing it again changes nothing', async () => {
      const { item, revision } = await create();
      const later = await invoker.run(useCases.updateItem, admin, {
        itemId: item.id,
        baseRevisionId: revision.id,
        document: pageDoc('x'),
      });
      const target = { itemId: item.id, revisionId: revision.id, locale: 'nl' };
      const once = await invoker.run(useCases.publishItem, admin, target);
      clock.advance(60_000);
      const twice = await invoker.run(useCases.publishItem, admin, target);
      expect(twice).toEqual(once);
      expect(twice.latestRevisionId).toBe(later.revision.id);
    });

    it('keeps a first publication from elsewhere as both dates, and refuses one in the future', async () => {
      const { item, revision } = await create();
      const target = { itemId: item.id, revisionId: revision.id, locale: 'nl' };
      const live = await invoker.run(useCases.publishItem, admin, {
        ...target,
        firstPublishedAt: '2023-05-04T09:00:00Z',
      });
      const nl = live.publication.find((s) => s.locale === 'nl')!;
      expect([nl.publishedAt, nl.firstPublishedAt]).toEqual([
        '2023-05-04T09:00:00.000Z',
        '2023-05-04T09:00:00.000Z',
      ]);
      expect((await invoker.run(useCases.getPublished, visitor(), PAGE_ABOUT)).publishedAt).toBe(
        '2023-05-04T09:00:00.000Z'
      );
      await expect(
        invoker.run(useCases.publishItem, admin, {
          ...target,
          firstPublishedAt: new Date(clock.now().getTime() + 60_000).toISOString(),
        })
      ).rejects.toMatchObject({ code: 'invalid_input' });
    });

    it('unpublish takes one locale offline and marks it unpublished, not draft', async () => {
      const { item, revision } = await create(pageDoc('Hello.'));
      for (const locale of ['nl', 'en'])
        await invoker.run(useCases.publishItem, admin, {
          itemId: item.id,
          revisionId: revision.id,
          locale,
        });
      const after = await invoker.run(useCases.unpublishItem, admin, {
        itemId: item.id,
        locale: 'nl',
      });
      expect(after.publication.map((s) => [s.locale, s.status])).toEqual([
        ['nl', 'unpublished'],
        ['en', 'published'],
      ]);
      expect((await invoker.run(useCases.getPublished, visitor(), PAGE_ABOUT)).locale).toBe('en');
    });

    it("refuses an incomplete locale, another item's revision and a locale the item lacks", async () => {
      const a = await create();
      const b = await create(pageDoc(), 'other');
      await expect(
        invoker.run(useCases.publishItem, admin, {
          itemId: a.item.id,
          revisionId: a.revision.id,
          locale: 'en',
        })
      ).rejects.toMatchObject({ code: 'invalid_input' });
      await expect(
        invoker.run(useCases.publishItem, admin, {
          itemId: a.item.id,
          revisionId: b.revision.id,
          locale: 'nl',
        })
      ).rejects.toMatchObject({ code: 'not_found' });
      await expect(
        invoker.run(useCases.publishItem, admin, {
          itemId: a.item.id,
          revisionId: a.revision.id,
          locale: 'de',
        })
      ).rejects.toMatchObject({ code: 'invalid_input' });
    });

    it('writing does not grant publishing', async () => {
      const { item, revision } = await create(pageDoc(), 'about', writer());
      await expect(
        invoker.run(useCases.publishItem, writer(), {
          itemId: item.id,
          revisionId: revision.id,
          locale: 'nl',
        })
      ).rejects.toMatchObject({ code: 'forbidden' });
    });

    it('serves a restricted item without its body, and finds an article only as an article', async () => {
      const restricted = {
        ...pageDoc(),
        access: { level: 'members' as const, teaser: { blocks: 0 } },
      };
      const r = await create(restricted, 'members');
      await invoker.run(useCases.publishItem, admin, {
        itemId: r.item.id,
        revisionId: r.revision.id,
        locale: 'nl',
      });
      // The projections themselves are access/projection.test.ts.
      await expect(
        invoker.run(useCases.getPublished, visitor(), { type: 'page', slug: 'members' })
      ).resolves.toMatchObject({ access: 'members', gate: { prompt: 'signin' }, blocks: [] });

      const author = await invoker.run(useCases.createPerson, admin, {
        slug: 'sam',
        name: 'Sam',
        email: 'sam@example.org',
      });
      const a = await create(
        { ...pageDoc(), type: 'article', authorIds: [author.id] } as never,
        'story'
      );
      await invoker.run(useCases.publishItem, admin, {
        itemId: a.item.id,
        revisionId: a.revision.id,
        locale: 'nl',
      });
      await expect(
        invoker.run(useCases.getPublished, visitor(), { type: 'page', slug: 'story' })
      ).rejects.toMatchObject({
        code: 'not_found',
      });
      const story = await invoker.run(useCases.getPublished, visitor(), {
        type: 'article',
        slug: 'story',
      });
      expect(story.type).toBe('article');
      expect(story.authors).toEqual([
        { id: author.id, slug: 'sam', name: 'Sam', pageEnabled: true },
      ]);
      // The author's e-mail address is internal (model.ts) and never part of the projection.
      expect(JSON.stringify(story)).not.toContain('sam@example.org');
    });

    it('serves nothing when nothing is published, and never falls back to the latest draft', async () => {
      await create();
      await expect(invoker.run(useCases.getPublished, visitor(), PAGE_ABOUT)).rejects.toMatchObject(
        {
          code: 'not_found',
        }
      );
    });
  });

  describe('the public projection (brief #8c § 7)', () => {
    it('defaults to the default locale when published, else the first published one', async () => {
      const { item, revision } = await create(pageDoc('In English.'));
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'en',
      });
      expect((await invoker.run(useCases.getPublished, visitor(), PAGE_ABOUT)).locale).toBe('en');
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
      const page = await invoker.run(useCases.getPublished, visitor(), PAGE_ABOUT);
      expect([page.locale, page.locales]).toEqual(['nl', ['nl', 'en']]);
      expect(page.revisionId).toBe(revision.id);
      expect(page.updatedAt).toBe(revision.createdAt);
      // A page carries none of the article fields.
      expect(Object.keys(page)).not.toContain('authors');
    });

    it('projects an article: lead, corrections, authors and section in the asked locale only', async () => {
      const author = await invoker.run(useCases.createPerson, admin, {
        slug: 'sam',
        name: 'Sam',
        email: 'sam@example.org',
      });
      const section = await invoker.run(useCases.createSection, admin, {
        slug: 'stad',
        title: { nl: 'Stad', en: 'City' },
      });
      const { item, revision } = await create(
        {
          ...pageDoc('In English.'),
          type: 'article',
          lead: { nl: 'Kort gezegd.', en: 'EN-LEAD' },
          authorIds: [author.id],
          sectionIds: [section.id],
          corrections: [{ date: '2026-10-01', text: { nl: 'Datum hersteld.', en: 'EN-FIX' } }],
        } as never,
        'story'
      );
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
      const story = await invoker.run(useCases.getPublished, visitor(), {
        type: 'article',
        slug: 'story',
        locale: 'nl',
      });
      expect(story).toMatchObject({
        lead: 'Kort gezegd.',
        corrections: [{ date: '2026-10-01', text: 'Datum hersteld.' }],
        authors: [{ id: author.id, slug: 'sam', name: 'Sam', pageEnabled: true }],
        section: { slug: 'stad', name: 'Stad' },
      });
      expect(JSON.stringify(story)).not.toMatch(/EN-LEAD|EN-FIX|In English|sam@example/);
    });
  });

  describe('the inheritance chain in the projection (#86)', () => {
    it('gives a page its lead and hero, and derives the rest in the asked locale only', async () => {
      const { item, revision } = await create({
        ...pageDoc('In English.'),
        lead: { nl: 'Inleiding.', en: 'EN-LEAD' },
        featured: { description: { en: 'EN-FEATURED' } },
      } as never);
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
      const page = await invoker.run(useCases.getPublished, visitor(), PAGE_ABOUT);
      expect(page).toMatchObject({
        lead: 'Inleiding.',
        heroImageId: null,
        effective: {
          images: { hero: { mediaId: null, source: null } },
          summary: { text: 'Inleiding.', source: 'lead' },
          seoDescription: { text: 'Inleiding.', source: 'lead' },
        },
      });
      expect(JSON.stringify(page)).not.toMatch(/EN-LEAD|EN-FEATURED/);
      const got = await invoker.run(useCases.getItem, admin, { itemId: item.id });
      expect(got.effective['en']!.summary).toEqual({ text: 'EN-FEATURED', source: 'featured' });
    });
  });

  describe('contentPath (brief #8c § 8)', () => {
    it('prefixes every locale but the default and puts articles under /articles', () => {
      const page = { type: 'page' as const, slug: 'about' };
      const article = { type: 'article' as const, slug: 'story' };
      const index = { type: 'page' as const, slug: 'index' };
      expect(contentPath(page, 'nl', 'nl')).toBe('/about');
      expect(contentPath(page, 'en', 'nl')).toBe('/en/about');
      expect(contentPath(article, 'nl', 'nl')).toBe('/articles/story');
      expect(contentPath(article, 'en', 'nl')).toBe('/en/articles/story');
      expect(contentPath(index, 'nl', 'nl')).toBe('/');
      expect(contentPath(index, 'en', 'nl')).toBe('/en');
      // An article may be called `index`: it is not the homepage.
      expect(contentPath({ type: 'article', slug: 'index' }, 'nl', 'nl')).toBe('/articles/index');
    });
  });

  describe('references (ADR 004 rule 6)', () => {
    it('refuses forms, items, authors and sections the tenant does not have', async () => {
      await uow.run(systemPrincipal(OTHER, 't'), (ctx) => ctx.forms.insert(probeForm(FORM)));
      const foreignAuthor = await invoker.run(useCases.createPerson, systemPrincipal(OTHER, 't'), {
        slug: 'x',
        name: 'X',
      });
      const withForm = {
        ...pageDoc(),
        blocks: [
          { id: 'f', type: 'signup-form' as const, version: 1 as const, props: { formId: FORM } },
        ],
      };
      await expect(create(withForm)).rejects.toMatchObject({ code: 'invalid_input' });

      const link = {
        ...pageDoc(),
        blocks: [
          {
            id: 'p',
            type: 'rich-text' as const,
            version: 1 as const,
            props: {
              content: {
                nl: {
                  type: 'doc' as const,
                  content: [
                    {
                      type: 'paragraph' as const,
                      content: [
                        {
                          type: 'text' as const,
                          text: 'x',
                          marks: [
                            {
                              type: 'link' as const,
                              attrs: { itemId: '01900000-0000-7000-8000-0000000000ff' },
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
        ],
      };
      await expect(create(link)).rejects.toMatchObject({ code: 'invalid_input' });

      const article = { ...pageDoc(), type: 'article' as const, authorIds: [foreignAuthor.id] };
      const error = await create(article as never).catch((e) => e);
      expect(error).toMatchObject({ code: 'invalid_input' });
      expect(JSON.stringify(error.issues)).not.toContain('X');

      const foreignSection = await invoker.run(
        useCases.createSection,
        systemPrincipal(OTHER, 't'),
        { slug: 'x', title: { nl: 'Elders' } }
      );
      const sectioned = { ...pageDoc(), type: 'article' as const, sectionIds: [foreignSection.id] };
      const sectionError = await create(sectioned as never).catch((e) => e);
      expect(sectionError).toMatchObject({
        code: 'invalid_input',
        issues: [{ path: 'sectionIds.0', message: 'content.reference.section-unknown' }],
      });
      expect(JSON.stringify(sectionError.issues)).not.toContain('Elders');
      // At most five, each once; and the field a client knew before the list is refused.
      const ids = Array.from({ length: 6 }, (_, i) => `01900000-0000-7000-8000-00000000000${i}`);
      for (const over of [
        { sectionIds: ids },
        { sectionIds: [ids[0], ids[0]] },
        { sectionId: null },
      ])
        await expect(
          create({ ...pageDoc(), type: 'article', ...over } as never)
        ).rejects.toMatchObject({ code: 'invalid_input' });
    });

    it('publishes an article without an author (ADR 012 rule 2, amended 2026-10-28)', async () => {
      const { item, revision } = await create({ ...pageDoc(), type: 'article' } as never, 'story');
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
      const after = await invoker.run(useCases.getItem, admin, { itemId: item.id });
      expect(after.item.publication.find((s) => s.locale === 'nl')?.status).toBe('published');
    });
  });

  describe('editorial queries', () => {
    it("isolates tenants: another tenant's item id is not found", async () => {
      const { item } = await create();
      await expect(
        invoker.run(useCases.getItem, systemPrincipal(OTHER, 't'), { itemId: item.id })
      ).rejects.toMatchObject({ code: 'not_found' });
    });

    it('pages lists newest first and filters by type and slug', async () => {
      const ids: string[] = [];
      for (const slug of ['a', 'b', 'c']) ids.push((await create(pageDoc(), slug)).item.id);
      const first = await invoker.run(useCases.listItems, admin, { limit: 2 });
      expect(first.items.map((i) => i.id)).toEqual([ids[2], ids[1]]);
      const second = await invoker.run(useCases.listItems, admin, { limit: 2, after: first.next! });
      expect(second).toEqual({
        items: [expect.objectContaining({ id: ids[0] })],
        next: null,
        total: 3,
      });
      expect((await invoker.run(useCases.listItems, admin, { slug: 'b' })).items).toHaveLength(1);
      expect(
        (await invoker.run(useCases.listItems, admin, { type: 'article' })).items
      ).toHaveLength(0);
    });

    it('finds a translation across every batch of the walk, and counts all it found', async () => {
      // One more than a batch holds (MAX_PAGE_SIZE), each behind in English.
      for (let n = 0; n <= 100; n++) await create(pageDoc(), `stuk-${n}`);
      const asked = { translation: { state: 'behind' as const, locales: ['en'] }, limit: 60 };
      const first = await invoker.run(useCases.listItems, admin, asked);
      expect(first.total).toBe(101);
      expect(first.items).toHaveLength(60);
      const second = await invoker.run(useCases.listItems, admin, { ...asked, after: first.next! });
      expect(second.items).toHaveLength(41);
      expect(second.next).toBeNull();
    });

    it('searches, narrows by the state of one locale, orders and counts every match', async () => {
      const make = async (slug: string, nl: string, en?: string) => {
        clock.advance(1000);
        return (await create({ ...pageDoc(), title: { nl, ...(en ? { en } : {}) } }, slug)).item;
      };
      const een = await make('eendag', 'Één dag', 'One day');
      await make('zomer', 'Zomerkamp');
      await make('appel', 'appeltaart');
      // Live in Dutch, then saved again: published with changes, and the last one saved.
      await invoker.run(useCases.publishItem, admin, {
        itemId: een.id,
        revisionId: een.latestRevisionId,
        locale: 'nl',
      });
      clock.advance(1000);
      await invoker.run(useCases.updateItem, admin, {
        itemId: een.id,
        baseRevisionId: een.latestRevisionId,
        document: { ...pageDoc(), title: { nl: 'Één dag', en: 'One day' } },
      });
      const list = async (input: z.input<typeof useCases.listItems.input>) => {
        const page = await invoker.run(useCases.listItems, admin, input);
        return { slugs: page.items.map((i) => i.slug), next: page.next, total: page.total };
      };
      const slugs = async (input: z.input<typeof useCases.listItems.input>) =>
        (await list(input)).slugs;

      expect(await slugs({})).toEqual(['appel', 'zomer', 'eendag']);
      expect(await slugs({ sort: 'created', direction: 'asc' })).toEqual([
        'eendag',
        'zomer',
        'appel',
      ]);
      expect(await slugs({ sort: 'updated' })).toEqual(['eendag', 'appel', 'zomer']);
      // The root collation: the accent and the capital do not move a title out of its letter.
      expect(await slugs({ sort: 'title' })).toEqual(['appel', 'eendag', 'zomer']);
      expect(await slugs({ sort: 'title', direction: 'desc' })).toEqual([
        'zomer',
        'eendag',
        'appel',
      ]);

      expect(await slugs({ q: 'ONE' })).toEqual(['eendag']);
      expect(await slugs({ q: 'Zomer' })).toEqual(['zomer']);
      expect(await slugs({ q: 'geen' })).toEqual([]);
      // Postgres refuses a NUL in a parameter: invalid input here, never a 500 from the adapter.
      await expect(list({ q: 'a\0b' })).rejects.toMatchObject({ code: 'invalid_input' });
      expect(await slugs({ status: 'published' })).toEqual(['eendag']);
      expect(await slugs({ status: 'draft' })).toEqual(['appel', 'zomer']);
      expect(await slugs({ status: 'draft', locale: 'en' })).toEqual(['appel', 'zomer', 'eendag']);
      expect(await slugs({ hasUnpublishedChanges: true })).toEqual(['eendag']);
      expect(await slugs({ hasUnpublishedChanges: false })).toEqual(['appel', 'zomer']);
      // A locale the items do not have is a state none of them is in.
      expect(await slugs({ status: 'draft', locale: 'de' })).toEqual([]);

      const first = await list({ sort: 'title', limit: 2 });
      expect(first).toEqual({ slugs: ['appel', 'eendag'], next: een.id, total: 3 });
      expect(await list({ sort: 'title', limit: 2, after: first.next! })).toEqual({
        slugs: ['zomer'],
        next: null,
        total: 3,
      });
      expect(await list({ sort: 'title', limit: 2, offset: 2 })).toEqual({
        slugs: ['zomer'],
        next: null,
        total: 3,
      });
      expect(await list({ q: 'a', limit: 1 })).toMatchObject({ slugs: ['appel'], total: 3 });
    });

    it('diffs two revisions by block id, deterministically', async () => {
      const { item, revision } = await create();
      const moved = {
        ...pageDoc(),
        blocks: [
          {
            id: 'top',
            type: 'heading' as const,
            version: 1 as const,
            props: { text: { nl: 'Nieuw' } },
          },
          { ...pageDoc().blocks[0]!, props: { content: { nl: text('Wie wij zijn.') } } },
        ],
      };
      const next = await invoker.run(useCases.updateItem, admin, {
        itemId: item.id,
        baseRevisionId: revision.id,
        document: moved,
      });
      const { changes } = await invoker.run(useCases.diffRevisions, admin, {
        itemId: item.id,
        fromRevisionId: revision.id,
        toRevisionId: next.revision.id,
      });
      expect(changes.map((c) => c.path)).toEqual([
        'blocks[id=top]',
        'blocks[id=intro].props.content.nl.content[0].content[0].text',
      ]);
      expect(changes[1]).toMatchObject({ before: 'Wie we zijn.', after: 'Wie wij zijn.' });
    });
  });

  describe('authors, sections and patterns', () => {
    it('keeps slugs unique per entity and fixed on update', async () => {
      const a = await invoker.run(useCases.createPerson, admin, { slug: 'sam', name: 'Sam' });
      await expect(
        invoker.run(useCases.createPerson, admin, { slug: 'sam', name: 'Other Sam' })
      ).rejects.toMatchObject({ code: 'conflict' });
      await invoker.run(useCases.createSection, admin, { slug: 'sam', title: { nl: 'Sam' } });
      const updated = await invoker.run(useCases.updatePerson, admin, {
        personId: a.id,
        baseUpdatedAt: a.updatedAt,
        name: 'Sam V.',
      });
      expect(updated).toMatchObject({ slug: 'sam', name: 'Sam V.', createdAt: a.createdAt });
    });

    it('refuses an author or section update on an older updatedAt with conflict (ADR 027)', async () => {
      // The clock does not move in this suite: the stamp still moves forward on every write.
      const a = await invoker.run(useCases.createPerson, admin, { slug: 'sam', name: 'Sam' });
      const s = await invoker.run(useCases.createSection, admin, {
        slug: 'politiek',
        title: { nl: 'Politiek' },
      });
      const theirs = await invoker.run(useCases.updatePerson, admin, {
        personId: a.id,
        baseUpdatedAt: a.updatedAt,
        name: 'Sam de Vries',
      });
      expect(Date.parse(theirs.updatedAt)).toBeGreaterThan(Date.parse(a.updatedAt));
      await expect(
        invoker.run(useCases.updatePerson, admin, {
          personId: a.id,
          baseUpdatedAt: a.updatedAt,
          name: 'Sam V.',
        })
      ).rejects.toMatchObject({
        code: 'conflict',
        issues: [
          {
            path: 'baseUpdatedAt',
            message: 'content.entity.conflict',
            params: { updatedAt: theirs.updatedAt },
          },
        ],
      });
      expect(await invoker.run(useCases.getPerson, admin, { personId: a.id })).toEqual(theirs);
      const section = await invoker.run(useCases.updateSection, admin, {
        sectionId: s.id,
        baseUpdatedAt: s.updatedAt,
        title: { nl: 'Binnenland' },
      });
      await expect(
        invoker.run(useCases.updateSection, admin, {
          sectionId: s.id,
          baseUpdatedAt: s.updatedAt,
          title: { nl: 'Buitenland' },
        })
      ).rejects.toMatchObject({
        code: 'conflict',
        issues: [{ path: 'baseUpdatedAt', params: { updatedAt: section.updatedAt } }],
      });
      // The same instant written another way is the same base.
      const again = await invoker.run(useCases.updateSection, admin, {
        sectionId: s.id,
        baseUpdatedAt: section.updatedAt.replace('.000Z', 'Z').replace(/(\.\d+)?Z$/, '$1+00:00'),
        title: { nl: 'Buitenland' },
      });
      expect(again.title).toEqual({ nl: 'Buitenland' });
    });

    it('applies a pattern as a copy with its own block ids', async () => {
      const pattern = await invoker.run(useCases.createPattern, admin, {
        name: { nl: 'Interview' },
        intendedType: 'page',
        blocks: [{ type: 'heading', version: 1, props: { text: { nl: 'Vraag' } } }],
      });
      const { revision } = await invoker.run(useCases.createItem, admin, {
        slug: 'interview',
        patternId: pattern.id,
        document: { ...pageDoc(), blocks: [] },
      });
      expect(revision.document.blocks).toHaveLength(1);
      expect(revision.document.blocks[0]!.id).not.toBe(pattern.blocks[0]!.id);
      await expect(
        invoker.run(useCases.createItem, admin, {
          slug: 'both',
          patternId: pattern.id,
          document: pageDoc(),
        })
      ).rejects.toMatchObject({ code: 'invalid_input' });
    });
  });
});

describe('an event is a page with the event profile (ADR 022 rule 3)', () => {
  const setup = () => {
    const uow = new MemoryUnitOfWork({ clock: new FakeClock() });
    const invoker = new Invoker(buildRegistry(), uow);
    const admin = principal({
      capabilities: ['content:read', 'content:write', 'content:publish'],
    });
    return { invoker, admin };
  };
  const event = {
    type: 'page' as const,
    profile: 'event' as const,
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: 'Buurtavond', en: 'Neighbourhood evening' },
    blocks: [],
    event: {
      startsAt: '2026-12-05T20:00',
      endsAt: '2026-12-05T22:00',
      location: { nl: 'Buurthuis, Kerkstraat 1', en: 'Community centre, Kerkstraat 1' },
      onlineUrl: 'https://example.org/live',
    },
  };

  it('keeps the profile from creation on: sent back as read, any other value refused', async () => {
    const { invoker, admin } = setup();
    const { item, revision } = await invoker.run(useCases.createItem, admin, { document: event });
    expect(item.profile).toBe('event');
    const saved = await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: { ...event, event: { ...event.event, startsAt: '2026-12-05T19:30' } },
    });
    expect(saved.revision?.document).toMatchObject({ event: { startsAt: '2026-12-05T19:30' } });
    const { profile: _profile, event: _event, ...plain } = event;
    await expect(
      invoker.run(useCases.updateItem, admin, {
        itemId: item.id,
        baseRevisionId: saved.revision!.id,
        document: plain,
      })
    ).rejects.toMatchObject({ issues: [{ message: 'content.profile.immutable' }] });
    const page = await invoker.run(useCases.createItem, admin, { slug: 'gewoon', document: plain });
    expect(page.item.profile).toBeNull();
    await expect(
      invoker.run(useCases.updateItem, admin, {
        itemId: page.item.id,
        baseRevisionId: page.revision.id,
        document: { ...plain, profile: 'event' },
      })
    ).rejects.toMatchObject({ issues: [{ message: 'content.profile.immutable' }] });
  });

  it('lists a site’s events apart from its other pages, and a copy stays an event', async () => {
    const { invoker, admin } = setup();
    const { item } = await invoker.run(useCases.createItem, admin, { document: event });
    const { profile: _profile, event: _event, ...plain } = event;
    await invoker.run(useCases.createItem, admin, { slug: 'over-ons', document: plain });
    const copy = await invoker.run(useCases.duplicateItem, admin, { itemId: item.id });
    const listed = await invoker.run(useCases.listItems, admin, { profile: 'event' });
    expect(listed.items.map((i) => i.id).sort()).toEqual([item.id, copy.item.id].sort());
    expect(listed.items.every((i) => i.profile === 'event')).toBe(true);
    expect((await invoker.run(useCases.listItems, admin, { type: 'page' })).total).toBe(3);
  });

  it('serves when and where in the published locale only, with the site’s time zone', async () => {
    const { invoker, admin } = setup();
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: 'buurtavond',
      document: event,
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'en',
    });
    const published = await invoker.run(useCases.getPublished, admin, {
      type: 'page',
      slug: 'buurtavond',
    });
    expect(published.event).toEqual({
      startsAt: '2026-12-05T20:00',
      endsAt: '2026-12-05T22:00',
      location: 'Community centre, Kerkstraat 1',
      onlineUrl: 'https://example.org/live',
      timeZone: expect.any(String),
    });
    const { profile: _profile, event: _event, ...plain } = event;
    const page = await invoker.run(useCases.createItem, admin, { slug: 'over', document: plain });
    await invoker.run(useCases.publishItem, admin, {
      itemId: page.item.id,
      revisionId: page.revision.id,
      locale: 'nl',
    });
    const ordinary = await invoker.run(useCases.getPublished, admin, {
      type: 'page',
      slug: 'over',
    });
    expect(ordinary).not.toHaveProperty('event');
  });

  it('refuses to publish an event without a start', async () => {
    const { invoker, admin } = setup();
    const { event: _event, ...undated } = event;
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      document: undated,
    });
    await expect(
      invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      })
    ).rejects.toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({ message: 'content.publish.event-start-required' }),
      ]),
    });
  });
});

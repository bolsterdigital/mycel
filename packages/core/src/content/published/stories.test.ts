// A newsletter edition and its pieces in memory (ADR 042 rules 1 and 2): the article profile
// `edition` is fixed to articles and publishes only with a list and a subject; every list of the
// site leaves an edition out unless it asks for editions; a `stories` block reads a piece of the
// site from its published revision when the host is read, drops one that is not published, and
// takes an image only from the tenant's own library. The adapter's twin is
// packages/db/src/editions.test.ts; the rendered cards are the block conformance suites.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { EXAMPLE_PNG } from '../../media/service.js';
import { anonymousPrincipal, systemPrincipal } from '../../principal.js';
import {
  EMAIL_SITE,
  expectedNewsletterArchive,
  observeNewsletterArchive,
  memoryEmailRenderer,
  FakeClock,
  MemoryBlobStore,
  MemoryUnitOfWork,
  TENANT,
  pageDocument,
} from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import type { EmailDocument } from '../../mailing/email.js';

const HOUR = 60 * 60 * 1000;
const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const admin = systemPrincipal(TENANT, 'test');
const visitor = anonymousPrincipal(TENANT, ['content:read']);
const DELIVERY = { email: { listId: 'nieuwsbrief', subject: { nl: 'Editie', en: 'Edition' } } };

describe('newsletter editions and their pieces (ADR 042)', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let mails: EmailDocument[];

  beforeEach(() => {
    clock = new FakeClock();
    mails = [];
    uow = new MemoryUnitOfWork({
      clock,
      blobs: new MemoryBlobStore(clock),
      emailRenderer: { render: (e) => (mails.push(e), { html: '', text: '' }) },
    });
    invoker = new Invoker(buildRegistry(), uow);
  });

  const create = (slug: string, over: Record<string, unknown> = {}) =>
    invoker.run(useCases.createItem, admin, {
      slug,
      document: pageDocument({ type: 'article', ...over }) as never,
    });
  const publish = async (itemId: string, revisionId: string) => {
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, admin, { itemId, revisionId, locale });
  };
  /** An article or edition published in nl and en, an hour after the one before. */
  async function published(slug: string, over: Record<string, unknown> = {}) {
    clock.advance(HOUR);
    const { item, revision } = await create(slug, over);
    await publish(item.id, revision.id);
    return item.id;
  }
  const stories = (entries: object[]) => [
    { type: 'stories', version: 1, props: { stories: entries } },
  ];
  const listed = async (source: 'article' | 'edition') =>
    (
      await invoker.run(useCases.getOverview, visitor, {
        props: { source, limit: '12' } as never,
        locale: 'nl',
      })
    ).entries.map((e) => e.slug);

  it('reserves list archive addresses, serves and links web editions', async () => {
    const archiveUow = new MemoryUnitOfWork({ clock, emailRenderer: memoryEmailRenderer });
    const archiveInvoker = new Invoker(buildRegistry(), archiveUow);
    expect(await observeNewsletterArchive(archiveInvoker, archiveUow, admin)).toEqual(
      expectedNewsletterArchive
    );
  });

  it('refuses an archive address that would shadow a specialised public route', async () => {
    await expect(
      invoker.run(useCases.createForm, admin, {
        kind: 'signup',
        list: 'news',
        archiveAddresses: { nl: 'people' },
      })
    ).rejects.toMatchObject({ code: 'invalid_input' });
    expect((await invoker.run(useCases.listForms, admin, {})).forms).toEqual([]);
  });

  it('fixes the profile to articles and publishes an edition only with a list and a subject', async () => {
    await expect(create('event-article', { profile: 'event' })).rejects.toMatchObject({
      code: 'invalid_input',
    });
    await expect(
      invoker.run(useCases.createItem, admin, {
        slug: 'edition-page',
        document: pageDocument({ profile: 'edition' }) as never,
      })
    ).rejects.toMatchObject({ code: 'invalid_input' });
    const { item, revision } = await create('editie', { profile: 'edition' });
    expect(item.profile).toBe('edition');
    await expect(
      invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      })
    ).rejects.toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({ message: 'content.publish.edition-delivery-required' }),
      ]),
    });
    await published('editie-2', { profile: 'edition', delivery: DELIVERY });
  });

  it('leaves an edition out of the article lists and lists it where editions are asked for', async () => {
    const section = (
      await invoker.run(useCases.createSection, admin, { slug: 'stad', title: { nl: 'Stad' } })
    ).id;
    await published('gewoon', { sectionIds: [section] });
    await published('editie', { profile: 'edition', delivery: DELIVERY, sectionIds: [section] });
    expect(await listed('article')).toEqual(['gewoon']);
    expect(await listed('edition')).toEqual(['editie']);
    const feed = await invoker.run(useCases.getFeed, visitor, { locale: 'nl' });
    expect(feed.entries.map((e) => e.slug)).toEqual(['gewoon']);
    const archive = await invoker.run(useCases.getFeed, visitor, { locale: 'nl', section: 'stad' });
    expect(archive.entries.map((e) => e.slug)).toEqual(['gewoon']);
  });

  it('reads a piece of the site when the host is read and drops one that is not published', async () => {
    const piece = await published('stuk', {
      title: { nl: 'Het stuk', en: 'The piece' },
      lead: { nl: 'Zo begint het.', en: 'This is how it starts.' },
    });
    const draft = (await create('concept')).item.id;
    const elsewhere = {
      title: { nl: 'Elders', en: 'Elsewhere' },
      text: { nl: 'Een zin.', en: 'A sentence.' },
      url: 'https://example.org/elders',
    };
    const edition = await published('editie', {
      profile: 'edition',
      delivery: DELIVERY,
      blocks: stories([{ itemId: draft }, { itemId: piece }, elsewhere]),
    });
    const read = await invoker.run(useCases.getPublished, visitor, {
      type: 'article',
      slug: 'editie',
      locale: 'en',
    });
    expect(read.id).toBe(edition);

    await invoker.run(useCases.getEmail, admin, {
      itemId: edition,
      locale: 'en',
      site: EMAIL_SITE,
    });
    expect(mails[0]!.blocks).toEqual([
      {
        type: 'story',
        title: 'The piece',
        text: 'This is how it starts.',
        image: null,
        href: `${EMAIL_SITE.url}/en/articles/stuk`,
      },
      {
        type: 'story',
        title: 'Elsewhere',
        text: 'A sentence.',
        image: null,
        href: 'https://example.org/elders',
      },
    ]);
  });

  it('takes an image only from the tenant library and never names one elsewhere', async () => {
    const upload = async (principal = admin) =>
      (
        await invoker.run(useCases.uploadMedia, principal, {
          filename: 'p.png',
          contentType: 'image/png',
          bytes: EXAMPLE_PNG,
        })
      ).id;
    const own = await upload();
    const foreign = await upload(systemPrincipal(OTHER, 'test'));
    const piece = (image: object) => ({
      title: { nl: 'Elders', en: 'Elsewhere' },
      url: 'https://example.org/elders',
      image,
    });
    const image = (mediaId: string) => ({ mediaId, decorative: true, alt: null });
    await create('eigen', { blocks: stories([piece(image(own))]) });
    for (const [n, blocks] of [
      stories([piece(image(foreign))]),
      stories([piece({ url: 'https://elders.example/foto.jpg' })]),
      stories([{ ...piece(image(own)), imageUrl: 'https://elders.example/foto.jpg' }]),
      stories([{ itemId: own }]),
      stories([{ title: { nl: 'Zonder adres', en: 'No address' } }]),
      stories([{ ...piece(image(own)), url: 'javascript:alert(1)' }]),
    ].entries())
      await expect(create(`fout-${n}`, { blocks })).rejects.toMatchObject({
        code: 'invalid_input',
      });
  });
});

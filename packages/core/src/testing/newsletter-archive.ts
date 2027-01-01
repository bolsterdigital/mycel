// A single archive scenario for both repositories. The form command creates the list, the
// send command publishes the edition, and the same public projections drive its representations.
import type { Invoker } from '../invoke.js';
import type { Principal } from '../principal.js';
import { anonymousPrincipal } from '../principal.js';
import type { UnitOfWork } from '../ports.js';
import { ingest } from '../supporters/service.js';
import { SupporterEvent } from '../supporters/events.js';
import { useCases } from '../use-cases.js';
import { chartExamples } from '../content/blocks/chart.js';
import { contentPath, type PublishedItem } from '../content/public.js';
import type { EmailDocument } from '../mailing/email.js';
import { newsletterReading } from '../mailing/archive/reading.js';
import { formConfirmation } from '../forms/confirmation/placement.js';
import { EMAIL_SITE } from './email-examples.js';

export async function observeNewsletterArchive(
  invoker: Invoker,
  uow: UnitOfWork,
  admin: Principal
) {
  const visitor = anonymousPrincipal(admin.tenantId, ['content:read']);
  const form = await invoker.run(useCases.createForm, admin, {
    kind: 'signup',
    list: 'city-news',
    archiveAddresses: { nl: 'nieuwsbrief', en: 'newsletter' },
  });
  const archive = await invoker.run(useCases.getArchive, admin, { list: form.list });
  const draft = await invoker.run(useCases.getItem, admin, { itemId: archive.pageId! });
  const reading = readingOf(uow, visitor);
  const unread = await reading(form.list);
  const refused = async (request: Promise<unknown>) =>
    request.then(
      () => 'answered',
      (error: { code: string }) => error.code
    );
  const collision = await refused(
    invoker.run(useCases.createItem, admin, {
      slug: 'newsletter',
      document: {
        type: 'page',
        defaultLocale: 'en',
        locales: ['en'],
        title: { en: 'Collision' },
        blocks: [],
      },
    })
  );
  const draftInvisible = await refused(
    invoker.run(useCases.getPublished, visitor, { type: 'page', slug: 'nieuwsbrief', locale: 'nl' })
  );
  const promised = await invoker.run(useCases.updateItem, admin, {
    itemId: draft.item.id,
    baseRevisionId: draft.revision.id,
    document: { ...draft.revision.document, lead: PROMISE },
  });
  for (const locale of ['nl', 'en'])
    await invoker.run(useCases.publishItem, admin, {
      itemId: draft.item.id,
      revisionId: promised.revision.id,
      locale,
    });
  await changeArchiveDraft(invoker, admin, promised);
  const secondForm = await invoker.run(useCases.createForm, admin, {
    kind: 'signup',
    list: 'other-news',
    archiveAddresses: {},
  });
  const second = await invoker.run(useCases.getArchive, admin, { list: secondForm.list });
  await subscribeArchiveLists(uow, admin, [form.list, secondForm.list]);
  const mail = await sendArchiveEdition(invoker, admin, 'first', form.list);
  await sendArchiveEdition(invoker, admin, 'second', form.list);
  await sendArchiveEdition(invoker, admin, 'other', secondForm.list);
  const mailOnly = await sendArchiveEdition(invoker, admin, 'mail-only', form.list, false);
  const get = (slug: string, locale = 'nl', root?: string) =>
    invoker.run(useCases.getPublished, visitor, { type: 'article', slug, locale, archive: root });
  const before = await get('first', 'nl', 'nieuwsbrief');
  await moveToList(invoker, admin, before.id, secondForm.list);
  const first = await get('first', 'nl', 'nieuwsbrief');
  const english = await get('first', 'en', 'newsletter');
  const page = await invoker.run(useCases.getPublished, visitor, {
    type: 'page',
    slug: 'newsletter',
    locale: 'en',
  });
  const overview = await invoker.run(useCases.getOverview, visitor, {
    props: { source: 'edition', listId: form.list },
    locale: 'nl',
  });
  const feed = await invoker.run(useCases.getFeed, visitor, {
    locale: 'nl',
    archive: 'nieuwsbrief',
  });
  const siteFeed = await invoker.run(useCases.getFeed, visitor, { locale: 'nl' });
  const listing = await invoker.run(useCases.listPublished, visitor, {});
  const wrongList = await refused(get('first', 'nl', second.addresses.nl));
  const noWeb = await refused(get('mail-only'));
  const reads = {
    unread,
    published: await reading(form.list),
    english: await reading(form.list, 'en'),
    draftArchive: await reading(secondForm.list),
    unknown: await reading('no-such-list'),
  };
  await invoker.run(useCases.deleteItem, admin, { itemId: draft.item.id });
  const withoutArchive = await reading(form.list);
  const withoutPage = await get('first');
  const confirmation = await uow.run(visitor, (ctx) =>
    formConfirmation(ctx, form.id, 'nl', { type: 'article', slug: 'first', archive: 'nieuwsbrief' })
  );
  // The chart of the sent mail, read back by a visitor from the address the mail names.
  const [chart] = (JSON.parse(mail.html) as EmailDocument).blocks;
  const image = chart?.type === 'chart' ? chart.image : null;
  const imageId = /\/_mail\/([0-9a-f-]{36})\.png$/.exec(image?.src ?? '')?.[1] ?? '';
  const shown = await invoker.run(useCases.getMailImage, visitor, { imageId });
  const search = await observeArchiveSearch(invoker, admin, form.list);
  return {
    search,
    promise: [
      first.edition?.promise,
      english.edition?.promise,
      withoutPage.edition?.promise,
      (await get('other', 'nl', second.addresses.nl)).edition?.promise,
    ],
    layout: draft.revision.document.blocks.map((block) =>
      block.type === 'overview' ? block.props.layout : null
    ),
    chart: [image?.src === `${EMAIL_SITE.url}/_mail/${imageId}.png`, shown.alt === image?.alt],
    archive: archive.addresses,
    second: second.addresses,
    description: page.seo.description,
    draft: draft.revision.document.blocks.map((block) =>
      block.type === 'overview'
        ? [block.type, block.props.source, block.props.listId]
        : [block.type]
    ),
    collision,
    draftInvisible,
    wrongList,
    noWeb,
    first: contentPath(first, 'nl', 'nl'),
    english: contentPath(english, 'en', 'nl'),
    page: contentPath(page, 'en', 'nl'),
    neighbours: [
      first.edition?.previous?.slug ?? first.edition?.next?.slug,
      first.edition?.archive,
    ],
    signup: buttonTarget(first, form.id),
    reading: { ...reads, withoutArchive },
    listed: overview.entries.map((entry) => contentPath(entry, 'nl', 'nl')).sort(),
    feed: feed.entries.map((entry) => contentPath(entry, 'nl', 'nl')).sort(),
    feedTitle: feed.name,
    siteFeed: siteFeed.entries.map((entry) => entry.slug),
    sitemap: listing.items
      .filter((item) => item.type === 'article')
      .map((item) => contentPath(item, item.locale, 'nl'))
      .sort(),
    mail: JSON.parse(mail.html).webUrl,
    mailOnly: JSON.parse(mailOnly.html).mailOnly,
    withoutPage: [contentPath(withoutPage, 'nl', 'nl'), withoutPage.edition?.archive],
    confirmation: confirmation.status,
  };
}

/**
 * What a new subscriber is led to: the newsletter's name, its archive and its newest edition; null
 * is no link. The scenario's clock may stand still, so the overview says which edition is newest.
 */
const readingOf =
  (uow: UnitOfWork, visitor: Principal) =>
  (list: string, locale = 'nl') =>
    uow.run(visitor, async (ctx) => {
      const { archive, latest } = await newsletterReading(ctx, list, locale);
      const props = { source: 'edition', listId: list };
      const asked = useCases.getOverview.input.parse({ props, locale });
      const { entries } = await useCases.getOverview.handler(ctx, asked);
      return [
        archive?.title ?? null,
        archive && contentPath(archive, locale, 'nl'),
        latest && contentPath(latest, locale, 'nl').replace(`/${entries[0]!.slug}`, '/(newest)'),
      ];
    });

/** Whether the button at the top of an edition leads to its list's signup form. */
const buttonTarget = (item: PublishedItem, formId: string) =>
  item.blocks.some(
    (block) =>
      block.id === item.edition?.signup &&
      block.type === 'signup-form' &&
      block.props.formId === formId
  );

async function subscribeArchiveLists(uow: UnitOfWork, admin: Principal, lists: string[]) {
  for (const list of lists)
    await uow.run(admin, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `signup-${list}`,
          type: 'newsletter.subscribed',
          email: `${list}@example.org`,
          occurred_at: ctx.clock.now().toISOString(),
          source: 'test',
          source_site: 'urn:test',
          source_ref: `test:${list}`,
          props: { list, confirmed: true, locale: 'nl' },
        })
      )
    );
}

/** What the archive page's lead promises. */
const PROMISE = { nl: 'Elke maand nieuws uit de stad.', en: 'News from the city every month.' };

const heading = (text: string, locales = ['nl', 'en']) => ({
  type: 'heading' as const,
  version: 1 as const,
  props: { text: Object.fromEntries(locales.map((locale) => [locale, text])) },
});

const CHART = chartExamples[0]!.props;

async function sendArchiveEdition(
  invoker: Invoker,
  admin: Principal,
  slug: string,
  listId: string,
  web = true
) {
  const { item } = await invoker.run(useCases.createItem, admin, {
    slug,
    document: {
      type: 'article',
      profile: 'edition',
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      title: { nl: slug, en: slug },
      blocks: [
        ...(slug === 'first'
          ? [{ type: 'chart' as const, version: 1 as const, props: CHART }]
          : []),
        heading(`Havenfeest ${slug}`),
      ],
      delivery: { web, email: { listId, subject: { nl: slug, en: slug } } },
    },
  });
  const sent = await invoker.run(useCases.sendEdition, admin, {
    itemId: item.id,
    expectedRevisionId: item.latestRevisionId,
    locales: ['nl', 'en'],
    site: EMAIL_SITE,
  });
  return invoker.run(useCases.getEdition, admin, {
    itemId: item.id,
    editionId: sent.editionId,
    locale: 'nl',
    site: EMAIL_SITE,
  });
}

/** A web correction that names another list: the edition stays with the list it was sent to. */
async function moveToList(invoker: Invoker, admin: Principal, itemId: string, listId: string) {
  const { item: original, revision } = await invoker.run(useCases.getItem, admin, {
    itemId,
  });
  if (revision.document.type !== 'article') throw new Error('fixture');
  const changed = await invoker.run(useCases.updateItem, admin, {
    itemId: original.id,
    baseRevisionId: revision.id,
    document: {
      ...revision.document,
      delivery: {
        ...revision.document.delivery,
        email: { ...revision.document.delivery.email!, listId },
      },
    },
  });
  await invoker.run(useCases.publishItem, admin, {
    itemId: changed.item.id,
    revisionId: changed.revision.id,
    locale: 'nl',
  });
}

async function changeArchiveDraft(
  invoker: Invoker,
  admin: Principal,
  draft: Awaited<ReturnType<typeof useCases.updateItem.handler>>
) {
  await invoker.run(useCases.updateItem, admin, {
    itemId: draft.item.id,
    baseRevisionId: draft.revision.id,
    document: {
      ...draft.revision.document,
      title: { nl: 'Unpublished title', en: 'Unpublished title' },
      lead: { nl: 'Unpublished promise', en: 'Unpublished promise' },
    },
  });
}

/**
 * Searching a list's archive as a visitor: a word of an edition of this list, never one of another
 * list, a mail-only edition or a draft, and of a restricted edition only what its card shows, also
 * when someone who may read it asks. Runs last, because it adds editions of its own.
 */
async function observeArchiveSearch(invoker: Invoker, admin: Principal, listId: string) {
  const visitor = anonymousPrincipal(admin.tenantId, ['content:read']);
  const edition = async (slug: string, list: string, over: object = {}, publish = true) => {
    const { item } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: {
        type: 'article',
        profile: 'edition',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: slug },
        blocks: [heading('Havenfeest vervolg', ['nl'])],
        delivery: { email: { listId: list, subject: { nl: slug } } },
        ...over,
      },
    });
    if (publish)
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: item.latestRevisionId,
        locale: 'nl',
      });
    return item.id;
  };
  const ids = [
    await edition('draft-edition', listId, {}, false),
    await edition('closed', listId, {
      access: { level: 'members', teaser: 'lead' },
      lead: { nl: 'Voorproefje van de kade' },
      blocks: [heading('Geheimschrift havenfeest', ['nl'])],
    }),
    await edition('by-mail', listId, {
      delivery: { web: false, email: { listId, subject: { nl: 'Alleen mail' } } },
    }),
  ];
  for (let n = 1; n <= 40; n += 1)
    await edition(`many-${n}`, 'many-news', n <= 13 ? { title: { nl: `Dertiental ${n}` } } : {});
  const ask = async (question: string | undefined, list = listId, page = 1, by = visitor) => {
    const found = await invoker.run(useCases.getOverview, by, {
      props: { source: 'edition', listId: list, archive: true, limit: '12' },
      locale: 'nl',
      page,
      question,
    });
    return {
      slugs: found.entries.map((entry) => entry.slug).sort(),
      answer: [found.entries.length, found.older, found.search?.total ?? null],
    };
  };
  const answer = async (...asked: Parameters<typeof ask>) => (await ask(...asked)).answer;
  const site = await invoker.run(useCases.findPublished, visitor, {
    q: 'havenfeest',
    locale: 'nl',
  });
  const chosen = await invoker.run(useCases.getOverview, visitor, {
    props: { source: 'selection', pinned: ids.map((itemId) => ({ itemId })) },
    locale: 'nl',
  });
  return {
    word: (await ask('havenf')).slugs,
    everyWord: (await ask('Havenfeest SECOND')).slugs,
    restrictedText: [
      (await ask('geheimschrift')).slugs,
      (await ask('geheimschrift', listId, 1, admin)).slugs,
    ],
    restrictedTeaser: (await ask('kade')).slugs,
    nothing: await answer('?!'),
    blank: (await ask('  ')).answer,
    empty: [await answer(undefined, 'no-news'), await answer('havenfeest', 'no-news')],
    pages: [
      await answer('havenfeest', 'many-news'),
      await answer('havenfeest', 'many-news', 4),
      await answer('dertiental', 'many-news'),
      await answer('dertiental', 'many-news', 2),
    ],
    mailOnlyOnSite: site.items.filter((hit) => ['by-mail', 'mail-only'].includes(hit.slug)).length,
    chosen: chosen.entries.map((entry) => entry.slug),
  };
}

export const expectedNewsletterArchive = {
  search: {
    word: ['first', 'second'],
    everyWord: ['second'],
    restrictedText: [[], []],
    restrictedTeaser: ['closed'],
    nothing: [0, false, 0],
    blank: [3, false, null],
    empty: [
      [0, false, null],
      [0, false, 0],
    ],
    pages: [
      [12, true, 40],
      [4, false, 40],
      [12, true, 13],
      [1, false, 13],
    ],
    mailOnlyOnSite: 0,
    chosen: ['closed'],
  },
  // Under an edition in its language; nothing without a published archive or a lead.
  promise: [PROMISE.nl, PROMISE.en, null, null],
  layout: [null, 'list'],
  chart: [true, true],
  archive: { nl: 'nieuwsbrief', en: 'newsletter' },
  second: { nl: 'nieuwsbrief-2', en: 'newsletter-2' },
  description: 'Read previous newsletter editions and receive new editions by email.',
  draft: [['signup-form'], ['overview', 'edition', 'city-news']],
  collision: 'conflict',
  draftInvisible: 'not_found',
  wrongList: 'not_found',
  noWeb: 'not_found',
  first: '/nieuwsbrief/first',
  english: '/en/newsletter/first',
  page: '/en/newsletter',
  neighbours: ['second', 'nieuwsbrief'],
  signup: true,
  reading: {
    unread: [null, null, null],
    published: ['Nieuwsbrief', '/nieuwsbrief', '/nieuwsbrief/(newest)'],
    english: ['Newsletter', '/en/newsletter', '/en/newsletter/(newest)'],
    draftArchive: [null, null, '/nieuwsbrief-2/(newest)'],
    unknown: [null, null, null],
    withoutArchive: [null, null, '/nieuwsbrief/(newest)'],
  },
  listed: ['/nieuwsbrief/first', '/nieuwsbrief/second'],
  feed: ['/nieuwsbrief/first', '/nieuwsbrief/second'],
  feedTitle: 'Nieuwsbrief',
  siteFeed: [],
  sitemap: [
    '/en/newsletter-2/other',
    '/en/newsletter/first',
    '/en/newsletter/second',
    '/nieuwsbrief-2/other',
    '/nieuwsbrief/first',
    '/nieuwsbrief/second',
  ].sort(),
  mail: `${EMAIL_SITE.url}/nieuwsbrief/first`,
  mailOnly: true,
  withoutPage: ['/nieuwsbrief/first', null],
  confirmation: 'active',
};

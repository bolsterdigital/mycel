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
  for (const locale of ['nl', 'en'])
    await invoker.run(useCases.publishItem, admin, {
      itemId: draft.item.id,
      revisionId: draft.revision.id,
      locale,
    });
  await changeArchiveDraftTitle(invoker, admin, draft);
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
  const { item: original, revision } = await invoker.run(useCases.getItem, admin, {
    itemId: before.id,
  });
  if (revision.document.type !== 'article') throw new Error('fixture');
  const changed = await invoker.run(useCases.updateItem, admin, {
    itemId: original.id,
    baseRevisionId: revision.id,
    document: {
      ...revision.document,
      delivery: {
        ...revision.document.delivery,
        email: { ...revision.document.delivery.email!, listId: secondForm.list },
      },
    },
  });
  await invoker.run(useCases.publishItem, admin, {
    itemId: changed.item.id,
    revisionId: changed.revision.id,
    locale: 'nl',
  });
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
  return {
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
      blocks: slug === 'first' ? [{ type: 'chart', version: 1, props: CHART }] : [],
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

async function changeArchiveDraftTitle(
  invoker: Invoker,
  admin: Principal,
  draft: Awaited<ReturnType<typeof useCases.getItem.handler>>
) {
  await invoker.run(useCases.updateItem, admin, {
    itemId: draft.item.id,
    baseRevisionId: draft.revision.id,
    document: {
      ...draft.revision.document,
      title: { nl: 'Unpublished title', en: 'Unpublished title' },
    },
  });
}

export const expectedNewsletterArchive = {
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

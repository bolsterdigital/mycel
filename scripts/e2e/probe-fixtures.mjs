// Small fixtures of the probe tenant that e2e.mjs seeds after migrating, kept here so the
// runner stays under the file-size ceiling. Each one is idempotent: a rerun on the same database
// adds nothing. Rejected: growing e2e.mjs past 1,000 lines with a ceiling exemption.

/** Seeds the fixtures through the registry, as the system principal of the probe tenant. */
export async function probeFixtures(invoker, admin, useCases) {
  // A page published in nl only, whose en title and block are a draft marker.
  const draftCheck = { type: 'page', slug: 'draft-check' };
  if (!(await invoker.run(useCases.listItems, admin, draftCheck)).items.length) {
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: draftCheck.slug,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Alleen Nederlands live', en: 'EN-DRAFT-TITLE' },
        blocks: [
          { type: 'heading', version: 1, props: { text: { nl: 'Kop', en: 'EN-DRAFT-MARKER' } } },
        ],
      },
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  }

  // Probe credits the work shown too, so media.spec.ts edits both credits.
  const images = await invoker.run(useCases.getSiteImages, admin, {});
  if (!images.value.workCredits)
    await invoker.run(useCases.updateSiteImages, admin, {
      baseVersion: images.version,
      images: { ...images.value, workCredits: true },
    });

  for (const [slug, nl, en, closesOn] of [
    ['vacature-veldredacteur', 'Veldredacteur', 'Field editor', '2099-01-04'],
    ['vacature-oeveronderzoeker', 'Oeveronderzoeker', 'Riverbank researcher', '2001-01-04'],
  ]) {
    if ((await invoker.run(useCases.listItems, admin, { type: 'page', slug })).items.length)
      continue;
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: {
        type: 'page',
        profile: 'vacancy',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl, en },
        blocks: [],
        vacancy: {
          closesOn,
          hours: { min: 24, max: 32 },
          location: { nl: 'Otterdam', en: 'Otterdam' },
        },
      },
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
  }
  const dossierId = await seedDossier(invoker, admin, useCases);
  await seedEdition(invoker, admin, useCases, dossierId);
  return { dossierId };
}

/**
 * A newsletter edition in nl and en (ADR 042), so the example `overview-editions` renders the
 * archive; its pieces are the dossier page and one elsewhere. Publishing it mails nobody: an
 * edition goes out only through its own send action.
 */
async function seedEdition(invoker, admin, useCases, dossierId) {
  if (
    (await invoker.run(useCases.listItems, admin, { type: 'article', slug: 'e2e-editie' })).items
      .length
  )
    return;
  const { item, revision } = await invoker.run(useCases.createItem, admin, {
    slug: 'e2e-editie',
    document: {
      type: 'article',
      profile: 'edition',
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      title: { nl: 'Nieuwsbrief december', en: 'December newsletter' },
      delivery: {
        email: { listId: 'nieuwsbrief', subject: { nl: 'Nieuws uit de wijk', en: 'Local news' } },
      },
      blocks: [
        {
          type: 'stories',
          version: 1,
          props: {
            stories: [
              { itemId: dossierId },
              {
                title: { nl: 'Elders gelezen', en: 'Read elsewhere' },
                url: 'https://example.org/elders',
              },
            ],
          },
        },
      ],
    },
  });
  for (const locale of ['nl', 'en'])
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale,
    });
}

/**
 * A dossier with one member, in nl and en (MY-260), so the examples `overview-dossier-members`
 * (its id stands in for `EXAMPLE_IDS.dossier`) and `overview-dossiers` render something, and the
 * member's page shows a dossier box. Returns the dossier's id.
 */
async function seedDossier(invoker, admin, useCases) {
  const publish = async ({ item, revision }) => {
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
    return item;
  };
  const find = async (type, slug) =>
    (await invoker.run(useCases.listItems, admin, { type, slug })).items[0];
  const doc = (type, nl, en, over = {}) => ({
    type,
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl, en },
    blocks: [],
    ...over,
  });
  const dossier =
    (await find('page', 'e2e-dossier')) ??
    (await publish(
      await invoker.run(useCases.createItem, admin, {
        slug: 'e2e-dossier',
        document: doc('page', 'Betaalbaar wonen', 'Affordable housing', {
          profile: 'dossier',
          lead: { nl: 'Alles over wonen in de wijk.', en: 'All about housing in the area.' },
        }),
      })
    ));
  if (!(await find('article', 'e2e-dossier-lid')))
    await publish(
      await invoker.run(useCases.createItem, admin, {
        slug: 'e2e-dossier-lid',
        document: doc('article', 'Huren wordt duurder', 'Rents go up', {
          dossiers: [{ itemId: dossier.id }],
        }),
      })
    );
  return dossier.id;
}

/**
 * A campaign's landing page (ADR 038) with a given document: made through
 * `campaign.landing.create` like the admin's "New campaign", so the page is bound and places no
 * form block, then given the document as an update. Returns the item and the new revision.
 */
export async function landingPage(invoker, admin, useCases, kind, slug, document) {
  const campaign = await invoker.run(useCases.composeCampaign, admin, {
    kind,
    title: document.title,
    defaultLocale: document.defaultLocale,
    locales: document.locales,
    slug,
    goal: { target: 2500, milestones: [] },
  });
  const { revision } = await invoker.run(useCases.getItem, admin, {
    itemId: campaign.landingItemId,
  });
  return invoker.run(useCases.updateItem, admin, {
    itemId: campaign.landingItemId,
    baseRevisionId: revision.id,
    document,
  });
}

/** Opens participation of the campaign whose landing page `itemId` is. */
export async function openLanding(invoker, admin, useCases, itemId) {
  const { campaigns } = await invoker.run(useCases.listCampaigns, admin, { limit: 100 });
  const campaign = campaigns.find((c) => c.landingItemId === itemId);
  await invoker.run(useCases.openCampaign, admin, {
    campaignId: campaign.id,
    baseUpdatedAt: campaign.updatedAt,
  });
}

/**
 * A bar above the header for the petition at `slug`, on every other page of the site (ADR 045).
 * With signatures from before, so it carries the live tally, its script and its button (rule 13).
 * Reused when the database has one, like every fixture here.
 */
export async function announce(invoker, admin, useCases, slug) {
  const { announcements } = await invoker.run(useCases.listAnnouncements, admin, { locale: 'nl' });
  if (announcements.length) return;
  const { items } = await invoker.run(useCases.listItems, admin, { type: 'page', slug });
  const { campaigns } = await invoker.run(useCases.listCampaigns, admin, { limit: 100 });
  const petition = campaigns.find((c) => c.landingItemId === items[0].id);
  await invoker.run(useCases.updateCampaign, admin, {
    campaignId: petition.id,
    baseUpdatedAt: petition.updatedAt,
    startingCount: 1284,
  });
  const bar = await invoker.run(useCases.createAnnouncement, admin, {
    target: { kind: 'content', itemId: items[0].id },
  });
  await invoker.run(useCases.publishAnnouncement, admin, {
    announcementId: bar.id,
    baseVersion: bar.version,
  });
}

export async function seedSampleArticle(invoker, admin, useCases, uow) {
  // An article with an author and a section, published in nl and en, for public-site.spec.ts
  // for `/articles/<slug>`, its `/en/` twin, and the public metadata of the read route.
  const story = { type: 'article', slug: 'bomen-in-de-straat' };
  if (!(await invoker.run(useCases.listItems, admin, story)).items.length) {
    const [author, section] = await uow.run(admin, async (ctx) => [
      await ctx.authors.findBySlug('e2e-auteur'),
      await ctx.sections.findBySlug('e2e-stad'),
    ]);
    const authorId = (
      author ??
      (await invoker.run(useCases.createPerson, admin, {
        slug: 'e2e-auteur',
        name: 'Sam de Vries',
        email: 'sam@probe.test',
        publicEmail: 'public-sam@probe.test',
        bio: { nl: 'Sam schrijft over de stad.', en: 'Sam writes about the city.' },
        role: { nl: 'Redacteur', en: 'Editor' },
        links: [{ label: 'Website', url: 'https://example.org/sam' }],
      }))
    ).id;
    const sectionId = (
      section ??
      (await invoker.run(useCases.createSection, admin, {
        slug: 'e2e-stad',
        title: { nl: 'Stad', en: 'City' },
      }))
    ).id;
    const paragraph = (text) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug: story.slug,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl', 'en'],
        title: { nl: 'Bomen in de straat', en: 'Trees in the street' },
        lead: {
          nl: 'Waarom de buurt meer groen wil.',
          en: 'Why the neighbourhood wants more green.',
        },
        authorIds: [authorId],
        sectionIds: [sectionId],
        blocks: [
          {
            type: 'rich-text',
            version: 1,
            props: {
              content: {
                nl: paragraph('Schaduw, koelte en ruimte voor water.'),
                en: paragraph('Shade, cool air and room for water.'),
              },
            },
          },
        ],
      },
    });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale,
      });
  }
}

export async function seedManagedVideo({
  uow,
  admin,
  id,
  posterId,
  libraryId,
  recording,
  videoSourceKey,
}) {
  // Three lines, one with a speaker: the read-along (MY-305) seeks between them and names who
  // speaks. Two chapters (MY-305 PR 2), the second where the otter swims. A database seeded
  // before then gets these tracks too.
  const publishedTracks = {
    nl: 'WEBVTT\n\n00:00.000 --> 00:02.000\nLangs de rivier.\n\n00:02.000 --> 00:04.000\n<v Sam>Een otter zwemt.\n\n00:04.000 --> 00:05.000\n[water]\n',
    en: 'WEBVTT\n\n00:00.000 --> 00:02.000\nAlong the river.\n\n00:02.000 --> 00:04.000\n<v Sam>An otter swims.\n\n00:04.000 --> 00:05.000\n[water]\n',
  };
  const publishedChapters = {
    nl: 'WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nAan de oever\n\n00:00:03.000 --> 00:00:54.000\nIn het water\n',
    en: 'WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nOn the bank\n\n00:00:03.000 --> 00:00:54.000\nIn the water\n',
  };
  await uow.run(admin, async ({ videos }) => {
    const existing = await videos.get(id);
    if (
      existing &&
      JSON.stringify([existing.publishedTracks, existing.publishedChapters]) !==
        JSON.stringify([publishedTracks, publishedChapters])
    )
      await videos.update(id, { publishedTracks, publishedChapters });
    if (!existing)
      await videos.insert({
        id: id,
        posterId: posterId,
        durationSeconds: 54,
        hasSource: false,
        metadata: {
          title: { nl: 'Een opname', en: 'A recording' },
          maker: 'Mycel',
          licence: { code: 'cc0' },
          watchUrl: 'https://example.com/river',
        },
        publishedTracks,
        publishedChapters,
        createdAt: new Date(),
        trashedAt: null,
      });
  });
  await uow.run(admin, async ({ videos, blobs, media }) => {
    if ((await videos.upload(id))?.state === 'ready') return;
    const key = videoSourceKey(admin.tenantId, id);
    await blobs.put(key, recording, { contentType: 'video/mp4' });
    await media.replaceUsages(`video:${id}`, [{ mediaId: posterId, blockId: 'poster' }]);
    await videos.update(id, { hasSource: true });
    await videos.saveUpload({
      videoId: id,
      uploadKey: id,
      libraryId: libraryId,
      providerId: id,
      mp4Height: 180,
      storageBytes: 10000,
      durationSeconds: 5,
      state: 'ready',
    });
  });
}

// The same probe section lists the seeded sample and quality articles. Giving it a cover and
// real link shapes here keeps the archive's useful state in both the browser and Lighthouse runs.
export async function seedSectionArchive(invoker, admin, useCases, uow, articleSlug, sectionSlug) {
  const section = await uow.run(admin, (ctx) => ctx.sections.findBySlug(sectionSlug));
  if (section.imageId && section.links.length) return;
  const { items } = await invoker.run(useCases.listItems, admin, {
    type: 'article',
    slug: articleSlug,
  });
  const { revision } = await invoker.run(useCases.getItem, admin, { itemId: items[0].id });
  const imageId = revision.document.featuredImageId;
  if (!imageId) throw new Error('The quality article has no image for the section archive');
  await invoker.run(useCases.updateSection, admin, {
    sectionId: section.id,
    baseUpdatedAt: section.updatedAt,
    title: section.title,
    order: section.order,
    description: { nl: 'Verhalen uit de stad.', en: 'Stories from the city.' },
    imageId,
    links: [
      { kind: 'apple-podcasts', url: 'https://example.org/apple-podcasts' },
      { kind: 'spotify', url: 'https://example.org/spotify' },
      {
        kind: 'other',
        url: 'https://example.org/radio',
        label: {
          nl: 'Luister naar de hele reeks bij onze lokale omroep',
          en: 'Find the complete series on our local community radio station',
        },
      },
    ],
  });
}

// A podcast that is on, with a cover, links and a published article as its news: the state the
// layout, axe and Lighthouse runs measure. It shares its image with the section archive above.
// Episodes are the podcast's own flow, which also writes the audio file they need.
export async function seedPodcast(invoker, admin, useCases, articleSlug, slug) {
  const { podcasts } = await invoker.run(useCases.listPodcasts, admin, { limit: 100 });
  if (podcasts.some((podcast) => podcast.slug === slug)) return;
  const { items } = await invoker.run(useCases.listItems, admin, {
    type: 'article',
    slug: articleSlug,
  });
  const { item, revision } = await invoker.run(useCases.getItem, admin, { itemId: items[0].id });
  const podcast = await invoker.run(useCases.createPodcast, admin, {
    slug,
    title: { nl: 'Langs de oever', en: 'Along the bank' },
    description: { nl: 'Gesprekken aan het water.', en: 'Conversations by the water.' },
    imageId: revision.document.featuredImageId,
    maker: 'Mycel',
    category: 'Society & Culture',
    links: [{ kind: 'apple-podcasts', url: 'https://example.org/apple-podcasts' }],
    support: { url: 'https://example.org/support', label: { nl: 'Steun ons', en: 'Support us' } },
  });
  await invoker.run(useCases.publishPodcast, admin, {
    podcastId: podcast.id,
    baseUpdatedAt: podcast.updatedAt,
  });
  const saved = await invoker.run(useCases.updateItem, admin, {
    itemId: item.id,
    baseRevisionId: revision.id,
    document: { ...revision.document, podcast: { kind: 'news', podcastId: podcast.id } },
  });
  for (const locale of ['nl', 'en'])
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: saved.revision.id,
      locale,
    });
}

// Seed the referenced article first so the same opening example works in both locales.
export function editorialOpeningFixtures(opening) {
  return {
    'editorial-lead': {
      type: 'article',
      title: { nl: 'Wat er verandert aan de kade', en: 'What is changing along the quay' },
      lead: {
        nl: 'De buurt maakt ruimte voor wandelaars.',
        en: 'The neighbourhood makes room for walkers.',
      },
      heroAlt: { nl: 'Mensen op het Malieveld', en: 'People on the Malieveld' },
      blocks: ['article-text'],
    },
    [opening.slug]: {
      title: Object.fromEntries(
        Object.entries(opening.locales).map(([locale, entry]) => [locale, entry.title])
      ),
      seo: {
        description: {
          nl: 'Lees het hoofdverhaal en het laatste nieuws over de stad.',
          en: 'Read the lead story and the latest news from the city.',
        },
      },
      blocks: ['overview-editorial-opening'],
    },
  };
}

/** The two measurements use the same long body, lists and images with different headers. */
export function qualityArticleFixtures(corpus, quality) {
  const composed = {
    [corpus.article.slug]: {
      type: 'article',
      title: { nl: 'De straat die ruimte maakt', en: 'A street making room' },
      lead: {
        nl: 'Een synthetisch lang verhaal over bomen, water en toegankelijkheid.',
        en: 'A synthetic long read about trees, water and access.',
      },
      blocks: [
        'hero-split-long-label',
        'quality-long-read',
        'video-shared',
        'image-wide-caption-credit',
        'quote-blockquote',
        'image-float-left',
        'image-float-right',
        'image-full-decorative',
      ],
    },
  };
  // Keep the reference article in the default shard and measure the new layout in the demo shard.
  if (quality) {
    const { slug, locales } = corpus.wideArticle;
    composed[slug] = {
      ...composed[corpus.article.slug],
      title: Object.fromEntries(
        Object.entries(locales).map(([locale, entry]) => [locale, entry.title])
      ),
      heroAlt: { nl: 'Schematische kaart van de wijk', en: 'Schematic map of the neighbourhood' },
      series: { nl: 'De buurt te voet', en: 'On foot' },
      presentation: { profile: 'post', overrides: { post: { header: 'wide' } } },
    };
  }
  return composed;
}

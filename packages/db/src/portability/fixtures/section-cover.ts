// Populate the round-trip archive with a section's cover, its media usage and a podcast with news
// about it, and an episode with a file of its own. The shared export suite compares their table
// digests along with the rest of the tenant instead of copying its restore.
import { expect } from 'vitest';
import { useCases, type Invoker, type Principal } from '@mycel/core';
import { seedEpisode } from './episode-audio.js';

/** A section, a podcast and an upload that began: one row in each table, for the RLS suite. */
export async function seedPlaces(invoker: Invoker, admin: Principal) {
  await invoker.run(useCases.createSection, admin, { slug: 'rls', title: { nl: 'RLS' } });
  await invoker.run(useCases.createPodcast, admin, { slug: 'rls', title: { nl: 'RLS' } });
  await invoker.run(useCases.createEpisodeAudio, admin, { filename: 'rls.mp3', bytes: 1 });
}

export async function seedSectionCover(invoker: Invoker, admin: Principal, mediaId: string) {
  const cover = {
    imageId: mediaId,
    imagePlacement: { mediaId, framing: { mode: 'full' as const } },
  };
  const section = await invoker.run(useCases.createSection, admin, {
    slug: 'nieuws',
    title: { nl: 'Nieuws' },
    ...cover,
    links: [{ kind: 'rss', url: 'https://example.org/feed' }],
  });
  expect(await invoker.run(useCases.getSection, admin, { sectionId: section.id })).toEqual(section);

  const draft = await invoker.run(useCases.createPodcast, admin, {
    slug: 'onder-water',
    title: { nl: 'Onder water' },
    description: { nl: 'Gesprekken aan de oever.' },
    ...cover,
    maker: 'Studio Oever',
    category: 'News',
    format: 'serial',
    links: [{ kind: 'spotify', url: 'https://example.org/spotify' }],
    support: { url: 'https://example.org/steun', label: { nl: 'Steun ons' } },
  });
  const podcast = await invoker.run(useCases.publishPodcast, admin, {
    podcastId: draft.id,
    baseUpdatedAt: draft.updatedAt,
  });
  await invoker.run(useCases.createItem, admin, {
    slug: 'nieuws-over-de-podcast',
    document: {
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Nieuws over de podcast' },
      podcast: { kind: 'news', podcastId: podcast.id },
      blocks: [],
    },
  });
  await seedEpisode(invoker, admin, podcast.id);
  expect(
    (await invoker.run(useCases.getPodcast, admin, { podcastId: podcast.id, locale: 'nl' })).podcast
  ).toEqual({
    ...draft,
    enabled: true,
    enabledAt: podcast.updatedAt,
    updatedAt: podcast.updatedAt,
  });
  await expect(
    invoker.run(useCases.deletePodcast, admin, { podcastId: podcast.id })
  ).rejects.toMatchObject({ issues: [{ message: 'content.podcast.in-use' }] });
  await expect(invoker.run(useCases.deleteMedia, admin, { id: mediaId })).rejects.toMatchObject({
    code: 'conflict',
  });
}

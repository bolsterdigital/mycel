// Populate the round-trip archive with a cover, its media usage and a podcast. The shared export suite
// compares their table digests along with the rest of the tenant instead of copying its restore.
import { expect } from 'vitest';
import { useCases, type Invoker, type Principal } from '@mycel/core';

export async function seedSectionCover(invoker: Invoker, admin: Principal, mediaId: string) {
  const section = await invoker.run(useCases.createSection, admin, {
    slug: 'nieuws',
    title: { nl: 'Nieuws' },
    imageId: mediaId,
    imagePlacement: { mediaId, framing: { mode: 'full' } },
    links: [{ kind: 'rss', url: 'https://example.org/feed' }],
  });
  const { podcast, updatedAt } = await invoker.run(useCases.updatePodcast, admin, {
    sectionId: section.id,
    baseUpdatedAt: section.updatedAt,
    podcast: {
      enabled: true,
      category: 'News',
      support: { url: 'https://example.org/steun', label: { nl: 'Steun ons' } },
    },
  });
  expect(await invoker.run(useCases.getSection, admin, { sectionId: section.id })).toEqual({
    ...section,
    podcast,
    updatedAt,
  });
  await expect(invoker.run(useCases.deleteMedia, admin, { id: mediaId })).rejects.toMatchObject({
    code: 'conflict',
  });
}

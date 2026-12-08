// Populate the round-trip archive with a cover and its media usage. The shared export suite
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
  expect(await invoker.run(useCases.getSection, admin, { sectionId: section.id })).toEqual(section);
  await expect(invoker.run(useCases.deleteMedia, admin, { id: mediaId })).rejects.toMatchObject({
    code: 'conflict',
  });
}

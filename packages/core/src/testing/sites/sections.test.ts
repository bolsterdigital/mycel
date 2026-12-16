// A definition's sections with cover and subscription links (MY-306): a new section gets both
// from the definition; an existing one gets them only while it has neither, so a programme seeded
// before covers existed is completed on the next run and an editor's own choice stays.

import { describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { EXAMPLE_PNG } from '../../media/service.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { base64ToBytes } from '../../util/bytes.js';
import { FakeClock, MemoryBlobStore, MemoryUnitOfWork, adminOf } from '../index.js';
import { seedSite, type SectionDef, type SiteDefinition } from './runner.js';

const YOUTUBE = { kind: 'youtube' as const, url: 'https://www.youtube.com/playlist?list=PL1' };

const site = (sections: SectionDef[]): SiteDefinition => ({
  slug: 'programmas',
  name: 'Programma’s',
  defaultLocale: 'nl',
  locales: ['nl'],
  media: [{ key: 'omslag', filename: 'omslag.png', contentType: 'image/png' }],
  people: [],
  groups: [],
  sections,
  tiers: [],
  forms: [],
  patterns: [],
  campaigns: [],
  items: [],
});
const load = async () => base64ToBytes(EXAMPLE_PNG);

function tenant() {
  const clock = new FakeClock();
  const invoker = new Invoker(
    buildRegistry(),
    new MemoryUnitOfWork({ clock, blobs: new MemoryBlobStore(clock) })
  );
  const admin = adminOf();
  const list = async () =>
    (await invoker.run(useCases.listSections, admin, { limit: 10 })).sections;
  return { invoker, admin, list };
}

describe('sections in a site definition', () => {
  it('makes a section with its cover and links, and a second run changes nothing', async () => {
    const { invoker, admin, list } = tenant();
    const def = { key: 'show', slug: 'show', title: { nl: 'Show' }, image: 'omslag' };
    const first = await seedSite(invoker, admin, site([{ ...def, links: [YOUTUBE] }]), { load });
    const [show] = await list();
    expect(show).toMatchObject({ imageId: first.refs.media('omslag'), links: [YOUTUBE] });

    const second = await seedSite(invoker, admin, site([{ ...def, links: [YOUTUBE] }]), { load });
    expect(second.created).toEqual({});
    expect((await list())[0]?.updatedAt).toBe(show?.updatedAt);
  });

  it('completes a bare existing section, never one an editor gave a cover or links', async () => {
    const { invoker, admin, list } = tenant();
    const bare = { key: 'kaal', slug: 'kaal', title: { nl: 'Kaal' } };
    const chosen = { key: 'eigen', slug: 'eigen', title: { nl: 'Eigen' } };
    await seedSite(invoker, admin, site([bare, chosen]), { load });
    const own = { kind: 'spotify' as const, url: 'https://open.spotify.com/show/1' };
    const before = (await list()).find((s) => s.slug === 'eigen')!;
    await invoker.run(useCases.updateSection, admin, {
      sectionId: before.id,
      baseUpdatedAt: before.updatedAt,
      title: before.title,
      links: [own],
    });

    const full = { image: 'omslag', links: [YOUTUBE] };
    const run = await seedSite(
      invoker,
      admin,
      site([
        { ...bare, ...full, description: { nl: 'Genegeerd' } },
        { ...chosen, ...full },
      ]),
      { load }
    );
    expect(run.created).toEqual({ section: ['kaal cover'] });
    const after = await list();
    expect(after.find((s) => s.slug === 'kaal')).toMatchObject({
      title: { nl: 'Kaal' },
      imageId: run.refs.media('omslag'),
      links: [YOUTUBE],
    });
    expect(after.find((s) => s.slug === 'kaal')?.description).toBeUndefined();
    expect(after.find((s) => s.slug === 'eigen')).toMatchObject({ links: [own] });
    expect(after.find((s) => s.slug === 'eigen')?.imageId).toBeUndefined();
  });
});

// What the page's model holds of a featured podcast: the play action as a path and nothing of the
// file (ADR 046 rule 7), none for an episode whose sound is a video's or that is for members, and
// none in the preview, where a podcast that is off says so instead of leaving a gap. The model
// moves with the newest episode, which is what moves the page's ETag without a save. Which episode
// is newest is the core's (`content/podcast/featured.test.ts`); the markup of every example is in
// blocks.conformance.test.ts.
import { Block, EXAMPLE_IDS, projectBlock, type FeaturedPodcast } from '@mycel/core';
import { describe, expect, it } from 'vitest';
import type { RenderBlock } from './model.js';
import { podcastFixture } from './overview-fixture.js';
import { resolveDocument } from './resolve.js';

const block = Block.parse({
  id: '01900000-0000-7000-8000-00000000a507',
  type: 'podcast',
  version: 1,
  props: { podcastId: EXAMPLE_IDS.podcast, width: 'wide', showDescription: true },
});
const show = podcastFixture(EXAMPLE_IDS.podcast, 'nl')!;

async function shown(podcast: FeaturedPodcast | null, preview = false) {
  const model = await resolveDocument(
    {
      form: async () => null,
      media: async () => null,
      itemPath: async () => null,
      podcast: async () => podcast,
    },
    { locale: 'nl', title: 'Voorpagina', blocks: [projectBlock(block, 'nl')] },
    { base: '', fallbackLocale: 'nl', diagnose: preview, timeZone: 'Europe/Amsterdam' }
  );
  return model.blocks[0] as Extract<RenderBlock, { type: 'podcast' }>;
}

describe('a featured podcast in the render model', () => {
  it('plays through a path of the site and never names the file', async () => {
    const { podcast } = await shown(show);
    expect(podcast!.episode!.play).toBe(`/_podcast/${show.episode!.card.id}/nl/play`);
    expect(JSON.stringify(podcast)).not.toMatch(/\.mp3|play\?file=/);
  });

  it('plays nothing without a sound of its own, and nothing in the preview', async () => {
    const video = { ...show, episode: { ...show.episode!, playable: false } };
    expect((await shown(video)).podcast!.episode).toMatchObject({ play: null, restricted: false });
    expect((await shown(show, true)).podcast!.episode!.play).toBeNull();
    const members = await shown(podcastFixture(EXAMPLE_IDS.podcastMembers, 'nl'));
    expect(members.podcast!.episode).toMatchObject({ play: null, restricted: true });
  });

  it('is nothing to a visitor when it is off, and says so in the preview', async () => {
    const off = await shown(null);
    expect(off.podcast).toBeNull();
    expect(off.diagnosis).toBeUndefined();
    expect((await shown(null, true)).diagnosis).toBe('off');
  });

  it('changes with the newest episode', async () => {
    const card = { ...show.episode!.card, title: 'De volgende', slug: 'de-volgende' };
    const next = { ...show, episode: { ...show.episode!, card, number: 13 } };
    const [before, after] = [await shown(show), await shown(next)];
    expect(after).not.toEqual(before);
    expect(after.podcast!.episode).toMatchObject({
      title: 'De volgende',
      position: 'seizoen 2, afl. 13',
    });
  });
});

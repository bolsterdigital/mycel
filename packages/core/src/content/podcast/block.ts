// One podcast on a front page or a section's page: a reference, never a copy. Its name, cover and
// text come from the podcast and its newest published episode is read when the host is
// (`featured.ts`), so a new episode stands there without anybody opening that page. In a
// file of its own because the registry file stands at its size ceiling. Rejected: an episode the
// editor picks (it would be last month's within a month; an article can be pinned in an overview)
// and a source `podcast` on the overview, which shows cards of articles and no cover or player.
import { z } from 'zod';
import { Uuid } from '../../util/ids.js';
import type { BlockDefinition, WIDTHS } from '../block-types.js';
import { EXAMPLE_IDS } from '../blocks/example-ids.js';

// Not `full`: a panel over the whole screen would put the play button far from the cover.
const PODCAST_WIDTHS = ['content', 'wide'] as const satisfies readonly (typeof WIDTHS)[number][];

export const PodcastProps = z
  .object({
    podcastId: Uuid,
    width: z.enum(PODCAST_WIDTHS).default('wide'),
    /** The podcast's own description under its name. */
    showDescription: z.boolean().default(true),
  })
  .strict();

export const podcastDefinition: BlockDefinition<typeof PodcastProps, 1> = {
  version: 1,
  props: PodcastProps,
  fields: [
    { key: 'podcastId', kind: 'reference', to: 'podcast' },
    { key: 'width', kind: 'choice', options: PODCAST_WIDTHS, initial: 'wide' },
    { key: 'showDescription', kind: 'boolean', initial: true },
  ],
  variants: { width: PODCAST_WIDTHS },
  localized: () => [],
  references: (p) => [{ type: 'podcast', refId: p.podcastId }],
  examples: [
    {
      name: 'podcast-wide',
      note: 'A cover, the description and the newest episode with its number, date and length.',
      props: { podcastId: EXAMPLE_IDS.podcast },
    },
    {
      name: 'podcast-content',
      note: 'In the reading column, without the description; the newest episode is for members.',
      props: { podcastId: EXAMPLE_IDS.podcastMembers, width: 'content', showDescription: false },
    },
    {
      name: 'podcast-long',
      note: 'A long name and a long episode title, without a cover.',
      props: { podcastId: EXAMPLE_IDS.podcastLong },
    },
    {
      name: 'podcast-empty',
      note: 'A podcast without a published episode.',
      props: { podcastId: EXAMPLE_IDS.podcastEmpty },
    },
  ],
};

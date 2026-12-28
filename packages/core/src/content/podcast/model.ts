// The podcast of a section (ADR 040 rule 1): the switch and only the feed fields a podcast client
// asks for and the section does not have yet. Title, description and cover are the section's own.
// Apple refuses a feed without a category or the explicit mark, so those two are asked; an owner's
// address is not, because directories spread it and none needs it to read a feed.
//
// Rejected: free text for the category (a directory drops a name it does not know) and Apple's
// second level, which is optional and would triple the list an editor reads.
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { httpUrl } from '../../util/http-url.js';

/** Apple's first level, spelled as the feed carries it: every directory reads this list. */
export const PODCAST_CATEGORIES = [
  'Arts',
  'Business',
  'Comedy',
  'Education',
  'Fiction',
  'Government',
  'Health & Fitness',
  'History',
  'Kids & Family',
  'Leisure',
  'Music',
  'News',
  'Religion & Spirituality',
  'Science',
  'Society & Culture',
  'Sports',
  'Technology',
  'True Crime',
  'TV & Film',
] as const;
export const PodcastCategory = z.enum(PODCAST_CATEGORIES);
export type PodcastCategory = z.infer<typeof PodcastCategory>;

export const PodcastSupport = z.strictObject({
  url: httpUrl('content.podcast.support-url').refine(
    (url) => url.startsWith('https://'),
    'content.podcast.support-url'
  ),
  label: localized(z.string().trim().min(1).max(100)),
});

const fields = {
  enabled: z.boolean(),
  category: PodcastCategory.nullable().default(null),
  /** Strong language or other content that is not for children, as the feed must say. */
  explicit: z.boolean().default(false),
  /** Where a listener can support the programme; only what an editor typed is published. */
  support: PodcastSupport.nullable().default(null),
};

/** As stored on the section; a section without one never had a podcast. */
export const SectionPodcast = z.strictObject(fields);
export type SectionPodcast = z.infer<typeof SectionPodcast>;

export const PodcastInput = SectionPodcast.refine(
  ({ enabled, category }) => !enabled || category !== null,
  { path: ['category'], message: 'content.podcast.category-required' }
);
export type PodcastInput = z.input<typeof PodcastInput>;

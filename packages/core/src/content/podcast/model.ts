// A podcast (ADR 046 rule 1): an entity of the site beside its sections, with what a podcast client
// asks for. An article joins one through its own document (`link.ts`). Apple refuses a feed without
// a category or the explicit mark, so those two are asked; an owner's address is not, because
// directories spread it and none needs it to read a feed.
//
// While it is off a podcast has no page, feed or files. `enabledAt` is when it was first switched
// on: from then on its slug is fixed, because subscribers keep the feed's address.
//
// Rejected: a switch on a section (ADR 040 rule 1, superseded), free text for the category (a
// directory drops a name it does not know) and Apple's second level, which is optional and would
// triple the list an editor reads.
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { ImagePlacement } from '../../media/placement.js';
import { httpUrl } from '../../util/http-url.js';
import { Uuid } from '../../util/ids.js';
import { SectionLinks, Slug } from '../model.js';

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

/** Apple's two show types. */
export const PodcastFormat = z.enum(['episodic', 'serial']);

const Timestamp = z.string().datetime({ offset: true });

export const PodcastInput = z.strictObject({
  title: localized(z.string().min(1).max(200)),
  description: localized(z.string().min(1).max(4000)).optional(),
  /** The square cover is cut from this image (`cover.ts`). */
  imageId: Uuid.nullish(),
  imagePlacement: ImagePlacement.nullish(),
  /** Who makes the show, as podcast apps name it; the site's name without one. */
  maker: z.string().trim().min(1).max(200).nullable().default(null),
  category: PodcastCategory.nullable().default(null),
  /** Strong language or other content that is not for children, as the feed must say. */
  explicit: z.boolean().default(false),
  /** Loose episodes, newest first, or a story that is told in order. */
  format: PodcastFormat.default('episodic'),
  /** Where to subscribe elsewhere, in order. */
  links: SectionLinks.optional(),
  /** Where a listener can support the programme; only what an editor typed is published. */
  support: PodcastSupport.nullable().default(null),
});

export const Podcast = PodcastInput.extend({
  id: Uuid,
  slug: Slug,
  imageId: Uuid.optional(),
  imagePlacement: ImagePlacement.optional(),
  links: SectionLinks.default([]),
  enabled: z.boolean(),
  /** First switched on; null while the slug may still change. */
  enabledAt: Timestamp.nullable(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Podcast = z.infer<typeof Podcast>;

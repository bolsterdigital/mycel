// What a topic looks like: its colours and its photos, in every language the same. The words are in
// the language's own directory (`../nl/`), the files in `packages/api/starter/<topic>/<key>.avif`.
// A topic without a look has no examples yet, and asking for it is refused.

import type { StarterTopic } from '../model.js';
import type { SiteDefinition } from '../runner.js';
import { natureClimate } from './nature-climate.js';

/** All photos are CC0: a site that keeps an example owes nobody anything. */
export interface TopicPhoto {
  photographer: string;
  /** The page that names the maker and the licence. */
  source: string;
}

export interface TopicLook {
  theme: NonNullable<SiteDefinition['theme']>;
  /** By key; every one goes into the site's library. */
  photos: Readonly<Record<string, TopicPhoto>>;
  /** Which photo each page opens with. */
  opens: Record<'home' | 'petition' | 'about' | 'howTo', string> & { news: [string, string] };
}

export const TOPIC_LOOKS: Readonly<Partial<Record<StarterTopic, TopicLook>>> = {
  nature_climate: natureClimate,
};

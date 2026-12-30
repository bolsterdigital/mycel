// The words the pack itself brings, per language: names, headings and the one article about the
// examples. They are the same on every site; what differs per topic is a filling. A language has
// every topic, and one without an entry has no examples yet: asking for it is refused.
// Rejected: keys in the message catalogs of `i18n/`. Those fall back to English for a missing key,
// and half a site in another language is no example; here a language is there whole or not at all.

import type { StarterArticle, StarterFilling } from './filling.js';
import type { StarterOrganisation, StarterParts, StarterTopic } from './model.js';
import { nl } from './nl/index.js';

/** Who the about page introduces. */
export type StarterPeople = 'board' | 'newsroom' | 'team';

/** An organisation we know nothing about has a team. */
export const PEOPLE_OF: Record<StarterOrganisation, StarterPeople> = {
  association: 'board',
  union_party: 'board',
  newsroom: 'newsroom',
  residents: 'team',
  company: 'team',
};

export interface TopicCopy {
  /** Whole sentences fall away with the part of the site they are about. */
  filling(parts: StarterParts): StarterFilling;
  /** Per photo of the topic, what the editor finds in the library and what a visitor hears. */
  photos: Readonly<Record<string, { filename: string; alt: string }>>;
}

export interface StarterCopy {
  slugs: Record<'petition' | 'news' | 'about' | 'howTo' | 'firstArticle' | 'secondArticle', string>;
  menus: Record<'main' | 'action', string>;
  /** The button to the petition, on the home page and in the header. */
  sign: string;
  /** The news page, and the heading above the news on the home page. */
  news: string;
  about: string;
  people: Record<StarterPeople, { heading: string; text: string }>;
  newsletter: Record<'form' | 'heading', string>;
  /** Above the article about the examples, on a site that has no news to put it between. */
  start: string;
  howTo(site: { petition: boolean; replaces: boolean }): StarterArticle;
  topics: Readonly<Record<StarterTopic, TopicCopy>>;
}

const COPY: Readonly<Record<string, StarterCopy>> = { nl };

/** The copy for `locale`, or for its language when only that is there. */
export const starterCopy = (locale: string): StarterCopy | undefined =>
  COPY[locale] ?? COPY[locale.split('-')[0]!];

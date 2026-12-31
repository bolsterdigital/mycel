// The examples a new site can start with: what the asker says, and what the site keeps of it. The
// values are an agreement with the front that asks (a hoster's own signup form), so a changed or
// removed one is a breaking change there.
// The site keeps no answers. Its one row (`site_starter`) says which examples it got and how far
// that is; who asked, what kind of organisation it is and what it wants to do stay in the job and
// go with it (docs/reference/starter.md).

import { z } from 'zod';
import { ContentType, Slug } from '../content/model.js';
import { Locale, localized } from '../i18n/locale.js';
import { Uuid } from '../util/ids.js';
import { StarterFilling } from './filling.js';

/** The `job` of the system actor that sends the examples: how an example is told from own work. */
export const STARTER_SENDER = 'starter';

/** Which set of pages. One today: a campaign with a petition, news, an about page and a signup. */
export const StarterPack = z.enum(['campaign']);
export type StarterPack = z.infer<typeof StarterPack>;

/**
 * What a site came filled with: one of our packs, or `hoster`, when its first page was placed with a
 * key of the hoster (operators/hoster-keys.ts). Nobody asks for that one; it follows from the site.
 */
export const SitePack = z.enum([...StarterPack.options, 'hoster']);
export type SitePack = z.infer<typeof SitePack>;

/** What the site is about: picks the words, the photos and the colours. */
export const StarterTopic = z.enum([
  'nature_climate',
  'housing_neighbourhood',
  'care_welfare',
  'equal_rights',
  'other',
]);
export type StarterTopic = z.infer<typeof StarterTopic>;

/** The kind of organisation: picks who the about page introduces. */
export const StarterOrganisation = z.enum([
  'association',
  'residents',
  'union_party',
  'newsroom',
  'company',
]);
export type StarterOrganisation = z.infer<typeof StarterOrganisation>;

/**
 * What the site wants to do. `donations_later` makes nothing: it tells the hoster what is coming,
 * and stays allowed here so the asking front need not split its answers.
 */
export const StarterGoal = z.enum(['petition', 'news', 'newsletter', 'donations_later']);
export type StarterGoal = z.infer<typeof StarterGoal>;

export const StarterInput = z
  .object({
    pack: StarterPack.default('campaign'),
    /** The language of the examples; one of the site's. */
    locale: Locale,
    /** The organisation: the title of the home page. */
    name: z.string().trim().min(1).max(200),
    organisation: StarterOrganisation.optional(),
    topic: StarterTopic.default('other'),
    goals: z.array(StarterGoal).max(StarterGoal.options.length).default([]),
    /** The site takes the place of another one, which then has old addresses to look after. */
    website_plan: z.enum(['first', 'replace', 'beside']).optional(),
    /** The site's own words instead of the topic's. */
    texts: StarterFilling.optional(),
  })
  .strict();
export type StarterInput = z.infer<typeof StarterInput>;

/** What a site gets ready-made. */
export type StarterParts = Record<'petition' | 'news' | 'newsletter', boolean>;

/** The parts the goals ask for; all three when they ask for none. */
export function starterParts(goals: readonly StarterGoal[]): StarterParts {
  const [petition, news, newsletter] = (['petition', 'news', 'newsletter'] as const).map((part) =>
    goals.includes(part)
  ) as [boolean, boolean, boolean];
  const none = !petition && !news && !newsletter;
  return { petition: petition || none, news: news || none, newsletter: newsletter || none };
}

/** `queued` until the worker is done with it, then `placed`, or `failed` until it is asked again. */
export const StarterState = z.enum(['queued', 'placed', 'failed']);
export type StarterState = z.infer<typeof StarterState>;

/**
 * What a team does first with a site that came filled, in the order it is shown (`steps.ts`). A
 * hoster's software reads these words, and so do the addresses of its manual: one that is changed
 * or taken away breaks both.
 */
export const FirstStep = z.enum(['view', 'branding', 'petition', 'signature', 'team', 'examples']);
export type FirstStep = z.infer<typeof FirstStep>;

/** When each step was first found done; a step nobody finished yet is not in it. */
export type FirstStepMoments = Partial<Record<FirstStep, Date>>;

/** The site's one row. */
export interface StarterRecord {
  pack: SitePack;
  locale: string;
  /** Null for `hoster`, whose words and colours are not ours to know. */
  topic: StarterTopic | null;
  state: StarterState;
  requestedAt: Date;
  /** When it was placed or failed; null while it waits. For `hoster` when its first page came. */
  settledAt: Date | null;
  steps: FirstStepMoments;
}

/** A page or article that is still as the starter, or a key of the hoster, left it. */
export const StarterExample = z.object({
  id: Uuid,
  type: ContentType,
  slug: Slug,
  title: localized(z.string()),
  defaultLocale: Locale,
});
export type StarterExample = z.infer<typeof StarterExample>;

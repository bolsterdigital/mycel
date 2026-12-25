// The default patterns of ADR 012 rule 8, long-read, photo-story and about, as pure factories
// that return a `PatternInput`. They are data like any pattern a tenant saves: `content.pattern.create`
// stores one with its own block ids and media usages, and applying it through
// `content.item.create` copies the blocks with fresh ids. The starter copy comes from the domain
// catalogs (ADR 007), one value per requested locale.
//
// A photo story needs real photos: the caller passes media ids of the tenant with their alt text
// or `decorative`, and the factory refuses to build one without a photo. Rejected: shipping a
// global example image in every tenant (an asset nobody uploaded, protected by nobody) and a
// placeholder media id (a pattern that can never be saved or applied).

import { t, type MessageKey } from '../i18n/index.js';
import { PatternInput } from './model.js';
import type { RichTextDoc } from './rich-text.js';

type Copy = Record<string, string>;

/** One catalog key in every locale. */
const copy = (locales: readonly string[], key: MessageKey): Copy =>
  Object.fromEntries(locales.map((l) => [l, t(l, key)]));

/** A rich-text value with one paragraph per key, in every locale. */
const prose = (locales: readonly string[], ...keys: MessageKey[]): Record<string, RichTextDoc> =>
  Object.fromEntries(
    locales.map((l) => [
      l,
      {
        type: 'doc' as const,
        content: keys.map((k) => ({
          type: 'paragraph' as const,
          content: [{ type: 'text' as const, text: t(l, k) }],
        })),
      },
    ])
  );

/** Prose, a pull quote, more prose: the opening of a long read. */
export function longReadPattern(locales: readonly string[] = ['nl', 'en']): PatternInput {
  return PatternInput.parse({
    name: copy(locales, 'patterns.long-read.name'),
    description: copy(locales, 'patterns.long-read.description'),
    intendedType: 'article',
    blocks: [
      {
        type: 'rich-text',
        version: 1,
        props: { content: prose(locales, 'patterns.long-read.intro', 'patterns.long-read.body') },
      },
      {
        type: 'quote',
        version: 1,
        props: {
          text: copy(locales, 'patterns.long-read.quote'),
          attribution: { name: t(locales[0] ?? 'en', 'patterns.long-read.quote-name') },
          variant: 'pullquote',
        },
      },
      {
        type: 'rich-text',
        version: 1,
        props: { content: prose(locales, 'patterns.long-read.body') },
      },
    ],
  });
}

/**
 * A page about the organisation: why it exists, what it does and who does it, as rows, for a page
 * in the frame layout, which the caller sets (a pattern holds blocks only). Each row starts
 * without an image, title beside text, so the page is right before a photo is chosen and stays
 * right when one is added. The copy says what to write, at the length that suits a row
 * (`ROW_WORDS`). Rejected: a call to action at the end, whose button needs a target nobody has
 * chosen yet, and a people grid, which needs people.
 */
export function aboutPattern(locales: readonly string[] = ['nl', 'en']): PatternInput {
  const row = (part: 'why' | 'what' | 'who' | 'join') => ({
    type: 'row',
    version: 1,
    props: {
      title: copy(locales, `patterns.about.${part}`),
      body: prose(locales, `patterns.about.${part}-text`),
    },
  });
  return PatternInput.parse({
    name: copy(locales, 'patterns.about.name'),
    description: copy(locales, 'patterns.about.description'),
    intendedType: 'page',
    blocks: [row('why'), row('what'), row('who'), row('join')],
  });
}

/** One photo of a story: a media id of the tenant plus how this use describes it. */
export interface StoryPhoto {
  mediaId: string;
  decorative: boolean;
  /** Required unless decorative; one value per locale of the pattern. */
  alt: Record<string, string> | null;
  caption?: Record<string, string>;
}

/**
 * The first photo full width, then each further photo wide with a caption and a short text in
 * between. No hero block: the item's title, lead and main image are its one header (ADR 025
 * rule 4), so the story starts with its photo. Throws without photos; alt text that does not fit
 * the schema fails the parse, so the result is always a valid pattern.
 */
export function photoStoryPattern(
  photos: readonly StoryPhoto[],
  locales: readonly string[] = ['nl', 'en']
): PatternInput {
  const [cover, ...rest] = photos;
  if (!cover) throw new Error('a photo story needs at least one photo');
  const use = (p: StoryPhoto) => ({
    mediaId: p.mediaId,
    decorative: p.decorative,
    alt: p.alt,
    ...(p.caption ? { caption: p.caption } : {}),
  });
  return PatternInput.parse({
    name: copy(locales, 'patterns.photo-story.name'),
    description: copy(locales, 'patterns.photo-story.description'),
    intendedType: 'article',
    blocks: [
      { type: 'image', version: 1, props: { ...use(cover), layout: 'full' } },
      {
        type: 'rich-text',
        version: 1,
        props: { content: prose(locales, 'patterns.photo-story.intro') },
      },
      ...rest.flatMap((p) => [
        { type: 'image', version: 1, props: { ...use(p), layout: 'wide' } },
        {
          type: 'rich-text',
          version: 1,
          props: { content: prose(locales, 'patterns.photo-story.between') },
        },
      ]),
    ],
  });
}

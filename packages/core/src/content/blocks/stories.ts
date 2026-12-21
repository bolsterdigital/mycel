// The pieces of a newsletter edition (ADR 042 rule 2): one to twelve entries that point, never
// copy. An entry is a published page or article of the same tenant (`itemId`), whose title, lead
// and featured image are read from its published revision when the block is rendered
// (`content/published/stories.ts`), or a piece elsewhere: a localised title, an optional sentence,
// an `http(s)` address and an optional image from the tenant's own library. Nothing names an image
// elsewhere: a mail that loads one from a third party tells that party who opened it. The block is
// on pages and articles too. In a file of its own because the registry file stands at its size
// ceiling. Rejected: a discriminated union per entry, which the generated no-JavaScript form
// cannot offer as one row (the entry is flat, and the refinement says which fields go together),
// and copying an internal piece's title into the block, which a correction would not reach.
import { Uuid } from '../../util/ids.js';
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { httpUrl } from '../../util/http-url.js';
import type { BlockDefinition, LocalField, PropReference, WIDTHS } from '../block-types.js';
import { EXAMPLE_IDS } from './example-ids.js';
import { IMAGE_USE, altRule } from './image-use.js';

/** The most pieces one block holds: a long edition, still one screen of cards per few scrolls. */
export const STORIES_MAX = 12;
const STORIES_WIDTHS: typeof WIDTHS = ['content', 'wide', 'full'];

export const StoryEntry = z
  .object({
    /** A page or article of this tenant; alone, without any field of an external piece. */
    itemId: Uuid.optional(),
    title: localized(z.string().min(1).max(200)).optional(),
    text: localized(z.string().min(1).max(500)).optional(),
    url: httpUrl('content.stories.url-invalid').optional(),
    /**
     * Only from the tenant's own library, in the one shape of an image use: usually decorative
     * beside the linked title, as an overview card's image is. No caption or credit on a card.
     */
    image: z
      .object({ mediaId: IMAGE_USE.mediaId, decorative: IMAGE_USE.decorative, alt: IMAGE_USE.alt })
      .strict()
      .superRefine(altRule)
      .optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.itemId) {
      if (s.title || s.text || s.url || s.image)
        ctx.addIssue({
          code: 'custom',
          message: 'content.stories.internal-only',
          path: ['itemId'],
        });
      return;
    }
    if (!s.title)
      ctx.addIssue({ code: 'custom', message: 'content.stories.title-required', path: ['title'] });
    if (!s.url)
      ctx.addIssue({ code: 'custom', message: 'content.stories.url-required', path: ['url'] });
  });
export type StoryEntry = z.infer<typeof StoryEntry>;

export const StoriesProps = z
  .object({
    stories: z
      .array(StoryEntry)
      .min(1, 'content.stories.too-few')
      .max(STORIES_MAX, 'content.stories.too-many'),
    width: z.enum(STORIES_WIDTHS).default('wide'),
  })
  .strict();

const present = (path: (string | number)[], value: object | undefined): LocalField[] =>
  value ? [{ path, value: value as Record<string, unknown>, required: true }] : [];

const elsewhere = (n: number, nl: string, en: string) => ({
  title: { nl, en },
  text: { nl: `Een stuk van elders, nummer ${n}.`, en: `A piece from elsewhere, number ${n}.` },
  url: `https://example.org/stuk-${n}`,
});

export const storiesDefinition: BlockDefinition<typeof StoriesProps, 1> = {
  version: 1,
  props: StoriesProps,
  fields: [
    {
      key: 'stories',
      kind: 'list',
      min: 1,
      max: STORIES_MAX,
      fields: [
        { key: 'itemId', kind: 'reference', to: 'item', optional: 'omit' },
        { key: 'title', kind: 'text', localized: true, optional: 'omit' },
        { key: 'text', kind: 'text', localized: true, multiline: true, optional: 'omit' },
        { key: 'url', kind: 'text', localized: false, optional: 'omit' },
        {
          key: 'image',
          kind: 'group',
          optional: 'omit',
          fields: [
            { key: 'mediaId', kind: 'media' },
            { key: 'decorative', kind: 'boolean' },
            { key: 'alt', kind: 'text', localized: true, optional: 'null' },
          ],
        },
      ],
    },
    { key: 'width', kind: 'choice', options: STORIES_WIDTHS, initial: 'wide' },
  ],
  variants: { width: STORIES_WIDTHS },
  localized: (p) =>
    p.stories.flatMap((s, i) => [
      ...present(['stories', i, 'title'], s.title),
      ...present(['stories', i, 'text'], s.text),
      ...present(['stories', i, 'image', 'alt'], s.image?.alt ?? undefined),
    ]),
  references: (p) =>
    p.stories.flatMap((s): PropReference[] => [
      ...(s.itemId ? [{ type: 'item' as const, refId: s.itemId }] : []),
      ...(s.image ? [{ type: 'media' as const, refId: s.image.mediaId }] : []),
    ]),
  examples: [
    {
      name: 'stories-mixed',
      note: 'A piece from elsewhere with an image, one of the site and one more from elsewhere.',
      props: {
        stories: [
          {
            ...elsewhere(1, 'Wat de raad besloot', 'What the council decided'),
            image: { mediaId: EXAMPLE_IDS.image, decorative: true, alt: null },
          },
          { itemId: EXAMPLE_IDS.item },
          {
            title: { nl: 'Lees het rapport', en: 'Read the report' },
            url: 'https://example.org/rapport',
          },
        ],
      },
    },
    {
      name: 'stories-content',
      props: {
        width: 'content',
        stories: [elsewhere(2, 'Een stuk van elders', 'A piece from elsewhere')],
      },
    },
    {
      name: 'stories-full',
      props: {
        width: 'full',
        stories: [
          { itemId: EXAMPLE_IDS.item },
          {
            ...elsewhere(3, 'Het interview', 'The interview'),
            image: { mediaId: EXAMPLE_IDS.image, decorative: true, alt: null },
          },
        ],
      },
    },
  ],
};

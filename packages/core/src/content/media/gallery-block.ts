// An overview or a series: `grid` shows every image at once, `carousel` one at a time on a stage.
// The editor says which of the two it is; how an image stands on the stage follows from its own
// shape (theme/blocks/gallery.css). Each image is a use like the image block's, with its own alt
// per locale. Version 1 had a `row` that scrolled sideways: a carousel without its controls, so
// it became this one (`upgradeBlockVersions`). Rejected: a row beside the two, a third shape for
// the same series; a strip of thumbnails, which the grid already is; and autoplay, which WCAG
// 2.2.2 would have us let stop.

import { z } from 'zod';
import type { BlockDefinition } from '../block-types.js';
import { EXAMPLE_IDS } from '../blocks/example-ids.js';
import { IMAGE_USE, altRule, imageFields, imageRefs, imageUseFields } from '../blocks/image-use.js';

export const GALLERY_VARIANTS = ['grid', 'carousel'] as const;
const WIDTHS = ['content', 'wide', 'full'] as const;
/** How many images one `gallery` block shows; the rest view keeps a place for each. */
export const GALLERY_ROWS = 24;

const image = {
  mediaId: EXAMPLE_IDS.image,
  decorative: false,
  alt: {
    nl: 'Demonstranten met spandoeken op het Malieveld',
    en: 'Protesters with banners on the Malieveld',
  },
};
/** With a long line of makers: what a caption takes on a phone. */
const LONG_CAPTION = {
  nl: 'De stoet vertrok om tien uur bij het buurthuis, liep langs de drie scholen die volgend jaar moeten sluiten en kwam aan het begin van de middag aan bij het stadhuis, waar de wethouder de handtekeningen in ontvangst nam en beloofde er voor de zomer op terug te komen.',
  en: 'The march left the community centre at ten, passed the three schools that are to close next year and reached the town hall early in the afternoon, where the alderman received the signatures and promised an answer before the summer.',
};

const props = z
  .object({
    variant: z.enum(GALLERY_VARIANTS).default('grid'),
    width: z.enum(WIDTHS).default('wide'),
    images: z
      .array(
        z
          .object({ ...IMAGE_USE, mediaId: z.string().guid('content.gallery.no-image') })
          .strict()
          .superRefine(altRule)
      )
      .min(2, 'content.gallery.too-few')
      .max(GALLERY_ROWS),
  })
  .strict();

export const galleryDefinition: BlockDefinition<typeof props, 2> = {
  version: 2,
  props,
  fields: [
    { key: 'images', kind: 'list', min: 2, max: GALLERY_ROWS, fields: imageUseFields },
    { key: 'variant', kind: 'choice', options: GALLERY_VARIANTS },
    { key: 'width', kind: 'choice', options: WIDTHS, initial: 'wide' },
  ],
  variants: { variant: GALLERY_VARIANTS, width: WIDTHS },
  localized: (p) => p.images.flatMap((image, i) => imageFields(['images', i], image)),
  references: (p) => p.images.flatMap(imageRefs),
  examples: [
    {
      name: 'gallery-grid',
      props: {
        images: [image, { ...image, mediaId: EXAMPLE_IDS.portrait }],
      },
    },
    {
      name: 'gallery-carousel-content',
      props: {
        variant: 'carousel',
        width: 'content',
        images: [
          { ...image, caption: { nl: 'Op het plein.', en: 'On the square.' } },
          { mediaId: EXAMPLE_IDS.portrait, decorative: true, alt: null },
          { ...image, credit: { work: null, photographer: 'Sam de Vries' } },
        ],
      },
    },
    {
      // One image without a caption, one with a long caption and a long line of makers.
      name: 'gallery-carousel-wide',
      props: {
        variant: 'carousel',
        images: [
          { ...image, caption: { nl: '', en: '' } },
          {
            ...image,
            mediaId: EXAMPLE_IDS.portrait,
            caption: LONG_CAPTION,
            credit: {
              work: {
                title: 'De lange tocht van het plein naar het stadhuis',
                maker: 'Noor Jansen',
              },
              photographer: 'Collectief Buurtfotografen Noord en Zuid',
            },
          },
        ],
      },
    },
    {
      name: 'gallery-carousel-full',
      props: {
        variant: 'carousel',
        width: 'full',
        images: [image, { ...image, mediaId: EXAMPLE_IDS.portrait }, image],
      },
    },
    {
      name: 'gallery-grid-full',
      props: {
        width: 'full',
        images: [image, { ...image, mediaId: EXAMPLE_IDS.portrait }, image],
      },
    },
  ],
};

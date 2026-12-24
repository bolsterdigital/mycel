// The `sizes` of a block image per layout, shared by the image block and the item's hero so both
// describe the same column. A float follows the container steps of base.css (brief 46C-1): half
// the reading column from 64rem, 40% of it from 40rem, the full width below. Measured on the probe
// theme at 65ch: a 734 px column gives a 367 px float at 1440 px (23rem) and 293 px at 768 px
// (18.5rem). Below the breakpoints every layout but `full` sits between two of the page's gutters,
// which `NARROW` says in the steps of that formula (base.css `--gutter`), at most a pixel under.
// The rails come from theme/layout/rails.ts.
//
// Rejected: plain `100vw` below the breakpoints. It overshot a 359 px image on a 3x phone by one
// variant step (w1280, 77 KB, where w1080 is enough). And `clamp()` in the attribute, which a
// browser that reads only `calc()` there would skip.
import { COLUMN_REM, GUTTER_REM, WIDE_REM } from '#lib/theme/layout/rails.js';

const NARROW = '(min-width: 32rem) 93.75vw, calc(100vw - 2rem)';
export const FLOAT_REM = 23;
const FLOAT = `(min-width: 64rem) ${FLOAT_REM}rem, (min-width: 40rem) 18.5rem, ${NARROW}`;
/** The wide rail between its gutters: at its full width, at the widest gutter, or narrow. */
const WIDE_FROM = `(min-width: ${WIDE_REM + 2 * GUTTER_REM.max}rem)`;
const BELOW_WIDE = `(min-width: 64rem) calc(100vw - ${2 * GUTTER_REM.max}rem), ${NARROW}`;

export const IMAGE_SIZES = {
  content: `(min-width: 48rem) ${COLUMN_REM}rem, ${NARROW}`,
  wide: `${WIDE_FROM} ${WIDE_REM}rem, ${BELOW_WIDE}`,
  full: '100vw',
  'float-left': FLOAT,
  'float-right': FLOAT,
} as const;

export type ImageLayout = keyof typeof IMAGE_SIZES;

// A gallery has at least two images, so in the grid one is at most half its column above the
// narrow step, whatever the number of images; a row shows most of one at a time.
export const GALLERY_SIZES = {
  grid: {
    content: `(min-width: 48rem) ${COLUMN_REM / 2}rem, ${NARROW}`,
    wide: `${WIDE_FROM} ${WIDE_REM / 2}rem, ${BELOW_WIDE}`,
    full: `(min-width: 32rem) 50vw, 100vw`,
  },
  row: 'min(85vw, 28rem)',
} as const;

// A card in a grid of them: at its widest just before the grid makes room for one more.
export const CARD_SIZES = {
  content: '(min-width: 48rem) 20rem, 100vw',
  wide: '(min-width: 48rem) 24rem, 100vw',
  full: '(min-width: 48rem) 24rem, 100vw',
} as const;

// The lead story of an opening: two thirds of the rail beside the headlines, once the block has
// room for two columns (overview.css), else the whole rail.
export const LEAD_STORY_SIZES = {
  content: IMAGE_SIZES.content,
  wide: `${WIDE_FROM} ${Math.ceil((WIDE_REM * 2) / 3)}rem, (min-width: 51.2rem) 62vw, ${NARROW}`,
  full: '(min-width: 48rem) 66vw, 100vw',
} as const;

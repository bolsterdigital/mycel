// The `sizes` of a block image per layout, shared by the image block and the item's hero so both
// describe the same column. A float follows the container steps of base.css (brief 46C-1): half
// the reading column from 64rem, 40% of it from 40rem, the full width below. Measured on the probe
// theme at 65ch: a 734 px column gives a 367 px float at 1440 px (23rem) and 293 px at 768 px
// (18.5rem). Below the breakpoints every layout but `full` sits between two of the page's gutters,
// which `NARROW` says in the steps of that formula (base.css `--gutter`), at most a pixel under.
// The rails come from theme/layout/rails.ts; `wide` is another rail on a page in the frame layout
// (ADR 025, amended 2026-12-24), so a caller asks for the sizes of its page: `sizesOf(layout)`.
//
// Rejected: plain `100vw` below the breakpoints. It overshot a 359 px image on a 3x phone by one
// variant step (w1280, 77 KB, where w1080 is enough). And `clamp()` in the attribute, which a
// browser that reads only `calc()` there would skip.
import {
  COLUMN_REM,
  FRAME_REM,
  GUTTER_REM,
  HALF_GAP_REM,
  WIDE_REM,
} from '#lib/theme/layout/rails.js';
import type { RenderModel } from './model.js';

const NARROW = '(min-width: 32rem) 93.75vw, calc(100vw - 2rem)';
/** The square image of a recent story in an opening (theme/overview.css). */
export const RECENT_STORY_REM = 6;
/** The square cover in a `podcast` block: beside the text, or small beside the name. The block
 *  measures itself from 40rem, which a page of 42.7rem gives it (theme/blocks/podcast.css). */
export const PODCAST_COVER_SIZES = '(min-width: 42.7rem) 14.5rem, 6rem';
export const FLOAT_REM = 23;
const FLOAT = `(min-width: 64rem) ${FLOAT_REM}rem, (min-width: 40rem) 18.5rem, ${NARROW}`;
const BELOW_WIDE = `(min-width: 64rem) calc(100vw - ${2 * GUTTER_REM.max}rem), ${NARROW}`;

// The card grid (theme/layout/card-grid.css): three cards beside each other from a grid of 54rem,
// two from 35.5rem. On the page's rails that is a page of 57.6rem and 37.9rem, and a card is then
// at most 31% and 46% of it.
const CARDS_BELOW = `(min-width: 57.6rem) 31vw, (min-width: 37.9rem) 46vw, ${NARROW}`;

/** A person's portrait is a square: small beside the text of a row, larger on their own page
 *  (theme/blocks/people.css). */
export const PORTRAIT_REM = { row: 4.5, page: 8.5, pageNarrow: 5.5 } as const;
export const PERSON_PAGE_SIZES = `(min-width: 42.7rem) ${PORTRAIT_REM.page}rem, ${PORTRAIT_REM.pageNarrow}rem`;
/** A landscape photo fills the square from its height, so its file is wider than the square: by its
 *  ratio, up to twice, or a face is a third too soft on a sharp screen. */
export const portraitSizes = (sizes: string, photo: { width: number; height: number }) => {
  const ratio = Math.min(2, photo.width / photo.height);
  return ratio <= 1
    ? sizes
    : sizes
        .split(', ')
        .map((step) => step.replace(/\S+$/, (length) => `calc(${ratio.toFixed(2)} * ${length})`))
        .join(', ');
};

/** The shape of an image in a row, which decides how wide its box is (theme/blocks/row.css). */
export type RowShape = 'landscape' | 'square' | 'portrait';
/** Nearly square counts as square, on both sides: a box of another shape would cut a third off. */
export const rowShape = ({ width, height }: { width: number; height: number }): RowShape =>
  width / height > 1.15 ? 'landscape' : width / height < 0.87 ? 'portrait' : 'square';

// The widest box of a row's image under its text, and its share of the half beside the text.
const ROW_BOX = {
  landscape: { rem: 35, share: 1 },
  square: { rem: 28, share: 0.75 },
  portrait: { rem: 24, share: 0.6 },
} as const;
/** Under the text, as on a phone: the page inside its gutter until the box has its own width. */
const rowUnder = ({ rem }: { rem: number }) =>
  `(min-width: ${rem + 2.4}rem) ${rem}rem, ${rem > 30 ? NARROW : 'calc(100vw - 2rem)'}`;
/** Beside the text, on the frame: half of it without the gap, which grows until 88.9rem. */
const rowBeside = (box: { rem: number; share: number }) => {
  const rem = (n: number) => Number((n * box.share).toFixed(2));
  return [
    `(min-width: 88.9rem) ${rem((FRAME_REM - HALF_GAP_REM.max) / 2)}rem`,
    `(min-width: 60rem) calc(${rem(47.75)}vw - ${rem(GUTTER_REM.max)}rem)`,
    rowUnder(box),
  ].join(', ');
};

/** How an image stands on the stage of a carousel (theme/blocks/gallery.css): it fills it or stands
 *  on it whole. From 5:4 to 16:9 the cut on a stage of 3:2 takes a sixth at most. */
export type StageFit = 'fill' | 'whole';
export const stageFit = ({ width, height }: { width: number; height: number }): StageFit =>
  width / height >= 1.25 && width / height <= 1.78 ? 'fill' : 'whole';
/** A portrait makes the stage square on a phone. */
export const isTall = ({ width, height }: { width: number; height: number }) =>
  rowShape({ width, height }) === 'portrait';

/** The width of an image on the stage, as shares of the rail: all of it, unless it stands whole and
 *  is narrower than the stage, which is square under 40rem when the series has a portrait. */
function stageSizes(rail: { from: string[]; medium: string; narrow: string }) {
  return (image: { width: number; height: number }, tall: boolean) => {
    const ratio = stageFit(image) === 'fill' ? Infinity : image.width / image.height;
    const of = (length: string, stage: number) =>
      ratio < stage
        ? `calc(${(ratio / stage).toFixed(3)} * ${length})`
        : length.startsWith('(')
          ? `calc${length}`
          : length;
    return [
      ...rail.from.map((step) => {
        const [, condition, length] = /^(\(.+?\)) (.+)$/.exec(step)!;
        return `${condition} ${of(length!, 1.5)}`;
      }),
      `(min-width: 40rem) ${of(rail.medium, 1.5)}`,
      of(rail.narrow, tall ? 1 : 1.5),
    ].join(', ');
  };
}
const INSIDE = { medium: '93.75vw', narrow: '(100vw - 2rem)' };

function sizesOn(wideRem: number) {
  const row = wideRem === FRAME_REM ? rowBeside : rowUnder;
  /** The rail between its gutters: at its full width, at the widest gutter, or narrow. */
  const from = `(min-width: ${wideRem + 2 * GUTTER_REM.max}rem)`;
  const image = {
    content: `(min-width: 48rem) ${COLUMN_REM}rem, ${NARROW}`,
    wide: `${from} ${wideRem}rem, ${BELOW_WIDE}`,
    full: '100vw',
    'float-left': FLOAT,
    'float-right': FLOAT,
  } as const;
  return {
    image,
    // A gallery has at least two images, so in the grid one is at most half its column above the
    // narrow step, whatever the number of images; the carousel shows one at a time.
    gallery: {
      grid: {
        content: `(min-width: 48rem) ${COLUMN_REM / 2}rem, ${NARROW}`,
        wide: `${from} ${wideRem / 2}rem, ${BELOW_WIDE}`,
        full: `(min-width: 32rem) 50vw, 100vw`,
      },
      carousel: {
        content: stageSizes({ from: [`(min-width: 48rem) ${COLUMN_REM}rem`], ...INSIDE }),
        wide: stageSizes({
          from: [`${from} ${wideRem}rem`, `(min-width: 64rem) (100vw - ${2 * GUTTER_REM.max}rem)`],
          ...INSIDE,
        }),
        full: stageSizes({ from: [], medium: '100vw', narrow: '100vw' }),
      },
    },
    // The image of a row: beside the text on a page in the frame layout, under it elsewhere.
    row: {
      landscape: row(ROW_BOX.landscape),
      square: row(ROW_BOX.square),
      portrait: row(ROW_BOX.portrait),
    },
    // One of three on the rail; the reading column holds two.
    card: {
      content: `(min-width: 48rem) 21.5rem, (min-width: 37.9rem) 46vw, ${NARROW}`,
      wide: `${from} ${((wideRem - 3) / 3).toFixed(1)}rem, ${CARDS_BELOW}`,
      full: '(min-width: 54rem) 33vw, (min-width: 35.5rem) 50vw, 100vw',
    },
    // The portraits of a people grid: three beside each other from a grid of 31.5rem, four from
    // 42.5rem, five from 53.5rem, and rows with a small one below that and beside a bio.
    people: {
      rows: `${PORTRAIT_REM.row}rem`,
      grid: [
        `${from} ${((wideRem - 6) / 5).toFixed(1)}rem`,
        '(min-width: 57.1rem) 17.5vw',
        '(min-width: 45.4rem) 21.5vw',
        '(min-width: 33.6rem) 29vw',
        `${PORTRAIT_REM.row}rem`,
      ].join(', '),
    },
    // The lead story of an opening: two thirds of the rail beside the headlines, once the block
    // has room for two columns (overview.css), else the whole rail.
    leadStory: {
      content: image.content,
      wide: `${from} ${Math.ceil((wideRem * 2) / 3)}rem, (min-width: 51.2rem) 62vw, ${NARROW}`,
      full: '(min-width: 48rem) 66vw, 100vw',
    },
    // A recent story beside or under the lead: a square of this size at every width
    // (overview.css), so a phone does not fetch a card's file for it.
    recentStory: `${RECENT_STORY_REM}rem`,
  } as const;
}

const READING = sizesOn(WIDE_REM);
const FRAME = sizesOn(FRAME_REM);

export type ImageLayout = keyof typeof READING.image;

/** The sizes on a page of this layout; without one it is a reading page. */
export const sizesOf = (layout: RenderModel['layout']): typeof READING | typeof FRAME =>
  layout === 'frame' ? FRAME : READING;

// The widths of the public page in rem, in one place. base.css declares the same numbers as
// custom properties, because a stylesheet cannot import them; rails.test.ts holds the two together.
// What describes a rail outside CSS reads it here: an image's `sizes`, the lightbox and the
// browser tests.
//
// How they relate: twelve columns of 5.5rem with 1.5rem between them make the frame of 82.5rem.
// Ten of them are the wide rail, seven the reading column at its default measure, four one of
// three cards and three one of four. It explains the numbers; the CSS has no column system, a grid
// divides the room it gets. The reading column is the theme's `measure`, so it is no number here.
// Rejected: the wide rail at the frame's width, on which a 3:2 image in an article is taller than
// a laptop screen.

/** The site's frame: header, footer and what belongs to the site rather than to the item. */
export const FRAME_REM = 82.5;
/** What breaks out of the reading column of an item. */
export const WIDE_REM = 68;
/** The item's title, whose larger font runs wider than its text. */
export const TITLE_REM = 52;
/** The reading column as an image's `sizes` assumes it: a theme sets its own measure in `ch`,
 *  which only the page can resolve, and the usual ones stand close to this. */
export const COLUMN_REM = 44;
/** The page's gutter: 1rem on a phone, 3.125% of the page from 32rem, 2rem from 64rem. */
export const GUTTER_REM = { min: 1, max: 2 } as const;
/** Between the two halves of the frame on a page in the frame layout (wide-page.css). */
export const HALF_GAP_REM = { min: 2, max: 4 } as const;

/** A rail in CSS px at the default root size. */
export const railPx = (rem: number) => rem * 16;

// What a topic looks like: its colours and its photos, in every language the same. The words are in
// the language's own directory (`../nl/`), the files in `packages/api/starter/<topic>/<key>.avif`.
// Looks differ in nothing else. The type and the chrome are one choice for all of them, so a page
// that holds together for one topic does so for every topic, and whoever puts in a logo and colours
// of their own starts from something plain.
// Every text pair reads at Lc 75 (APCA) besides the 4.5:1 the theme itself refuses to go below: on a
// dark page that takes a lighter grey and lighter links than 4.5:1 would.

import type { MediaFocal } from '../../media/model.js';
import type { Palette, ThemeMode } from '../../theme/model.js';
import type { SiteDefinition } from '../runner.js';

/** All photos are CC0: a site that keeps an example owes nobody anything. */
export interface TopicPhoto {
  photographer: string;
  /** The page that names the maker and the licence. */
  source: string;
  /**
   * What stays in view when a frame has another shape than the photo. Without it a page header
   * shows the photo whole, with a bar above and below it on a wide screen.
   */
  focal: MediaFocal;
}

export interface TopicLook {
  theme: NonNullable<SiteDefinition['theme']> & { palettes: Record<ThemeMode, Palette> };
  /** By key; every one goes into the site's library. */
  photos: Readonly<Record<string, TopicPhoto>>;
  /** Which photo each page opens with. */
  opens: Record<'home' | 'petition' | 'about' | 'howTo', string> & { news: [string, string] };
}

type Colours = Omit<Palette, 'warning'>;

/** A theme in these colours; a warning looks the same on every site. */
export const coloured = (light: Colours, dark: Colours): TopicLook['theme'] => ({
  palettes: {
    light: { ...light, warning: { foreground: '#1b1b1f', background: '#fbe2b4' } },
    dark: { ...dark, warning: { foreground: '#fbe2b4', background: '#4a3000' } },
  },
  headingFont: 'inter',
  bodyFont: 'inter',
  dropCap: 'off',
  chrome: { header: 'surface', footer: 'primary' },
});

/** A file on Wikimedia Commons, where every file states a licence of its own. */
export const onCommons = (
  photographer: string,
  file: string,
  x: number,
  y: number
): TopicPhoto => ({
  photographer,
  source: `https://commons.wikimedia.org/wiki/File:${file}`,
  focal: { x, y },
});

/** A photo in the WordPress Photo Directory, which takes in nothing but CC0. */
export const inPhotoDirectory = (
  photographer: string,
  id: string,
  x: number,
  y: number
): TopicPhoto => ({
  photographer,
  source: `https://wordpress.org/photos/photo/${id}/`,
  focal: { x, y },
});

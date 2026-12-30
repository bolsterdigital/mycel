// What the photo grid of a gallery reads from its form: the photos in their order, what each one
// says to someone who cannot see it, and where the screen comes back after a button of the grid
// did its work on the server. Pure, so the words and the landing are checked without a browser.

import type { Arranged } from '#lib/editor/block-form.js';
import type { MediaChoice } from '../../media-choice.js';
import { thumbPath } from '../thumb.js';

/** One photo of the grid: its row in the form, its file and its description on this screen. */
export interface Photo {
  index: number;
  id: string;
  alt: string;
  decorative: boolean;
  /** It names its own maker and source instead of the file's. */
  credited: boolean;
}

/** The photos of the posted list `list`, described in the one locale the screen shows. */
export function photosOf(
  values: Readonly<Record<string, string>>,
  list: string,
  locale: string
): Photo[] {
  return Array.from({ length: Number(values[`${list}.rows`]) || 0 }, (_, index) => ({
    index,
    id: values[`${list}.${index}.mediaId`] ?? '',
    alt: values[`${list}.${index}.alt.${locale}`] ?? '',
    decorative: values[`${list}.${index}.decorative`] === 'on',
    credited: values[`${list}.${index}.credit.present`] === 'on',
  }));
}

/** A photo nobody described and nobody called decorative: a signal, never a refusal (ADR 020 rule 3). */
export const undescribed = (photo: Pick<Photo, 'alt' | 'decorative'>): boolean =>
  !photo.decorative && !photo.alt.trim();

/** Where a photo's crop keeps its focus, as the classes of base.css: the admin has no inline styles. */
export const focalClass = (choice: MediaChoice | undefined): string =>
  choice?.focal
    ? `fx-${Math.round(choice.focal.x * 10)} fy-${Math.round(choice.focal.y * 10)}`
    : '';

/** The picture of a photo: the thumbnail, or null when the file is gone or out of this reader's reach. */
export const thumbOf = (base: string, choice: MediaChoice | undefined): string | null =>
  choice?.thumb ? thumbPath(base, choice.id) : null;

/** The control that has the focus when the form comes back, and the menu that stays open for it. */
export type Landing =
  | { on: 'describe' | 'choose' }
  | { on: 'photo'; index: number }
  | { on: 'menu'; index: number; step: 'earlier' | 'later' };

/**
 * Where the work goes on after a button of the grid: added photos want their descriptions, a moved
 * photo may move again, a dragged one has the focus at the place it was dropped, and after a
 * removal it is the photo that took its place. Nothing when the grid was not what the button
 * arranged.
 */
export function landingOf(
  arranged: Arranged | undefined,
  list: string,
  photos: readonly Photo[]
): Landing | null {
  if (arranged?.list !== list) return null;
  const last = photos.length - 1;
  if (last < 0) return { on: 'choose' };
  if (arranged.step === 'pick') return { on: photos.some(undescribed) ? 'describe' : 'choose' };
  if (arranged.step === 'remove')
    return { on: 'photo', index: Math.min(Math.max(arranged.at, 0), last) };
  if (arranged.step === 'to') {
    const place = arranged.to ?? -1;
    return place >= 0 && place <= last ? { on: 'photo', index: place } : null;
  }
  const moved = (['earlier', 'later'] as const).find((step) => step === arranged.step);
  const index = arranged.at + (moved === 'earlier' ? -1 : 1);
  if (!moved || index < 0 || index > last) return null;
  // At either end the button it was moved with is gone; the other one is still there.
  return { on: 'menu', index, step: index === 0 ? 'later' : index === last ? 'earlier' : moved };
}

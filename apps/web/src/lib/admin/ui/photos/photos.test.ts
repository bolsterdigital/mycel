// What the photo grid says about each photo and where it puts the focus after one of its buttons
// (docs/architecture/admin-patterns.md § Photo grid), without a browser.
import { describe, expect, it } from 'vitest';
import { nearest } from './drag.js';
import { focalClass, landingOf, photosOf, thumbOf, undescribed } from './photos.js';

const LIST = 'b.g.p.images';
const values = {
  [`${LIST}.rows`]: '3',
  [`${LIST}.0.mediaId`]: 'a',
  [`${LIST}.0.alt.nl`]: 'Het plein',
  [`${LIST}.1.mediaId`]: 'b',
  [`${LIST}.1.alt.nl`]: '  ',
  [`${LIST}.1.alt.en`]: 'The square',
  [`${LIST}.2.mediaId`]: 'c',
  [`${LIST}.2.decorative`]: 'on',
};
const photos = photosOf(values, LIST, 'nl');

describe('the photos of a form', () => {
  it('are its rows, described in the language of the screen', () => {
    expect(photos.map((photo) => photo.id)).toEqual(['a', 'b', 'c']);
    // A description in another language is none here; one called decorative needs none.
    expect(photos.map(undescribed)).toEqual([false, true, false]);
    expect(photosOf({}, LIST, 'nl')).toEqual([]);
  });

  it('show the thumbnail on the focal point, and nothing for a file that is gone', () => {
    const choice = { id: 'a', label: 'a.jpg', thumb: true };
    expect(thumbOf('/admin/site', choice)).toBe('/admin/site/media/a/thumb');
    expect(thumbOf('/admin/site', { ...choice, thumb: false })).toBeNull();
    expect(thumbOf('/admin/site', undefined)).toBeNull();
    expect(focalClass({ ...choice, focal: { x: 0.26, y: 1 } })).toBe('fx-3 fy-10');
    expect(focalClass(choice)).toBe('');
  });
});

describe('the focus after a button of the grid', () => {
  const landing = (step: string, at: number, shown = photos, list = LIST) =>
    landingOf({ list, step, at, left: [] }, LIST, shown);

  it('goes to describing after photos were added, or to adding when all have words', () => {
    expect(landing('pick', 0)).toEqual({ on: 'describe' });
    expect(landing('pick', 0, [photos[0]!, photos[2]!])).toEqual({ on: 'choose' });
    expect(landing('pick', 0, [])).toEqual({ on: 'choose' });
  });

  it('stays on the photo that moved, on the button that can move it on', () => {
    expect(landing('later', 0)).toEqual({ on: 'menu', index: 1, step: 'later' });
    expect(landing('later', 1)).toEqual({ on: 'menu', index: 2, step: 'earlier' });
    expect(landing('earlier', 1)).toEqual({ on: 'menu', index: 0, step: 'later' });
    // Of two, the last place has only the way back, and a photo cannot leave the list.
    expect(landing('earlier', 0)).toBeNull();
    expect(landing('later', 2)).toBeNull();
  });

  it('is on a dragged photo, at the place it was dropped', () => {
    const dropped = (to?: number) =>
      landingOf(
        { list: LIST, step: 'to', at: 0, ...(to === undefined ? {} : { to }), left: [] },
        LIST,
        photos
      );
    expect(dropped(2)).toEqual({ on: 'photo', index: 2 });
    expect(dropped(0)).toEqual({ on: 'photo', index: 0 });
    // A place the list does not have moved nothing.
    expect([dropped(3), dropped(-1), dropped()]).toEqual([null, null, null]);
  });

  it('goes to the photo that took the place of a removed one', () => {
    expect(landing('remove', 1)).toEqual({ on: 'photo', index: 1 });
    expect(landing('remove', 3)).toEqual({ on: 'photo', index: 2 });
    expect(landing('remove', 0, [])).toEqual({ on: 'choose' });
  });

  it('is left alone after any other button', () => {
    expect(landing('remove', 1, photos, 'b.other.p.images')).toBeNull();
    expect(landing('', -1)).toBeNull();
    expect(landingOf(undefined, LIST, photos)).toBeNull();
  });
});

describe('the place a dragged photo hangs over', () => {
  // Five photos in rows of three, with the gaps of the grid.
  const places = [0, 1, 2, 3, 4].map((i) => ({ x: (i % 3) * 170, y: Math.floor(i / 3) * 200 }));

  it('is the one its corner is nearest to, from halfway on', () => {
    expect(places.map((place) => nearest(places, place))).toEqual([0, 1, 2, 3, 4]);
    expect([nearest(places, { x: 80, y: 0 }), nearest(places, { x: 90, y: 0 })]).toEqual([0, 1]);
    expect(nearest(places, { x: 10, y: 110 })).toBe(3);
  });

  it('is the last photo in the empty end of the last row, and the first above the grid', () => {
    expect(nearest(places, { x: 400, y: 260 })).toBe(4);
    expect(nearest(places, { x: -90, y: -300 })).toBe(0);
  });
});

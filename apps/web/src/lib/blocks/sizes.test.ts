import { describe, expect, it } from 'vitest';
import { isTall, PERSON_PAGE_SIZES, portraitSizes, sizesOf, stageFit } from './sizes.js';

const of = (ratio: number) => ({ width: Math.round(ratio * 1000), height: 1000 });

describe('an image on the stage of a carousel', () => {
  it('fills it from 5:4 to 16:9 and stands on it whole outside that', () => {
    for (const ratio of [5 / 4, 4 / 3, 3 / 2, 16 / 9]) expect(stageFit(of(ratio))).toBe('fill');
    for (const ratio of [2 / 3, 1, 1.2, 1.85, 3]) expect(stageFit(of(ratio))).toBe('whole');
    // The sizes a camera and a phone really write.
    expect(stageFit({ width: 1366, height: 768 })).toBe('fill');
  });

  it('makes the stage square on a phone for a portrait, not for a square', () => {
    expect(isTall(of(4 / 5))).toBe(true);
    expect(isTall(of(1))).toBe(false);
  });

  it('asks for the width the photo has on the stage, not the width of the stage', () => {
    const { wide, full } = sizesOf('frame').gallery.carousel;
    expect(wide(of(3 / 2), false)).toBe(
      '(min-width: 86.5rem) 82.5rem, (min-width: 64rem) calc(100vw - 4rem), ' +
        '(min-width: 40rem) 93.75vw, calc(100vw - 2rem)'
    );
    // A 2:3 portrait is 4/9 of a 3:2 stage, and 2/3 of the square one on a phone.
    expect(full(of(2 / 3), true)).toBe(
      '(min-width: 40rem) calc(0.445 * 100vw), calc(0.667 * 100vw)'
    );
    expect(wide(of(3), false)).toBe(wide(of(3 / 2), false));
  });
});

describe('the square portrait of a person', () => {
  const { grid, rows } = sizesOf(undefined).people;

  it('asks for the width of the square for a square or standing photo', () => {
    for (const ratio of [1, 2 / 3]) {
      expect(portraitSizes(rows, of(ratio))).toBe('4.5rem');
      expect(portraitSizes(grid, of(ratio))).toBe(grid);
    }
  });

  it('asks for the width a landscape photo is cut from, up to twice the square', () => {
    expect(portraitSizes(rows, of(3 / 2))).toBe('calc(1.50 * 4.5rem)');
    expect(portraitSizes(PERSON_PAGE_SIZES, of(4))).toBe(
      '(min-width: 42.7rem) calc(2.00 * 8.5rem), calc(2.00 * 5.5rem)'
    );
    expect(portraitSizes(grid, of(3 / 2))).toBe(
      '(min-width: 72rem) calc(1.50 * 12.4rem), (min-width: 57.1rem) calc(1.50 * 17.5vw), ' +
        '(min-width: 45.4rem) calc(1.50 * 21.5vw), (min-width: 33.6rem) calc(1.50 * 29vw), ' +
        'calc(1.50 * 4.5rem)'
    );
  });
});

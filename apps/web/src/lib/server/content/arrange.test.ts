// The photos ticked in a gallery's library, as the `arrange` action reads them from a form nobody
// checked. What it does with them is in block-form.test.ts, the action itself in the browser tests.
import { describe, expect, it } from 'vitest';
import { pickName, pickOrderName } from '#lib/editor/block-form.js';
import { ticked } from './arrange.js';

const LIST = 'new.p.images';
const id = (n: number) => `01900000-0000-7000-8000-00000000d00${n}`;
const form = (ids: string[], order?: string[]) => {
  const data = new FormData();
  for (const value of ids) data.append(pickName(LIST), value);
  if (order) data.set(pickOrderName(LIST), order.join(','));
  return data;
};

describe('ticked photos', () => {
  it('come in the order they were ticked, and without a script in that of the library', () => {
    expect(ticked(form([id(1), id(2), id(3)], [id(3), id(1), id(2)]), LIST)).toEqual([
      id(3),
      id(1),
      id(2),
    ]);
    expect(ticked(form([id(1), id(2), id(3)]), LIST)).toEqual([id(1), id(2), id(3)]);
    // The order names no photo by itself: only a ticked box adds one.
    expect(ticked(form([id(2), id(1)], [id(9), id(1)]), LIST)).toEqual([id(1), id(2)]);
  });

  it('are ids of files, of this list', () => {
    expect(ticked(form(['', 'x', `${id(1)} `, id(2)]), LIST)).toEqual([id(2)]);
    expect(ticked(form([id(2)]), 'b.other.p.images')).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { initials } from './initials.js';

describe('initials', () => {
  it.each([
    ['Ravi Ramdin', 'RR'],
    ['Joris van der Meer', 'JM'],
    ['Samira el Idrissi', 'SI'],
    ['Jet Kooijman-van den Heuvel', 'JK'],
    ['Marie-Louise Bakker', 'MB'],
    ['Jan Peter Balkenende', 'JB'],
    ['Émile ’t Hart', 'ÉH'],
    ['Madonna', 'M'],
    ['bell hooks', 'BH'],
    ['李 小龙', '李小'],
    ['  ', ''],
  ])('%s is %s', (name, letters) => expect(initials(name)).toBe(letters));
});

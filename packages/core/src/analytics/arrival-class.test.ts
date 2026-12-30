// What a pageview reports of a visit (ADR 044 rule 8), beside what the server keeps of the same one:
// the same class, with `direct` as no source and an edition as its class alone. `arrival.test.ts`
// has every class; the web's `analytics.test.ts` runs the script that calls this in a browser.
import { describe, expect, it } from 'vitest';
import { exampleId } from '../util/ids.js';
import { arrivalClassOf, reportedClass } from './arrival-class.js';

const EDITION = exampleId(0xed);
const PAGE = 'https://actie.example/teken';
const OWN = ['actie.mycel.site'];

describe('the class a pageview reports', () => {
  it.each([
    ['https://www.google.nl/search?q=geheim', PAGE, 'search'],
    ['https://t.co/abc', PAGE, 'social'],
    ['https://www.krant.example/', PAGE, 'website'],
    ['https://t.co/abc', `${PAGE}?utm_source=geheim`, 'tagged'],
    ['', PAGE, null],
    ['android-app://com.google.android.gm/', PAGE, null],
    ['https://www.actie.example/', PAGE, null],
    ['https://actie.mycel.site/nieuws', PAGE, null],
  ])('from %s at %s is %s, as the server says', (referrer, address, expected) => {
    const visit = { referrer, url: new URL(address) };
    expect(reportedClass(visit, OWN)).toBe(expected);
    const kept = arrivalClassOf({
      ...visit,
      sentEdition: null,
      isOwnHost: (host) => ['www.actie.example', ...OWN].includes(host),
    });
    expect(kept?.class === 'direct' ? null : (kept?.class ?? null)).toBe(expected);
  });

  it('says that there was an edition, never which', () => {
    const at = (id: string) =>
      reportedClass({ referrer: '', url: new URL(`${PAGE}?edition=${id}`) }, OWN);
    expect(at(EDITION)).toBe('edition');
    expect(at('7')).toBeNull();
  });
});

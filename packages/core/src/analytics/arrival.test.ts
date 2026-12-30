// Which class a visit gets (ADR 044 rule 5) and what of a claimed arrival is accepted (rule 4).
// `packages/db/src/supporters/arrivals.test.ts` follows a stored one through both adapters.
import { describe, expect, it } from 'vitest';
import { exampleId } from '../util/ids.js';
import { arrivalClassOf } from './arrival-class.js';
import { Arrival, arrivalText, parseArrivalText } from './arrival.js';

const EDITION = exampleId(0xed);
const PAGE = 'https://actie.example/teken';

const classOf = (referrer: string | null, address = PAGE, sentEdition: string | null = null) =>
  arrivalClassOf({
    referrer,
    url: new URL(address),
    isOwnHost: (host) => host === 'www.actie.example' || host === 'actie.mycel.site',
    sentEdition,
  });

describe('the class of a visit', () => {
  it.each([
    ['https://www.google.com/', 'search'],
    ['https://www.google.nl/search?q=geheim', 'search'],
    ['https://google.co.uk/', 'search'],
    ['https://nl.search.yahoo.com/', 'search'],
    ['https://duckduckgo.com', 'search'],
    ['https://www.bing.com./', 'search'],
    ['https://l.facebook.com/l.php?u=x', 'social'],
    ['https://t.co/abc', 'social'],
    ['https://mastodon.nl/@iemand', 'social'],
    ['https://www.krant.example/artikel', 'website'],
    // A name that only looks like a known one, and the mail of a search company.
    ['https://notbing.com/', 'website'],
    ['https://google.com.evil.example/', 'website'],
    ['https://mail.google.com/', 'website'],
    ['http://192.0.2.1/', 'website'],
    // Nothing a server can read a web host from.
    [null, 'direct'],
    ['', 'direct'],
    ['about:client', 'direct'],
    ['android-app://com.google.android.gm/', 'direct'],
    ['geen adres', 'direct'],
  ])('reads %s as %s', (referrer, expected) => {
    expect(classOf(referrer)).toEqual({ class: expected });
  });

  it('stores nothing for a visitor who came from another page of the site', () => {
    for (const own of [
      'https://actie.example/',
      'https://www.actie.example/nieuws',
      'https://actie.mycel.site/',
    ])
      expect(classOf(own, `${PAGE}?utm_source=x`)).toBeNull();
  });

  it('puts an edition first and a campaign link before the referring site', () => {
    expect(classOf('https://www.google.com/', `${PAGE}?utm_source=x`, EDITION)).toEqual({
      class: 'edition',
      editionId: EDITION,
    });
    for (const name of ['utm_source', 'UTM_Campaign', 'utm_whatever'])
      expect(classOf('https://t.co/a', `${PAGE}?${name}=geheim`)).toEqual({ class: 'tagged' });
    // A click id alone says nothing the referrer does not.
    expect(classOf('https://l.facebook.com/', `${PAGE}?fbclid=1`)).toEqual({ class: 'social' });
  });
});

describe('the text of the hidden field', () => {
  it('reads back what it writes', () => {
    const all: Arrival[] = [
      { class: 'edition', editionId: EDITION },
      ...(['search', 'social', 'website', 'tagged', 'direct'] as const).map((c) => ({ class: c })),
    ];
    for (const arrival of all) expect(parseArrivalText(arrivalText(arrival))).toEqual(arrival);
  });

  it.each([
    '',
    'unknown',
    'Search',
    'edition',
    'edition:',
    'edition:7',
    `search:${EDITION}`,
    `edition:${EDITION}:x`,
    'https://www.google.com/search?q=geheim',
    '<script>',
  ])('reads %j as none', (text) => {
    expect(parseArrivalText(text)).toBeNull();
  });
});

// The announcement bar's model (ADR 045 rules 3 and 11): the words a bar gets from the front, the
// rounding that never says more than there is, and an event's date on the site's own clock. Which
// bar a site shows is core's (`announcements/service.test.ts`); that a page renders this model,
// and on which pages, is the browser flow `e2e/lib/announcement/`.

import type { ResolvedAnnouncement } from '@mycel/core';
import { describe, expect, it } from 'vitest';
import { announcementBar, opensPage, roundedDown, type AnnouncementTally } from './announcement.js';

const resolved = (more: Partial<ResolvedAnnouncement> = {}): ResolvedAnnouncement => ({
  id: '00000000-0000-4000-8000-0000000000b1',
  kind: 'petition',
  label: null,
  text: 'Red het park',
  action: null,
  target: { kind: 'url', href: '/teken' },
  campaignId: null,
  eventStartsAt: null,
  ...more,
});
const people = (participants: number) => ({ participants, raised: null });
const euros = (amount: number) => ({ participants: 1, raised: { amount, currency: 'EUR' } });
/** Without the narrow or plain no-break spaces `Intl` puts in a figure. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
const count = (
  tally: Parameters<typeof announcementBar>[2],
  locale = 'nl',
  kind: ResolvedAnnouncement['kind'] = 'petition'
) => announcementBar(resolved({ kind }), '/teken', tally, locale).device as AnnouncementTally;
/** The tiles as someone sees them: a gap before a new group, and the plus. */
const seen = ({ unit, digits, more }: AnnouncementTally) =>
  `${unit ?? ''}${digits.map((d) => (d.group ? ' ' : '') + d.digit).join('')}${more ? '+' : ''}`;

describe('the words of a bar', () => {
  it('has a label and action for every kind of target, in both languages', () => {
    const words = (locale: string) =>
      (['petition', 'signup', 'fundraiser', 'event', 'article', 'page', 'url'] as const).map(
        (kind) => {
          const { label, action } = announcementBar(resolved({ kind }), '/', null, locale);
          return `${label}: ${action}`;
        }
      );
    expect(words('nl')).toEqual([
      'Petitie: Teken mee',
      'Inschrijfactie: Meld je aan',
      'Inzamelingsactie: Doe een gift',
      'Agenda: Kom ook',
      'Nieuw: Lees verder',
      'Uitgelicht: Lees verder',
      'Uitgelicht: Bekijk',
    ]);
    expect(words('en')).toEqual([
      'Petition: Add your name',
      'Sign-up: Sign up',
      'Fundraiser: Donate',
      'Event: Join us',
      'New: Read more',
      'Featured: Read more',
      'Featured: Take a look',
    ]);
  });

  it('keeps the words an editor gave it', () => {
    const own = resolved({ label: 'Nog één week', action: 'Zet je naam eronder' });
    expect(announcementBar(own, '/teken', null, 'nl')).toEqual({
      href: '/teken',
      label: 'Nog één week',
      text: 'Red het park',
      action: 'Zet je naam eronder',
      device: null,
    });
  });
});

describe('the count (rule 11)', () => {
  it('rounds down to two digits and never up', () => {
    for (const [n, shown] of [
      [1, 1],
      [42, 42],
      [99, 99],
      [100, 100],
      [109, 100],
      [999, 990],
      [3247, 3200],
      [1_000_000, 1_000_000],
      [1_299_999, 1_200_000],
    ] as const)
      expect(roundedDown(n), String(n)).toBe(shown);
    // For any count: at most the real one, and less than a tenth of it away.
    for (let n = 1; n < 200_000; n += 37) {
      const shown = roundedDown(n);
      expect(shown <= n && n - shown < n / 10, String(n)).toBe(true);
    }
  });

  it('says "more than" only when there is more', () => {
    expect(seen(count(people(3247)))).toBe('3 200+');
    expect(count(people(3247)).spoken).toBe('ruim 3.200 handtekeningen');
    expect(seen(count(people(3200)))).toBe('3 200');
    expect(count(people(3200)).spoken).toBe('3.200 handtekeningen');
    expect(count(people(1))).toMatchObject({ spoken: '1 handtekening', caption: 'handtekening' });
    expect(count(people(3247), 'en').spoken).toBe('more than 3,200 signatures');
    expect(count(people(61), 'en', 'signup')).toMatchObject({
      spoken: '61 sign-ups',
      caption: 'sign-ups',
    });
  });

  it('shows money in whole units with its sign, and lets the cents count as more', () => {
    const raised = count(euros(1_250_050), 'nl', 'fundraiser');
    expect(seen(raised)).toBe('€12 000+');
    expect(plain(raised.spoken)).toBe('ruim € 12.000 opgehaald');
    expect(raised.caption).toBe('opgehaald');
    expect(plain(count(euros(1_250), 'nl', 'fundraiser').spoken)).toBe('ruim € 12 opgehaald');
    expect(plain(count(euros(5_000), 'en', 'fundraiser').spoken)).toBe('€50 raised');
  });

  it('has the sentences of its live tally, per kind and language', () => {
    expect(count(people(1)).live).toEqual({
      spoken: '{n} handtekeningen',
      single: 'Iemand tekende net',
      several: '{n} mensen tekenden net',
    });
    expect(count(people(61), 'en', 'signup').live).toMatchObject({
      single: 'Someone just signed up',
    });
    expect(count(euros(5_000), 'nl', 'fundraiser').live).toEqual({
      spoken: '{n} opgehaald',
      single: 'Iemand gaf net {amount}',
      several: '{n} mensen gaven net {amount}',
    });
  });

  it('shows nothing at zero, and nothing without a public count', () => {
    for (const tally of [people(0), euros(0), euros(99), null])
      expect(count(tally), JSON.stringify(tally)).toBeNull();
  });
});

describe('the date of an event', () => {
  const event = (locale: string) =>
    announcementBar(
      resolved({ kind: 'event', eventStartsAt: '2027-03-13T14:00' }),
      '/demo',
      null,
      locale
    ).device;

  it("is the site's own clock, whatever the clock of the server", () => {
    expect(event('nl')).toEqual({
      kind: 'date',
      startsAt: '2027-03-13T14:00',
      spoken: 'zaterdag 13 maart, 14:00 uur',
      weekday: 'za',
      day: '13',
      month: 'mrt',
      caption: '14:00 uur',
    });
    const en = event('en');
    expect(en).toMatchObject({ weekday: 'Sat', day: '13', month: 'Mar' });
    expect(en?.kind === 'date' && plain(en.spoken)).toBe('Saturday, March 13, 2:00 PM');
  });

  it('goes before the count while people can sign up for the event', () => {
    const bar = resolved({ kind: 'signup', eventStartsAt: '2027-03-13T14:00' });
    expect(announcementBar(bar, '/demo', people(61), 'nl')).toMatchObject({
      action: 'Meld je aan',
      device: { kind: 'date', spoken: 'zaterdag 13 maart, 14:00 uur' },
    });
  });

  it('is left out where the event has none to show', () => {
    expect(announcementBar(resolved({ kind: 'event' }), '/demo', null, 'nl')).toMatchObject({
      label: 'Agenda',
      device: null,
    });
  });
});

describe('the page a bar leads to (rule 7)', () => {
  it('knows its own address with a slash, a query or a fragment, and no other', () => {
    const here = 'https://site.example/steun-ons';
    for (const same of [here, `${here}/`, `${here}?ref=balk`, `${here}#form`])
      expect(opensPage(same, here), same).toBe(true);
    for (const other of [
      'https://site.example/',
      'https://site.example/steun-ons/thanks',
      'https://elders.example/steun-ons',
    ])
      expect(opensPage(other, here), other).toBe(false);
    expect(opensPage('https://site.example/', 'https://site.example/')).toBe(true);
  });
});

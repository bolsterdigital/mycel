// Every sentence the admin says about an announcement bar, from the foresight core gives (ADR 045
// rule 12). When a bar shows and which goes first is core's (`announcements/service.test.ts`);
// that the screens show these sentences is `e2e/lib/announcement/admin.ts`.

import type { AnnouncementCheck, AnnouncementStanding } from '@mycel/core';
import { describe, expect, it } from 'vitest';
import { ui } from '../../../i18n/index.js';
import { barFacts, periodWords, stateBadge, type CheckedBar, type Speaker } from './words.js';

const day = (n: number) => `2027-01-${String(n).padStart(2, '0')}T08:00:00.000Z`;
const [begins, ends, later] = [day(10), day(14), day(20)];
const speaker: Speaker = {
  t: ui('nl'),
  at: (iso) => `${Number(iso.slice(8, 10))} jan`,
  now: new Date(day(5)),
};
const ID = '00000000-0000-4000-8000-0000000000b1';
type Turn = AnnouncementStanding['turns'][number];
const turn = (from: string | null, until: string | null = ends, after: string | null = null) =>
  ({ from, until, after }) satisfies Turn;
const standing = (more: Partial<AnnouncementStanding> = {}): AnnouncementStanding => ({
  state: 'showing',
  text: 'Red het park',
  startsAt: day(1),
  endsAt: ends,
  follows: null,
  turns: [],
  ...more,
});

describe('the period of a bar in the list', () => {
  const period = (more: Partial<AnnouncementStanding>) => periodWords(speaker, standing(more));

  it('says until when, and what it ends with', () => {
    expect(period({})).toBe('tot 14 jan');
    expect(period({ follows: 'petition' })).toBe('tot 14 jan, als de petitie sluit');
    expect(period({ follows: 'event' })).toBe('tot 14 jan, als het evenement begint');
    expect(period({ follows: 'signup', endsAt: null })).toBe('zolang de inschrijving loopt');
    // What it followed is gone from its page: nothing ends it by itself any more.
    expect(period({ endsAt: null })).toBe('zonder eind');
  });

  it('says from when while that is ahead, a draft too', () => {
    expect(period({ state: 'planned', startsAt: begins })).toBe('vanaf 10 jan, tot 14 jan');
    expect(period({ state: 'draft', startsAt: begins })).toBe('vanaf 10 jan, tot 14 jan');
    expect(period({ state: 'draft', startsAt: null })).toBe('tot 14 jan');
    const waits = { state: 'planned', startsAt: null, follows: 'petition' } as const;
    expect(period({ ...waits, endsAt: null })).toBe('zodra de campagne opengaat');
    expect(period(waits)).toBe('zodra de campagne opengaat, tot 14 jan, als de petitie sluit');
  });

  it('says when one that stepped aside comes back', () => {
    const aside = { state: 'waiting', endsAt: later, turns: [turn(ends, later, ID)] } as const;
    expect(period({ ...aside, turns: [...aside.turns] })).toBe(
      'tot 20 jan, weer te zien vanaf 14 jan'
    );
    expect(period({ state: 'waiting' })).toBe('tot 14 jan');
  });

  it('names no planned end that was not reached, for a campaign closed by hand', () => {
    const over = { state: 'over', follows: 'petition' } as const;
    expect(period({ ...over, endsAt: day(3) })).toBe('tot 3 jan');
    expect(period(over)).toBe('de petitie is gesloten');
  });
});

describe('the badge of a bar in the list', () => {
  const badge = (more: Partial<AnnouncementStanding>, address = false) => {
    const { label, tone } = stateBadge(speaker.t, standing(more), address);
    return `${label} (${tone})`;
  };

  it('says which one visitors see, and when another takes its place or comes back', () => {
    expect(badge({ turns: [turn(null)] })).toBe('Nu te zien (success)');
    const planned = { state: 'planned', startsAt: begins } as const;
    expect(badge({ ...planned, turns: [turn(begins)] })).toBe('Ingepland (info)');
    expect(badge({ ...planned, turns: [turn(begins, ends, ID)] })).toBe('Neemt het over (info)');
    expect(badge({ state: 'waiting', turns: [turn(ends, later, ID)] })).toBe(
      'Even opzij (neutral)'
    );
    expect(badge({ state: 'waiting' })).toBe('Achter een andere balk (neutral)');
    // Someone still has to open its campaign.
    expect(badge({ state: 'planned', startsAt: null })).toBe('Ingepland (info)');
  });

  it('says what keeps one from showing', () => {
    expect(badge({ state: 'planned', startsAt: begins })).toBe('Komt niet in beeld (warning)');
    const nothing = { state: 'hidden', text: null } as const;
    expect(badge(nothing)).toBe('Doel niet zichtbaar (warning)');
    expect(badge(nothing, true)).toBe('Geen tekst in deze taal (warning)');
    expect(badge({ state: 'planned', startsAt: begins, text: null })).toBe(
      'Doel niet zichtbaar (warning)'
    );
    expect(badge({ state: 'over' })).toBe('Afgelopen (neutral)');
    expect(badge({ state: 'draft', text: null })).toBe('Concept (neutral)');
  });
});

describe('the sentences around the form', () => {
  const petition: AnnouncementCheck = {
    announcement: {
      id: ID,
      kind: 'petition',
      label: null,
      text: 'Red het park',
      action: null,
      target: { kind: 'content', itemId: ID, type: 'page', slug: 'teken', locale: 'en' },
      campaignId: ID,
      eventStartsAt: null,
    },
    standing: standing({ follows: 'petition', turns: [turn(null)] }),
    defaults: {
      text: { text: 'Red het park', source: 'title' },
      end: { kind: 'target' },
      endsAt: ends,
      follows: 'petition',
    },
    showing: null,
  };
  const facts = (more: Partial<AnnouncementCheck> = {}, bar: Partial<CheckedBar> = {}) =>
    barFacts(
      speaker,
      { ...petition, ...more },
      { address: false, on: false, locale: 'nl', ...bar }
    );
  const stands = (more: Partial<AnnouncementStanding>, bar?: Partial<CheckedBar>) =>
    facts({ standing: { ...petition.standing, ...more } }, bar);

  it('says what an empty field gives, in the words of the site', () => {
    expect(facts()).toMatchObject({
      label: 'Standaard bij een petitie: “Petitie”',
      text: 'Standaard: de titel, “Red het park”',
      action: 'Standaard bij een petitie: “Teken mee”',
      end: 'Standaard: tot 14 jan, als de petitie sluit',
    });
    // The words are in the language of the site, the sentence in that of the admin.
    expect(facts({}, { locale: 'en' }).action).toBe('Standaard bij een petitie: “Add your name”');
    const text = { text: 'Teken voor het park', source: 'featured' as const };
    expect(facts({ defaults: { ...petition.defaults, text } }).text).toBe(
      'Standaard: de titel in overzichten, “Teken voor het park”'
    );
  });

  it('says it of an address, an item that is not published and a form without a target', () => {
    const end = { kind: 'at' as const, at: later };
    const defaults = { text: null, end, endsAt: later, follows: null };
    const nothing = { announcement: null, defaults };
    expect(facts(nothing, { address: true })).toMatchObject({
      label: 'Standaard bij een adres: “Uitgelicht”',
      text: 'Een adres heeft geen titel om over te nemen, dus vul hier een tekst in',
      end: 'Standaard: 14 dagen na het begin, 20 jan',
      when: null,
      warning: 'Nog niet te zien: een adres heeft geen titel om over te nemen. Vul een tekst in.',
    });
    expect(facts(nothing, { locale: 'en' })).toMatchObject({
      label: 'Standaard: woorden die passen bij wat je kiest',
      text: 'Standaard: de titel, zodra die gepubliceerd is in het Engels',
      when: null,
      warning: 'Nog niet te zien: waar de balk heen leidt is niet gepubliceerd in het Engels.',
    });
    expect(barFacts(speaker, null, { address: false, on: false, locale: 'nl' })).toMatchObject({
      text: 'Standaard: de titel van wat je kiest',
      end: 'Standaard: tot de campagne sluit of het evenement begint, en anders 14 dagen',
      when: null,
      others: null,
      warning: null,
    });
  });

  it('says when it shows, and that it comes back', () => {
    expect(facts().when).toBe(
      'Te zien zodra je hem op de site zet, tot 14 jan, als de petitie sluit.'
    );
    expect(facts({}, { on: true }).when).toBe('Nu te zien, tot 14 jan, als de petitie sluit.');
    expect(stands({ turns: [turn(begins)] }).when).toBe(
      'Te zien vanaf 10 jan, tot 14 jan, als de petitie sluit.'
    );
    const twice = [turn(null, begins), turn(day(12), ends, ID)];
    expect(stands({ turns: twice }).when).toBe(
      'Te zien zodra je hem op de site zet, tot 10 jan, dan neemt een andere balk het over. Daarna weer vanaf 12 jan.'
    );
    expect(stands({ endsAt: null, turns: [turn(null, null)] }).when).toBe(
      'Te zien zodra je hem op de site zet, zolang de petitie loopt.'
    );
    expect(stands({ state: 'planned', startsAt: null, turns: [] }).when).toBe(
      'Te zien zodra de campagne opengaat.'
    );
  });

  it('says what visitors see now and what becomes of that', () => {
    const other = (turns: Turn[], more: Partial<AnnouncementStanding> = {}) =>
      facts({ showing: { id: ID, text: 'Kom!', standing: standing({ turns, ...more }) } }).others;
    expect(facts().others).toBeNull();
    // It keeps its place to its own end.
    expect(other([turn(null)])).toBe('Op de site staat nu “Kom!”, tot 14 jan.');
    expect(other([turn(null, null)], { endsAt: null })).toBe(
      'Op de site staat nu “Kom!”, zonder eind.'
    );
    expect(other([])).toBe(
      'Op de site staat nu “Kom!”, tot 14 jan. Die gaat opzij voor deze balk.'
    );
    expect(other([turn(day(12))])).toBe(
      'Op de site staat nu “Kom!”, tot 14 jan. Die gaat opzij voor deze balk en is weer te zien vanaf 12 jan.'
    );
    expect(other([turn(null, begins)])).toBe(
      'Op de site staat nu “Kom!”, tot 14 jan. Die gaat opzij vanaf 10 jan.'
    );
    expect(other([turn(null, begins), turn(day(12))])).toBe(
      'Op de site staat nu “Kom!”, tot 14 jan. Die gaat opzij vanaf 10 jan en is weer te zien vanaf 12 jan.'
    );
  });

  it('says why it will not show, instead of when', () => {
    const never = (more: Partial<AnnouncementStanding>) => {
      const { when, warning } = stands({ state: 'planned', turns: [], ...more });
      expect(when).toBeNull();
      return warning;
    };
    expect(never({ state: 'over' })).toBe('Afgelopen: de petitie is gesloten.');
    expect(never({ state: 'over', follows: null })).toBe(
      'Zo is de balk niet te zien: het eind is al geweest.'
    );
    expect(never({ startsAt: later, follows: 'event' })).toBe(
      'Zo is de balk nooit te zien: het evenement is dan al begonnen.'
    );
    expect(never({ startsAt: later, follows: null })).toBe(
      'Zo is de balk nooit te zien: het begin ligt niet vóór het eind.'
    );
    expect(never({ startsAt: begins })).toBe(
      'Zo komt de balk niet in beeld: een andere balk gaat voor en loopt langer door.'
    );
  });

  it('says all of it in English too', () => {
    const english = { ...speaker, t: ui('en') };
    const showing = { id: ID, text: 'Come!', standing: standing({ turns: [turn(day(12))] }) };
    const bar = { address: false, on: false, locale: 'nl' };
    expect(barFacts(english, { ...petition, showing }, bar)).toEqual({
      label: 'Default for a petition: “Petitie”',
      text: 'Default: the title, “Red het park”',
      action: 'Default for a petition: “Teken mee”',
      end: 'Default: until 14 jan, when the petition closes',
      when: 'Shows as soon as you put it on the site, until 14 jan, when the petition closes.',
      others:
        'The site now shows “Come!”, until 14 jan. It steps aside for this bar and shows again from 12 jan.',
      warning: null,
    });
  });
});

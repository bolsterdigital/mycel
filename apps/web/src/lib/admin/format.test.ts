// The forms of a date at a fixed `now`, in both admin locales: every boundary of the rule
// (a minute, an hour, midnight, seven days, the turn of the year, summer time) and a reader in
// another zone, because the calendar day is the operator's, not the server's.
import { describe, expect, it } from 'vitest';
import { formatDay, formatFull, formatMoment, formatWhen, type When } from './format.js';

const zone = 'Europe/Amsterdam';
const now = new Date('2026-12-29T15:00:00+01:00');
type Form = typeof formatWhen;
const plain = (w: When) => w.text.replace(/[\u2009\u202f\u00a0]/g, ' ');
const both = (form: Form, iso: string, at = now) =>
  ['nl', 'en'].map((locale) => plain(form(iso, { locale, zone, now: at })));

describe('formatWhen: how long ago', () => {
  it.each([
    ['2026-12-29T14:59:01+01:00', 'zojuist', 'just now'],
    ['2026-12-29T14:59:00+01:00', '1 minuut geleden', '1 minute ago'],
    ['2026-12-29T14:00:01+01:00', '59 minuten geleden', '59 minutes ago'],
    ['2026-12-29T14:00:00+01:00', '1 uur geleden', '1 hour ago'],
    ['2026-12-29T00:00:00+01:00', '15 uur geleden', '15 hours ago'],
    ['2026-12-28T23:59:00+01:00', 'gisteren', 'yesterday'],
    ['2026-12-27T23:59:00+01:00', 'eergisteren', '2 days ago'],
    ['2026-12-23T00:00:00+01:00', '6 dagen geleden', '6 days ago'],
    ['2026-12-22T23:59:00+01:00', '22 dec', '22 Dec'],
    ['2025-12-22T09:00:00+01:00', '22 dec 2025', '22 Dec 2025'],
  ])('%s', (iso, nl, en) => expect(both(formatWhen, iso)).toEqual([nl, en]));

  it('counts minutes over midnight within the hour, and the calendar day after it', () => {
    const night = new Date('2026-12-29T00:20:00+01:00');
    expect(both(formatWhen, '2026-12-28T23:50:00+01:00', night)[0]).toBe('30 minuten geleden');
    expect(both(formatWhen, '2026-12-28T23:00:00+01:00', night)[0]).toBe('gisteren');
  });

  it('stays relative over the turn of the year, and names the old year after a week', () => {
    const january = new Date('2027-01-02T12:00:00+01:00');
    expect(both(formatWhen, '2026-12-30T12:00:00+01:00', january)[0]).toBe('3 dagen geleden');
    expect(both(formatWhen, '2026-12-20T12:00:00+01:00', january)[0]).toBe('20 dec 2026');
  });

  it('takes the day from the zone of the reader, also in the night of summer time', () => {
    const late = '2026-12-29T04:00:00Z';
    expect(formatWhen(late, { locale: 'en', zone: 'America/New_York', now }).text).toBe(
      'yesterday'
    );
    const summer = new Date('2026-03-29T12:00:00+02:00');
    expect(both(formatWhen, '2026-03-28T12:30:00+01:00', summer)).toEqual([
      'gisteren',
      'yesterday',
    ]);
  });

  it('never shows a weekday or a time of day, whatever the age', () => {
    for (let hours = 0; hours < 24 * 20; hours++) {
      const iso = new Date(now.getTime() - hours * 3_600_000).toISOString();
      for (const text of both(formatWhen, iso)) expect(text).not.toMatch(/\d:\d\d|dag \d|day \d/);
    }
  });
});

describe('formatMoment: day and time', () => {
  it.each([
    ['2026-12-29T14:05:00+01:00', 'vandaag 14:05', 'today 14:05'],
    ['2026-12-28T09:12:00+01:00', 'gisteren 09:12', 'yesterday 09:12'],
    ['2026-12-30T09:00:00+01:00', 'morgen 09:00', 'tomorrow 09:00'],
    ['2026-12-27T14:05:00+01:00', '27 dec, 14:05', '27 Dec, 14:05'],
    ['2025-12-22T14:05:00+01:00', '22 dec 2025, 14:05', '22 Dec 2025, 14:05'],
    ['2027-01-04T09:00:00+01:00', '4 jan 2027, 09:00', '4 Jan 2027, 09:00'],
  ])('%s', (iso, nl, en) => expect(both(formatMoment, iso)).toEqual([nl, en]));
});

describe('formatDay and formatFull', () => {
  it('writes the same short date in every row, with the year', () => {
    expect(both(formatDay, '2026-12-29T14:59:30+01:00')).toEqual(['29 dec 2026', '29 Dec 2026']);
    expect(both(formatDay, '2026-12-22T14:05:00+01:00')).toEqual(['22 dec 2026', '22 Dec 2026']);
  });

  it('writes the whole moment, with the weekday for a plan', () => {
    const iso = '2027-01-04T09:00:00+01:00';
    expect(formatFull(iso, { locale: 'nl', zone })).toBe('4 januari 2027 om 09:00');
    expect(formatFull(iso, { locale: 'en', zone })).toBe('4 January 2027 at 09:00');
    expect(formatFull(iso, { locale: 'nl', zone, weekday: true })).toBe(
      'maandag 4 januari 2027 om 09:00'
    );
    expect(formatFull(iso, { locale: 'en', zone, weekday: true })).toMatch(
      /^Monday,? 4 January 2027 at 09:00$/
    );
  });
});

it('keeps the instant and the whole date for <time>, and is absolute on request in every form', () => {
  for (const form of [formatWhen, formatMoment, formatDay]) {
    const w = form('2026-12-28T09:12:00+01:00', { locale: 'nl', zone, now, relative: false });
    expect(w).toEqual({
      text: '28 dec 2026, 09:12',
      iso: '2026-12-28T08:12:00.000Z',
      full: '28 december 2026 om 09:12',
    });
  }
});

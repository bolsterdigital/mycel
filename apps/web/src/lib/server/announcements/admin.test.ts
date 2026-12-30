// The fields of the announcement bar's form as a bar and back. What the bar then shows is core's
// (`announcements/service.test.ts`), the sentences are `lib/admin/announcements/words.test.ts`, and
// saving, conflicts and refusals are walked in `e2e/lib/announcement/admin.ts`.

import type { Announcement } from '@mycel/core';
import { describe, expect, it } from 'vitest';
import { barInput, barValues, readBar, refusedReason, type BarValues } from './admin.js';

const ITEM = '00000000-0000-4000-8000-000000000001';
const zone = 'Europe/Amsterdam';
const bar: Announcement = {
  id: '00000000-0000-4000-8000-0000000000b1',
  target: { kind: 'content', itemId: ITEM },
  label: {},
  text: { nl: 'Red het park', en: 'Save the park' },
  action: { en: 'Join in' },
  startsAt: '2027-01-10T08:00:00.000Z',
  end: { kind: 'target' },
  publishedAt: null,
  version: 3,
  createdAt: '2027-01-01T12:00:00.000Z',
  updatedAt: '2027-01-01T12:00:00.000Z',
};
const filled = (more: Partial<BarValues>) =>
  readBar((field) => more[field] ?? (field === 'target' ? ITEM : null));
const read = (more: Partial<BarValues>, current: Announcement | null = null) =>
  barInput(filled(more), { locale: 'nl', zone, current });

describe('the fields of a stored bar', () => {
  it('show its words in one language and its moments on the clock of the reader', () => {
    expect(barValues(bar, 'nl', zone)).toEqual({
      target: ITEM,
      url: '',
      label: '',
      text: 'Red het park',
      action: '',
      startsAt: '2027-01-10T09:00',
      // It ends with what it follows, which an empty field says.
      endsAt: '',
    });
    const href = '/steun-ons';
    const end = { kind: 'at' as const, at: '2027-02-01T22:59:00.000Z' };
    expect(barValues({ ...bar, target: { kind: 'url', href }, end }, 'nl', zone)).toMatchObject({
      target: 'url',
      url: href,
      endsAt: '2027-02-01T23:59',
    });
  });

  it('give the same bar back, with the words of every other language', () => {
    const { target, label, text, action, startsAt } = bar;
    const input = { target, label, text, action, startsAt };
    expect(read(barValues(bar, 'nl', zone), bar)).toEqual(input);
    const emptied = { ...barValues(bar, 'nl', zone), text: ' ' };
    expect(read(emptied, bar)).toEqual({ ...input, text: { en: 'Save the park' } });
  });
});

describe('what the form posts', () => {
  it('leads to the address where the picker says so, or where only an address is filled in', () => {
    const address = { target: { kind: 'url', href: 'https://example.org/actie' } };
    const url = ' https://example.org/actie ';
    expect(read({ target: 'url', url })).toMatchObject(address);
    expect(read({ target: '', url })).toMatchObject(address);
    // Without a script a chosen page and a left-over address both post; the choice counts.
    expect(read({ url })).toMatchObject({ target: { kind: 'content', itemId: ITEM } });
  });

  it('names the field it cannot read', () => {
    expect(read({ target: '' })).toBe('admin.announcement.error.target');
    expect(read({ target: 'nieuws' })).toBe('admin.announcement.error.target');
    expect(read({ target: 'url', url: 'steun-ons' })).toBe('admin.navigation.error.address');
    expect(read({ startsAt: '10-01-2027' })).toBe('admin.announcement.error.begin');
    expect(read({ endsAt: '2027-02-30T10:00' })).toBe('admin.announcement.error.end');
  });
});

describe('the reason in the address of a bar that was saved and not switched on', () => {
  it('is a sentence of ours with its field, or nothing', () => {
    expect(refusedReason('over')).toEqual({
      error: 'admin.announcement.error.over',
      field: 'endsAt',
    });
    expect(refusedReason('toString')).toBeNull();
    expect(refusedReason(null)).toBeNull();
  });
});

// What a browser keeps for the message of a paywall and what follows from it (ADR 050 rules 5 and
// 6, `static/_site/paywall.js`): when it shows, which mark opens which choice, and where in the
// text it stands. That the sheet opens, closes and takes a signup is the browser flow
// `e2e/lib/paywall/message.ts`.
import { describe, expect, it } from 'vitest';
import {
  boundaryOf,
  monthOf,
  opened,
  parseRecord,
  shows,
  withMark,
  withRead,
} from '../../../static/_site/paywall.js';

const NOW = new Date(2027, 0, 15, 12).getTime();
const DAY = 24 * 60 * 60 * 1000;
const empty = parseRecord(null, NOW);
const closable = { form: 'closable', opens: 'newsletter', free: 2, item: 'x' };
const metered = { ...closable, form: 'metered' };
const paidOnly = { ...metered, opens: 'subscription' };

describe('the record of a browser', () => {
  it('takes anything unreadable, and a time in the future, as nothing kept', () => {
    for (const text of ['', '{', 'null', '[]', '{"read":"a","joined":"x"}'])
      expect(parseRecord(text, NOW)).toEqual(empty);
    expect(parseRecord(JSON.stringify({ joined: NOW + DAY }), NOW).joined).toBe(0);
  });

  it('starts the count again in a new month and keeps the marks', () => {
    const kept = { ...empty, month: monthOf(NOW), read: ['a', 'b'], joined: NOW };
    expect(parseRecord(JSON.stringify(kept), NOW)).toEqual(kept);
    const next = new Date(2027, 1, 1).getTime();
    expect(parseRecord(JSON.stringify(kept), next)).toMatchObject({ read: [], joined: NOW });
  });

  it('counts an article once and never keeps more than the free ones', () => {
    const two = withRead(withRead(withRead(empty, 'a', 2), 'a', 2), 'b', 2);
    expect(two.read).toEqual(['a', 'b']);
    expect(withRead(two, 'c', 2).read).toEqual(['a', 'b']);
  });
});

describe('when the message shows', () => {
  it('stops at the limit, on an article that was not among the free ones', () => {
    const full = { ...empty, read: ['a', 'b'] };
    expect(shows(empty, metered, NOW)).toBe(false);
    expect(shows(full, metered, NOW)).toBe(true);
    expect(shows(full, { ...metered, item: 'a' }, NOW)).toBe(false);
  });

  it('stays away thirty days after closing', () => {
    expect(shows(empty, closable, NOW)).toBe(true);
    expect(shows({ ...empty, closedAt: NOW - 29 * DAY }, closable, NOW)).toBe(false);
    expect(shows({ ...empty, closedAt: NOW - 31 * DAY }, closable, NOW)).toBe(true);
  });

  it('opens with the mark the site chose, for a year, and only with that one', () => {
    const joined = withMark(empty, 'joined', NOW);
    const paid = withMark(empty, 'paid', NOW);
    const opens = (record: typeof empty, now = NOW) =>
      [closable, metered, paidOnly].map((rule) => opened(record, rule, now));
    expect(opens(empty)).toEqual([false, false, false]);
    expect(opens(joined)).toEqual([true, true, false]);
    expect(opens(paid)).toEqual([true, true, true]);
    expect(opens(paid, NOW + 366 * DAY)).toEqual([false, false, false]);
  });

  it('takes the paid mark back on the page of a reader without the tier, and not for a signup', () => {
    const paid = withMark(empty, 'paid', NOW);
    expect(withMark(paid, 'joined', NOW).paid).toBe(NOW);
    expect(withMark(paid, 'reader', NOW)).toMatchObject({ paid: 0, joined: NOW });
  });
});

describe('where it stands', () => {
  const text = (length: number, end = '.') => 'a'.repeat(length - 1) + end;
  it('follows the paragraph a third into the text, with text before and after it', () => {
    expect(boundaryOf(Array.from({ length: 9 }, () => text(100)))).toBe(2);
    expect(boundaryOf([text(900), text(50), text(50)])).toBe(1);
    expect(boundaryOf([text(10), text(10), text(900)])).toBe(1);
    expect(boundaryOf([text(50), text(50)])).toBe(0);
  });

  it('never follows a line that announces the next, and leaves a text too short alone', () => {
    expect(boundaryOf([text(50), text(50, ':'), text(50), text(50)])).toBe(2);
    expect(boundaryOf([text(50, ':'), text(50)])).toBe(-1);
    expect(boundaryOf([text(50)])).toBe(-1);
    expect(boundaryOf([])).toBe(-1);
  });
});

// The course of a campaign as bars in a mail: heights that follow the figures, a refund under the
// line, and nothing when there is no course to see. Who gets them is in closing.test.ts and
// month.test.ts.

import { describe, expect, it } from 'vitest';
import type { CampaignCourse } from '../campaigns/result.js';
import { bestStep, courseBars } from './course-bars.js';

const day = (i: number) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);

const course = (values: number[], currency?: string): CampaignCourse => ({
  from: day(0),
  until: day(values.length - 1),
  timeZone: 'Europe/Amsterdam',
  step: 'day',
  participants: 0,
  money: null,
  undated: 0,
  steps: values.map((n, i) => ({
    from: day(i),
    until: day(i),
    participants: currency ? 1 : n,
    money: currency ? { net: n, returned: 0, currency } : null,
  })),
});
const people = (...values: number[]) => ({ raised: null, course: course(values) });
const money = (...values: number[]) => ({
  raised: { amount: 0, currency: 'EUR' },
  course: course(values, 'EUR'),
});
const heights = (html: string) =>
  [...html.matchAll(/<td height="(\d+)"/g)].map((m) => Number(m[1]));

describe('the bars of a course', () => {
  it('gives every step a column and every figure a bar of its height', () => {
    const html = courseBars('nl', people(10, 0, 40, 20));
    expect(html.match(/<td width="25.00%"/g)).toHaveLength(4);
    expect(heights(html)).toEqual([24, 96, 48]);
    expect(html).toContain('Per dag. De hoogste staaf is 40.');
    expect(html).toContain('1 november 2026');
    expect(html).toContain('4 november 2026');
  });

  it('keeps a small figure visible beside a large one', () => {
    expect(heights(courseBars('en', people(1, 10_000)))).toEqual([2, 96]);
  });

  it('hangs a step that gave back more than it got under the line, on one scale', () => {
    const html = courseBars('en', money(9_000, 0, -3_000));
    const [above, below, ...rest] = html.split('<tr><td width').slice(1);
    expect(rest).toEqual([]);
    expect(heights(above!)).toEqual([72]);
    expect(heights(below!)).toEqual([24]);
    expect(html).toContain('The tallest bar is €90.');
  });

  it.each([
    ['a course withheld from the reader', { raised: null, course: null }],
    ['one step', people(12)],
    ['everything in one step', people(0, 12, 0)],
    ['nothing counted', people(0, 0)],
    ['only refunds', money(-500, -300)],
  ])('draws nothing for %s', (_, result) => {
    expect(courseBars('nl', result)).toBe('');
  });

  it('escapes the name of the campaign', () => {
    expect(courseBars('nl', people(1, 2), 'Dak <erop>')).toContain('Dak &lt;erop&gt;');
  });

  it('is hidden from a screen reader, which has the sentence', () => {
    const html = courseBars('nl', people(1, 2));
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(1);
    expect(html.indexOf('De hoogste staaf')).toBeLessThan(html.indexOf('aria-hidden'));
  });

  // Gmail cuts a mail off at 102 kB; the month report has five of these at most, of 31 days.
  it('stays small at the most days a course has', () => {
    expect(courseBars('nl', people(...Array(92).fill(7))).length).toBeLessThan(40_000);
    expect(courseBars('nl', people(...Array(31).fill(7)), 'x').length).toBeLessThan(15_000);
  });

  it('knows the best step, the first of equals', () => {
    expect(bestStep(course([1, 5, 5]))?.from).toBe('2026-11-02');
    expect(bestStep(course([0, 0]))).toBeNull();
  });
});

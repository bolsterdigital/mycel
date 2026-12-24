// The course of a fundraiser as the screen draws it: a refund hangs under the line, the table
// carries every number the hidden chart shows, and a period in which only money went back is not
// called quiet. A petition's course is walked in the browser (`e2e/lib/campaigns/result.ts`).
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { CampaignCourse } from '@mycel/core';
import Course from './CampaignCourse.svelte';

const day = (date: string, participants: number, net: number, returned = 0) => ({
  from: date,
  until: date,
  participants,
  money: { net, returned, currency: 'EUR' },
});
const course = (steps: CampaignCourse['steps']): CampaignCourse => ({
  from: steps[0]!.from,
  until: steps.at(-1)!.until,
  timeZone: 'Europe/Amsterdam',
  step: 'day',
  participants: steps.reduce((n, s) => n + s.participants, 0),
  money: {
    net: steps.reduce((n, s) => n + s.money!.net, 0),
    returned: steps.reduce((n, s) => n + s.money!.returned, 0),
    currency: 'EUR',
  },
  steps,
  undated: 0,
});
const html = (steps: CampaignCourse['steps']) =>
  render(Course, { props: { course: course(steps), locale: 'en' } }).body;

describe('the course of a fundraiser', () => {
  it('draws a refund under the line and lists it', () => {
    const out = html([
      day('2026-12-01', 2, 7500),
      day('2026-12-02', 0, 0),
      day('2026-12-03', 0, -2500, 2500),
    ]);
    const bars = [
      ...out.matchAll(/<rect class="bar[^"]*" x="(\d+)" y="([\d.]+)"[^>]*height="([\d.]+)"/g),
    ];
    // The line is at 75 of 100: 75 above it for € 75, 25 below for the € 25 that went back.
    expect(bars.map((b) => b.slice(1, 4).map(Number))).toEqual([
      [1, 0, 75],
      [21, 75, 25],
    ]);
    expect(out).toContain('-€25');
    expect(out).toMatch(/Refunded<\/dt>\s*<dd[^>]*>€25/);
    expect(out).toContain('Best day: €75 on Dec 1, 2026');
  });

  it('shows a period with only a refund, and says so when nothing happened', () => {
    expect(html([day('2026-12-03', 0, -2500, 2500)])).toContain('<svg');
    const quiet = html([day('2026-12-02', 0, 0)]);
    expect(quiet).toContain('Nothing was added in this period.');
    expect(quiet).not.toContain('<svg');
  });
});

// The line under an edition: how long ago it went out, and, while it is still being delivered,
// since which moment ("since 20 minutes ago" is no sentence).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import Page from './+page.svelte';

const List = Page as unknown as Component<{ data: object; form: object | null }>;

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-29T14:00:00Z') }));
afterEach(() => vi.useRealTimers());

const body = (locale: string, delivering: boolean, dateFormat = 'relative') =>
  render(List, {
    props: {
      form: null,
      data: {
        tenant: { slug: 'probe', name: 'Probe' },
        locale,
        timeZone: 'Europe/Amsterdam',
        scheduleZone: 'Europe/Amsterdam',
        dateFormat,
        view: 'all',
        canWrite: false,
        lists: [],
        editions: [
          {
            id: '01900000-0000-7000-8000-0000000000e1',
            title: 'December',
            status: 'published',
            updatedAt: '2026-12-29T13:00:00.000Z',
            schedule: null,
            sent: { at: '2026-12-29T13:40:00.000Z', recipients: 12, delivering },
          },
        ],
      },
    },
  }).body;

it.each([
  ['nl', 'Wordt bezorgd sinds vandaag 14:40, aan 12', 'Verstuurd 20 minuten geleden, naar 12'],
  ['en', 'Being delivered since today 14:40, to 12', 'Sent 20 minutes ago, to 12'],
])('reads as a sentence in %s, during the delivery and after it', (locale, during, after) => {
  expect(body(locale, true)).toContain(during);
  expect(body(locale, false)).toContain(after);
});

it('follows the choice of always the full date', () => {
  for (const delivering of [true, false])
    expect(body('nl', delivering, 'absolute')).toContain('29 dec 2026, 14:40');
});

import { describe, expect, it } from 'vitest';
import { instantOf, startOfLocalDay, wallClock } from './time-zone.js';

const HOUR = 3_600_000;

describe('instantOf', () => {
  it('is the reverse of wallClock, also around both changes to and from summer time', () => {
    const changes = {
      'Europe/Amsterdam': ['2026-03-29T00:00Z', '2026-10-25T00:00Z'],
      'America/New_York': ['2026-03-08T00:00Z', '2026-11-01T00:00Z'],
      'Pacific/Auckland': ['2026-04-04T00:00Z', '2026-09-26T00:00Z'],
      'Asia/Kolkata': ['2026-06-01T00:00Z'],
    };
    for (const [zone, days] of Object.entries(changes))
      for (const day of days)
        for (let h = 0; h < 48; h += 0.5) {
          const local = wallClock(new Date(Date.parse(day) + h * HOUR), zone);
          expect(wallClock(instantOf(local, zone), zone), `${zone} ${local}`).toBe(local);
        }
  });

  it('gives a time the clock skips the hour beside it', () => {
    const skipped = instantOf('2026-03-29T02:30', 'Europe/Amsterdam');
    expect(wallClock(skipped, 'Europe/Amsterdam')).toBe('2026-03-29T03:30');
  });

  it('starts a day at its own midnight', () => {
    expect(startOfLocalDay('2026-01-10', 'Europe/Amsterdam').toISOString()).toBe(
      '2026-01-09T23:00:00.000Z'
    );
    expect(startOfLocalDay('2026-07-10', 'Europe/Amsterdam').toISOString()).toBe(
      '2026-07-09T22:00:00.000Z'
    );
  });
});

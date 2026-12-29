import { describe, expect, it } from 'vitest';
import { VisitsUnavailable } from '@mycel/core';
import { fakeVisitCounts, fakeVisits } from './fake.js';

const period = { from: '2026-12-28', to: '2027-01-02' };
const site = (key: string) => ({ name: 'probe.example', key });

describe('the fake visit counter', () => {
  it('answers every day of the period, the same every time', async () => {
    const counts = await fakeVisits().read(site('fake-key-0123456789'), period);
    expect(counts.days.map((d) => d.day)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(counts.days.every((d) => d.visitors > 0)).toBe(true);
    expect(counts).toEqual(fakeVisitCounts(period));
    expect(counts.classes.get(null)).toBe(17);
  });

  it('is down for a key that says so', async () => {
    await expect(fakeVisits().read(site('fake-no-answer-012345'), period)).rejects.toBeInstanceOf(
      VisitsUnavailable
    );
  });

  it('waits for a key that says so', async () => {
    const started = Date.now();
    await fakeVisits(40).read(site('fake-slow-0123456789'), period);
    expect(Date.now() - started).toBeGreaterThanOrEqual(35);
  });
});

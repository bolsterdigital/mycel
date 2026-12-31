// What the live tally of the announcement bar may say and when (`static/_site/live-tally.js`, ADR
// 045 rule 13): never above the server's count, never down, every act a minute after it happened,
// and a line only when the acts in it are what the count rose by. That the wheels roll, the line
// fits and the button pauses it is the browser flow `e2e/lib/announcement/live.ts`.
import { describe, expect, it } from 'vitest';
import { holdLatest, pulseOf, stepAt } from '../../../static/_site/live-tally.js';

const S = 1000;
const signed = (participants: number, ...ages: number[]) => ({
  participants,
  raised: null,
  recent: ages.map((age) => ({ age, amount: null })),
});
const raised = (amount: number, ...gifts: [age: number, amount: number][]) => ({
  participants: gifts.length,
  raised: { amount, currency: 'EUR' },
  recent: gifts.map(([age, amount]) => ({ age, amount })),
});

describe('what the live tally shows', () => {
  it('keeps an act out of the figure until a minute after it, then says it once', () => {
    // Read at 100 s: one signature 10 s ago, two of 70 and 200 s ago.
    const pulse = pulseOf(signed(3203, 10, 70, 200), 100 * S);
    const first = stepAt(pulse, 100 * S, 3200, -Infinity);
    expect(first.total).toBe(3202);
    expect(stepAt(pulse, 149 * S, 3202, first.told)).toMatchObject({ total: 3202, line: null });
    const next = stepAt(pulse, 150 * S, 3202, first.told);
    expect(next).toMatchObject({ total: 3203, line: { n: 1, worth: 1 } });
    expect(stepAt(pulse, 160 * S, 3203, next.told)).toMatchObject({ total: 3203, line: null });
  });

  it('knows an act again in the next answer, although its age is rounded', () => {
    const one = stepAt(pulseOf(signed(11, 61), 100 * S), 100 * S, 10, -Infinity);
    // The same act, now placed a second later, and an editor raised the count by one.
    const again = stepAt(pulseOf(signed(12, 105), 145 * S), 145 * S, one.total, one.told);
    expect(again).toMatchObject({ total: 12, line: null });
  });

  it('shows the latest act again to someone who arrives, once, and takes it out until then', () => {
    const pulse = pulseOf(signed(50, 20, 300, 600), 0);
    holdLatest(pulse, 0, 8 * S);
    const first = stepAt(pulse, 0, 42, -Infinity);
    expect(first.total).toBe(48);
    expect(stepAt(pulse, 8 * S, 48, first.told)).toMatchObject({ total: 49, line: { n: 1 } });
  });

  it('holds nothing back when nothing happened lately', () => {
    const pulse = pulseOf(signed(50), 0);
    holdLatest(pulse, 0, 8 * S);
    expect(stepAt(pulse, 0, 50, -Infinity)).toMatchObject({ total: 50, line: null });
  });

  it('puts what came due together in one line, with what the gifts are worth', () => {
    const pulse = pulseOf(raised(100_000, [70, 5_000], [80, 1_250], [400, 2_500]), 0);
    const told = -300 * S;
    expect(stepAt(pulse, 0, 93_750, told)).toMatchObject({
      total: 100_000,
      line: { n: 2, worth: 6_250 },
    });
  });

  it('rolls without a line when the acts it knows are not what the count rose by', () => {
    // A refund of 20 beside a gift of 50, and more signatures than the answer lists.
    const refund = pulseOf(raised(13_000, [70, 5_000]), 0);
    expect(stepAt(refund, 0, 10_000, -300 * S)).toMatchObject({ total: 13_000, line: null });
    expect(stepAt(pulseOf(signed(500, 70, 71), 0), 0, 400, -300 * S)).toMatchObject({
      total: 500,
      line: null,
    });
  });

  it('never goes down, and never passes the count it was given', () => {
    expect(stepAt(pulseOf(signed(90), 0), 0, 100, 0)).toMatchObject({ total: 100, line: null });
    for (let now = 0; now < 120 * S; now += S) {
      const { total } = stepAt(pulseOf(signed(100, 1, 5, 30, 59), 0), now, 0, -Infinity);
      expect(total).toBeLessThanOrEqual(100);
      expect(total).toBeGreaterThanOrEqual(96);
    }
  });
});

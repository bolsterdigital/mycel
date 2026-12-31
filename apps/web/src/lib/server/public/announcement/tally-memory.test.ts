// The one number the web process keeps for a time (ADR 045 rule 11): for how long, for whom, how
// many reads run at once, and what a failing read does to the pages that wait for it.

import { describe, expect, it, vi } from 'vitest';
import type { LiveCampaign } from '@mycel/core';
import type { Site } from '../../site.js';
import { tallyMemory } from './tally-memory.js';

const site = (id: string) => ({ tenant: { id } }) as Site;
const A = site('a');
const people = (participants: number): LiveCampaign => ({
  participants,
  raised: null,
  target: null,
  recent: [],
});

/** A memory on a clock of its own, whose reads answer when the test says so. */
function setup() {
  let time = 0;
  const waiting: { key: string; answer: (n: number) => void; fail: () => void }[] = [];
  const failed = vi.fn();
  const count = tallyMemory({
    load: (of, campaignId) =>
      new Promise((resolve, reject) =>
        waiting.push({
          key: `${of.tenant.id}/${campaignId}`,
          answer: (n) => resolve(people(n)),
          fail: () => reject(new Error('database gone')),
        })
      ),
    failed,
    now: () => time,
  });
  return {
    count: async (of: Site, campaignId: string) => (await count(of, campaignId)).live,
    kept: count,
    waiting,
    failed,
    at: (ms: number) => void (time = ms),
  };
}

describe('the count kept for fifteen seconds', () => {
  it('reads once for everyone who asks at the same time, and again after fifteen seconds', async () => {
    const { count, waiting, at } = setup();
    const asked = [count(A, 'park'), count(A, 'park'), count(A, 'park')];
    expect(waiting).toHaveLength(1);
    waiting[0]!.answer(3200);
    expect(await Promise.all(asked)).toEqual([people(3200), people(3200), people(3200)]);
    at(14_999);
    expect(await count(A, 'park')).toEqual(people(3200));
    at(15_000);
    const next = count(A, 'park');
    expect(waiting).toHaveLength(2);
    waiting[1]!.answer(3300);
    expect(await next).toEqual(people(3300));
  });

  it('counts once for a hundred live tallies that ask within fifteen seconds', async () => {
    const { kept, waiting, at } = setup();
    const asked = Array.from({ length: 100 }, (_, i) => {
      at(i * 149);
      const answer = kept(A, 'park');
      if (i === 40) waiting[0]!.answer(3200);
      return answer;
    });
    // Each knows when it was read, so the ages in it can be made to count from now.
    for (const answer of await Promise.all(asked))
      expect(answer).toEqual({ live: people(3200), readAt: 0 });
    expect(waiting).toHaveLength(1);
  });

  it('never starts a second read beside a slow one, and keeps a slow answer no longer', async () => {
    const { count, waiting, at } = setup();
    const first = count(A, 'park');
    at(20_000);
    const second = count(A, 'park');
    expect(waiting).toHaveLength(1);
    waiting[0]!.answer(10);
    expect(await Promise.all([first, second])).toEqual([people(10), people(10)]);
    void count(A, 'park');
    expect(waiting).toHaveLength(2);
  });

  it("keeps every campaign and every site apart, another site's campaign with the same id included", async () => {
    const { count, waiting } = setup();
    const asked = [count(A, 'park'), count(A, 'bos'), count(site('b'), 'park')];
    expect(waiting.map((w) => w.key)).toEqual(['a/park', 'a/bos', 'b/park']);
    waiting.forEach((w, i) => w.answer(i + 1));
    expect(await Promise.all(asked)).toEqual([people(1), people(2), people(3)]);
  });

  it('shows no count when a read fails, says so once, and tries again after the same time', async () => {
    const { count, waiting, failed, at } = setup();
    const asked = [count(A, 'park'), count(A, 'park')];
    waiting[0]!.fail();
    expect(await Promise.all(asked)).toEqual([null, null]);
    expect(await count(A, 'park')).toBeNull();
    expect(failed).toHaveBeenCalledOnce();
    expect(waiting).toHaveLength(1);
    at(15_000);
    const next = count(A, 'park');
    waiting[1]!.answer(5);
    expect(await next).toEqual(people(5));
  });

  it('forgets the one read longest ago when it is full', async () => {
    const { count, waiting } = setup();
    const ask = async (id: string) => {
      const before = waiting.length;
      const found = count(A, id);
      if (waiting.length > before) waiting.at(-1)!.answer(1);
      await found;
      return waiting.length > before;
    };
    for (let i = 0; i < 500; i++) expect(await ask(`c${i}`)).toBe(true);
    expect(await ask('c0')).toBe(false);
    expect(await ask('c500')).toBe(true);
    expect(await ask('c1')).toBe(false);
    expect(await ask('c0')).toBe(true);
  });
});

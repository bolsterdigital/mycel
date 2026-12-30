// The Plausible adapter against answers recorded from Community Edition 3.2.1 (2026-12-29).

import { describe, expect, it } from 'vitest';
import { PLAUSIBLE_ORIGIN, VisitsUnavailable } from '@mycel/core';
import { plausibleVisits } from './plausible.js';

const SITE = { name: 'a.example.org', key: 'the-secret-key-of-site-a' };
const PERIOD = { from: '2026-12-27', to: '2026-12-29' };

const rows = (entries: [string, number][]) => ({
  results: entries.map(([dimension, n]) => ({ metrics: [n], dimensions: [dimension] })),
  meta: {},
  query: {},
});
const ANSWERS: Record<string, unknown> = {
  'time:day': rows([['2026-12-28', 7]]),
  'event:page': rows([
    ['/x', 7],
    ['/y', 1],
  ]),
  'visit:utm_source': rows([
    ['search', 2],
    ['website', 1],
    ['tagged', 1],
    ['social', 1],
    ['edition', 1],
    ['(not set)', 1],
    ['somebody-else', 4],
  ]),
};

type Sent = { url: string; init: RequestInit; body: Record<string, unknown> };
function counter(respond: (dimension: string, init: RequestInit) => Response | Promise<Response>) {
  const sent: Sent[] = [];
  const request = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push({ url, init, body });
    return respond((body['dimensions'] as string[])[0]!, init);
  }) as unknown as typeof fetch;
  return { sent, read: (ms?: number) => plausibleVisits(request, ms).read(SITE, PERIOD) };
}

describe('the Plausible visit counter', () => {
  it('fills the days without a visitor and reads the classes as they were reported', async () => {
    const { sent, read } = counter((d) => Response.json(ANSWERS[d]));
    const { days, pages, classes } = await read();
    expect(days).toEqual([
      { day: '2026-12-27', visitors: 0 },
      { day: '2026-12-28', visitors: 7 },
      { day: '2026-12-29', visitors: 0 },
    ]);
    expect(pages).toEqual([
      { path: '/x', visitors: 7 },
      { path: '/y', visitors: 1 },
    ]);
    // A source Mycel does not report counts as a visit without a class.
    expect(Object.fromEntries([...classes].map(([k, v]) => [String(k), v]))).toEqual({
      search: 2,
      website: 1,
      tagged: 1,
      social: 1,
      edition: 1,
      null: 5,
    });
    expect(sent).toHaveLength(3);
    for (const { url, init, body } of sent) {
      expect(url).toBe(`${PLAUSIBLE_ORIGIN}/api/v2/query`);
      expect(init.redirect).toBe('error');
      expect(init.headers).toMatchObject({ authorization: `Bearer ${SITE.key}` });
      expect(body).toMatchObject({
        site_id: SITE.name,
        metrics: ['visitors'],
        date_range: [PERIOD.from, PERIOD.to],
      });
    }
  });

  const failures: [string, (d: string) => Response][] = [
    ['a refused key', () => Response.json({ error: 'Invalid API key' }, { status: 401 })],
    ['a limit', () => new Response('', { status: 429 })],
    ['a page instead of an answer', () => new Response('<!DOCTYPE html>')],
    ['another shape', () => Response.json({ results: [{ metrics: ['7'], dimensions: [] }] })],
    [
      'one failure of the three',
      (d) => (d === 'event:page' ? new Response('', { status: 500 }) : Response.json(ANSWERS[d])),
    ],
  ];
  it.each(failures)('is unavailable on %s, and does not repeat the key', async (_, respond) => {
    const error = await counter(respond)
      .read()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VisitsUnavailable);
    expect(String((error as Error).stack)).not.toContain(SITE.key);
  });

  it('gives up at the deadline', async () => {
    const hangs = counter(
      (_, init) =>
        new Promise((_, reject) =>
          init.signal!.addEventListener('abort', () => reject(new Error('aborted')))
        )
    );
    await expect(hangs.read(20)).rejects.toThrow('the counter took too long');
  });
});

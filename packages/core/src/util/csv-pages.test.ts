import { describe, expect, it } from 'vitest';
import { csvOfPages } from './csv-pages.js';

/** A list of `size` numbered rows; the position is the last number read. */
const list = (size: number) => ({
  header: ['n'],
  page: async (after: number | null, limit: number) => ({
    rows: Array.from(
      { length: Math.max(0, Math.min(limit, size - ((after ?? -1) + 1))) },
      (_, i) => (after ?? -1) + 1 + i
    ),
    total: size,
  }),
  positionOf: (n: number) => n,
  cells: (n: number) => [n],
});

describe('csvOfPages', () => {
  it('writes every row once, also when the list ends on a page boundary', async () => {
    for (const size of [0, 1, 9, 10, 11, 20]) {
      const file = await csvOfPages(list(size), { batch: 10 });
      expect(file).toMatchObject({ rows: size, total: size, truncated: false });
      expect(file.csv).toBe(['n', ...Array(size).keys()].map((n) => `${n}\r\n`).join(''));
    }
  });

  it('stops at the ceiling and says so', async () => {
    const file = await csvOfPages(list(30), { batch: 10, max: 25 });
    expect(file).toMatchObject({ rows: 25, total: 30, truncated: true });
    expect(file.csv.endsWith('24\r\n')).toBe(true);
    expect(await csvOfPages(list(25), { batch: 10, max: 25 })).toMatchObject({ truncated: false });
  });

  it('holds more than the 50,000 rows a file used to stop at', async () => {
    expect(await csvOfPages(list(60_000))).toMatchObject({ rows: 60_000, truncated: false });
  });
});

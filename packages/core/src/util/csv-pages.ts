// A CSV file of a whole list, read page by page in list order: the loop `supporter.export` and
// `campaign.participation.export` share. Each page becomes text at once, so a long list keeps
// one string per row in memory instead of the rows as objects.
//
// The ceiling guards the memory of the process that builds the file. It equals the default
// `supporters.max`, so on a site with the default limit both files are always complete; a list
// past it says `truncated`. Rejected: a background job with a download link (what
// `tenant.export.create` does for a whole site; a million rows of a few short cells still fit a
// response), and no ceiling at all (a hoster may set `supporters.max` to any number).
import { csvFile, csvRow } from './csv.js';

/** The most rows one file of supporters or participants holds. */
export const LIST_EXPORT_MAX = 1_000_000;
/**
 * Rows read per round trip. Every page also counts the whole list, so a small page makes a long
 * list slow.
 */
const BATCH = 10_000;

export interface CsvPages<Row, Position> {
  header: readonly string[];
  /** At most `limit` rows after `after`, in list order, and the size of the whole list. */
  page(after: Position | null, limit: number): Promise<{ rows: Row[]; total: number }>;
  positionOf(row: Row): Position;
  cells(row: Row): readonly (string | number | null | undefined)[];
}

export async function csvOfPages<Row, Position>(
  { header, page, positionOf, cells }: CsvPages<Row, Position>,
  { max = LIST_EXPORT_MAX, batch = BATCH }: { max?: number; batch?: number } = {}
): Promise<{ csv: string; rows: number; total: number; truncated: boolean }> {
  const parts = [csvFile(header, [])];
  let rows = 0;
  let total = 0;
  let after: Position | null = null;
  while (rows < max) {
    const limit = Math.min(batch, max - rows);
    const read = await page(after, limit);
    total = read.total;
    rows += read.rows.length;
    for (const row of read.rows) parts.push(`${csvRow(cells(row))}\r\n`);
    const last = read.rows.at(-1);
    if (read.rows.length < limit || !last) break;
    after = positionOf(last);
  }
  return { csv: parts.join(''), rows, total, truncated: total > rows };
}

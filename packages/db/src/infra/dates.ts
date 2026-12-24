// A timestamp as Postgres hands it to a query (a Date or, through a raw query, a string) as the
// ISO text the core models carry. Two adapters each kept a copy, one nullable and one not.
// Rejected: a helper in core, which has no reason to know what a driver returns.
import { sql } from 'kysely';

export function toIso(value: Date | string): string;
export function toIso(value: Date | string | null): string | null;
export function toIso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/**
 * The step a moment falls in, counted from 0: `bounds[i]` up to, not including, `bounds[i + 1]`.
 * The bounds come from core, which knows the calendar; the database only counts between them.
 * Rejected: `date_trunc` in a time zone, a second zone database that can lack a name core accepts.
 */
export const stepIn = (column: string, bounds: readonly Date[]) =>
  sql<number>`width_bucket(${sql.ref(column)}, ${sql.val(bounds.map((b) => b.toISOString()))}::timestamptz[]) - 1`;

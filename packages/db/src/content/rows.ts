// What every repository of the content module does with its rows: cut a keyset page, and read a
// taken slug off the unique key. Rejected: a base repository class, which would hide the one query
// per method that a reader checks against the port.
import type { Paged } from '@mycel/core';

/** Keyset page: `limit + 1` rows were fetched, newest first. */
export function paged<T extends { id: string }>(rows: T[], limit: number): Paged<T> {
  const page = rows.slice(0, limit);
  return { rows: page, next: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
}

/** Whether `e` is Postgres refusing a row on this unique key, and not any other failure. */
export function hitKey(e: unknown, constraint: string): boolean {
  const pg = e as { code?: string; constraint?: string };
  return pg.code === '23505' && pg.constraint === constraint;
}

/**
 * Run an insert whose slug the use case checked just before: a second request can pass that check
 * too, and then the unique key decides. False says the slug is taken; core words the refusal, and
 * throwing it ends the transaction this failed statement has already aborted. Rejected: a lock
 * around check and insert (it would serialise every create of a tenant for a rare race).
 */
export async function insertedUnlessTaken(constraint: string, insert: () => Promise<void>) {
  try {
    await insert();
    return true;
  } catch (e) {
    if (hitKey(e, constraint)) return false;
    throw e;
  }
}

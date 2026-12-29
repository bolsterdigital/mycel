// The reads of one request share one transaction per tenant. A page is built from some
// eighteen small queries of the registry, and each used to open a transaction of its own: of the
// 87 statements a petition page sent, 53 only opened, scoped and closed one.
//
// `share(fn)` marks a request; `read` inside it joins the tenant's open transaction or opens it.
// The tenant context is still set by `withTenant`, once, when the transaction opens (ADR 002
// rule 3), and a transaction is found by tenant id alone, so a read for another tenant opens
// another one. It is READ ONLY: a write that came this way fails instead of joining a transaction
// it does not own. Commands never come here; they keep their own transaction.
//
// It closes on the first turn of the event loop in which nobody reads. Reads that follow each
// other without waiting for anything else meet it open, and a page that goes on to fetch
// something elsewhere holds no connection meanwhile, so the pool cannot fill up with waiting pages.
//
// Read committed, as before: each statement sees what was committed when it began. What the
// adapters keep per transaction (`oncePerRead`) lives as long as this one does.
//
// Rejected: one transaction around the whole request (it stays open during a call to another
// service, and a command inside it would wait for a second connection while holding the first),
// and merging the queries of a page into one use case, which every new block would have to join.

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Kysely, Transaction } from 'kysely';
import { UseCaseError, type Principal } from '@mycel/core';
import { enterTenant } from './roles.js';
import type { Database } from './schema.js';

type Trx = Kysely<Database>;
type Read = <T>(principal: Principal, fn: (trx: Trx) => Promise<T>) => Promise<T>;

interface Shared {
  trx: Promise<Trx>;
  close(): void;
  readers: number;
  closing: NodeJS.Immediate | undefined;
}

/** What a shared transaction keeps for its readers; a transaction of one's own has no entry. */
const kept = new WeakMap<Trx, Map<string, Promise<unknown>>>();

/** Whether `trx` is a shared, read-only one: the reads of a page, never a command. */
export const isSharedRead = (trx: Trx): boolean => kept.has(trx);

/** `load`, once per shared transaction; in any other transaction it runs each time. */
export function oncePerRead<T>(trx: Trx, key: string, load: () => Promise<T>): Promise<T> {
  const mine = kept.get(trx);
  if (!mine) return load();
  let found = mine.get(key) as Promise<T> | undefined;
  if (!found) mine.set(key, (found = load()));
  return found;
}

function open(db: Kysely<Database>, tenantId: string): Shared {
  let close!: () => void;
  const closed = new Promise<void>((resolve) => (close = resolve));
  const trx = new Promise<Trx>((resolve, reject) => {
    db.transaction()
      .setAccessMode('read only')
      .execute(async (t: Transaction<Database>) => {
        await enterTenant(t, tenantId);
        kept.set(t, new Map());
        resolve(t);
        await closed;
      })
      // After `resolve` this is a failed commit of a transaction that wrote nothing.
      .catch(reject);
  });
  return { trx, close, readers: 0, closing: undefined };
}

/** The statement came after another one in the same transaction had failed. */
const isAborted = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '25P02';

/** `alone` runs a read in a transaction of its own: outside `share`, and after a failure. */
export function sharedReads(
  db: Kysely<Database>,
  alone: Read
): { read: Read; share<T>(fn: () => Promise<T>): Promise<T> } {
  const requests = new AsyncLocalStorage<Map<string, Shared>>();
  return {
    share: (fn) => requests.run(new Map(), fn),
    async read(principal, fn) {
      const request = requests.getStore();
      if (!request) return alone(principal, fn);
      const { tenantId } = principal;
      let shared = request.get(tenantId);
      if (!shared) request.set(tenantId, (shared = open(db, tenantId)));
      const forget = () => {
        if (request.get(tenantId) === shared) request.delete(tenantId);
      };
      clearImmediate(shared.closing);
      shared.readers++;
      try {
        return await fn(await shared.trx);
      } catch (error) {
        // A refusal of the core leaves the transaction usable; a failed statement does not, so the
        // next reader opens another and one that was caught in between reads again by itself.
        if (!(error instanceof UseCaseError)) forget();
        if (!isAborted(error)) throw error;
      } finally {
        if (--shared.readers === 0) {
          const { close } = shared;
          shared.closing = setImmediate(() => {
            forget();
            close();
          });
        }
      }
      return alone(principal, fn);
    },
  };
}

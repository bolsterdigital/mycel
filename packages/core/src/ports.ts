// Ports: the interfaces the domain needs from the outside world (ADR 001). Adapters implement
// them; the core never imports an implementation. Keep each port minimal: a port is a promise
// the domain makes about what it needs, not a wrapper around a library's API.
//
// Module-specific ports (repositories, Mailer, RateLimiter) live next to their module in
// `<module>/ports.ts` and are added to `TransactionContext` by declaration merging, so this file
// never has to know which modules exist.

import type { Principal } from './principal.js';

export interface Clock {
  now(): Date;
}

/**
 * Structured log fields: scalars only, so a payload, an input or a principal object cannot ride
 * along by accident (brief #17a decision 2). Identify actors with `actorRef`, never by address.
 */
export type LogFields = Record<string, string | number | boolean | null>;

/** One JSON line per call in production (`@mycel/observability`); the adapter scrubs values. */
export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

/**
 * Unexpected failures, for an error tracker. Never async for the caller and never throws: a
 * broken tracker must not turn into a second failure. A `UseCaseError` is not reported.
 */
export interface ErrorReporter {
  capture(
    error: unknown,
    context?: {
      tenantId?: string | undefined;
      requestId?: string | undefined;
      job?: string | undefined;
      tags?: Record<string, string>;
    }
  ): void;
}

export interface Ids {
  /** UUIDv7: time-ordered so exports and merges never collide (ADR 002). */
  next(): string;
}

/**
 * Signs and verifies short opaque strings (form timing tokens, double opt-in links). The core
 * decides what goes into a token and when it expires; the adapter only owns the key and the MAC.
 */
export interface Signer {
  sign(payload: string): Promise<string>;
  /** The original payload when the signature is valid, otherwise null. */
  verify(token: string): Promise<string | null>;
  /**
   * A stable rate-limit key for a client address that is not the address itself. The adapter
   * derives a key of its own for it from the signing secret, so no MAC over an address is ever
   * made under the key that signs tokens (TODO #74). Derived, not independent: rotating the
   * secret changes every key, and the rate-limit windows start over.
   */
  hashIp(ip: string): string;
}

/** A domain event as published by a module and consumed by others (ADR 003). */
export interface DomainEvent<TType extends string = string, TProps = Record<string, unknown>> {
  id: string;
  type: TType;
  tenantId: string;
  occurredAt: Date;
  /** Who or what caused it: an operator, an API key, an agent session, a webhook, a backfill. */
  actor: Principal['actor'];
  props: TProps;
}

export interface EventBus {
  /** Publish within the current unit of work; delivery happens after commit (outbox). */
  publish(event: DomainEvent): Promise<void>;
  /**
   * Whether the outbox still keeps this event of the tenant, processed or not. An event is
   * written with the change that caused it and deleted by retention only (jobs.md § Retention),
   * so "no longer there" tells a record past its term from work that has not started.
   */
  exists(id: string): Promise<boolean>;
}

/**
 * An in-process consumer of domain events, fed by the outbox worker after commit. Delivery is
 * at-least-once, so `handle` must be idempotent; the worker records per subscriber which events
 * it has handled so a failure in one subscriber never replays another.
 */
export interface Subscriber {
  /** Stable name; stored in the outbox row once this subscriber has handled the event. */
  name: string;
  types: readonly string[];
  handle(event: DomainEvent): Promise<void>;
}

/** Unit of work: everything a use case does happens inside one tenant-scoped transaction. */
export interface UnitOfWork {
  run<T>(principal: Principal, fn: (tx: TransactionContext) => Promise<T>): Promise<T>;
  /**
   * `run` for work that only reads: an adapter may let the reads of one request share a read-only
   * transaction. Call it through `readIn`; an adapter without it runs each read by itself.
   */
  read?<T>(principal: Principal, fn: (tx: TransactionContext) => Promise<T>): Promise<T>;
}

/** Work that only reads, in a transaction it may share with the request's other reads. */
export const readIn = <T>(
  uow: UnitOfWork,
  principal: Principal,
  fn: (tx: TransactionContext) => Promise<T>
): Promise<T> => (uow.read ? uow.read(principal, fn) : uow.run(principal, fn));

/**
 * What a use case receives inside a transaction. Repositories are added here by each module
 * (declaration merging on this interface) so that `core` never names a database.
 */
export interface TransactionContext {
  principal: Principal;
  events: EventBus;
  clock: Clock;
  ids: Ids;
  signer: Signer;
  /** Carries the request or job context of the front that opened the unit of work. */
  log: Logger;
  /** The erasure register of this tenant (ADR 019 rule 8, TODO #18d). */
  erasures: Erasures;
}

/**
 * The erasure register (ADR 003 rule 5, ADR 019 rule 8; migration 0019). `register` records that
 * a supporter is erased, permanently and without the address (only `emailKey(..., 'erasure')`);
 * `apply` makes every copy of every registered supporter in this tenant anonymous: events and the
 * projection become tombstones (`tombstoneEmail`, empty props and lists; type and time stay, so
 * counts hold), submissions that carry the address go, outbox props are scrubbed, mail intents,
 * queued jobs for those events and admission seats go. The audit log stays: it holds
 * pseudonymous ids only, and so does a rate-limit bucket, which expires within a day (ADR 019
 * rule 8).
 *
 * `apply` is idempotent and returns how many rows it changed, so a second call returns 0. It
 * runs after a restore (`mycel erasures apply`) to erase again what an older backup brought back.
 * Over Postgres it needs the `mycel_erasure` role, which the worker and the CLI can enter and the
 * fronts cannot: a web request registers, the worker applies.
 */
export interface Erasures {
  /** Called only for explicit consent under the address lock. null means erasure wins a tie. */
  admit(email: string, submissionId: string, at: Date): Promise<string | undefined | null>;
  /** No registered address is usable without its current explicit lifecycle evidence. */
  allows(email: string, lifecycleId?: string): Promise<boolean>;
  /**
   * The addresses the supporter's own rows carry (projection and events), tombstones left out:
   * the ones apply erases with the id, so the ones a registration ends (ADR 032 rule 4).
   */
  carried(supporterId: string): Promise<string[]>;
  /**
   * Which of `addresses` the rows of another supporter carry (projection or events, tombstones
   * left out), when that other id has no registration of its own. Such an address is not ended
   * by this supporter's request (ADR 032 rule 4, second amendment of 2026-11-16). Called under
   * the addresses' locks. With `registered` an id with a registration counts too, for as long as
   * its rows are there: the per-person export asks whose a row may be, not what a request ends.
   */
  heldByOthers(
    supporterId: string,
    addresses: readonly string[],
    count?: { registered: boolean }
  ): Promise<string[]>;
  /**
   * One registration: the id with the hash of `email` and of every address in `older`, under
   * each address's lock. A later signup on any of them then needs a lifecycle of its own. The
   * caller leaves out of `older` what `heldByOthers` returns.
   */
  register(supporterId: string, email: string, older?: readonly string[]): Promise<void>;
  /** One supporter's registration and whether a backup holds it; null when it has none. */
  get(supporterId: string): Promise<ErasureRegistration | null>;
  apply(): Promise<number>;
  /**
   * How many registrations this tenant has and how many a backup holds (TODO #29B, 0021). A
   * registration counts as a completed erasure only once it is secured: before that, losing the
   * server and restoring the last backup brings the person back with nothing to erase them again.
   * Only the backup writes `secured` (docker/backup/backup.sh, after `restic backup`).
   */
  status(): Promise<ErasureStatus>;
}

export interface ErasureRegistration {
  registeredAt: Date;
  /** A restic snapshot of this installation holds the registration (0021). */
  secured: boolean;
}

export interface ErasureStatus {
  registered: number;
  /** Registrations a restic snapshot of this installation holds. */
  secured: number;
  /** When the oldest registration no backup holds yet was made; null when all are secured. */
  oldestUnsecuredAt: Date | null;
}

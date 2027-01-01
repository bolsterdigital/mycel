import type { ListChange } from './activity.js';
import type { SupporterEvent } from './events.js';
import type { SupporterFilter, SupporterPage, SupporterPosition } from './listing.js';
import type { SupporterProjection } from './model.js';
import type { SupporterRecordReader } from './record/ports.js';

/** `recipients` are the ones `members` pages through; `skipped` have a blocked address. */
export interface MailAudience {
  recipients: number;
  skipped: number;
}

export interface SupporterRepository {
  /**
   * Serialise writers for one e-mail address until the transaction ends (ADR 019 rule 3). Call it
   * before `resolve`; one lock covers resolving, appending and folding.
   */
  lock(email: string): Promise<void>;
  /** The supporter id for this address, or a fresh one (`ctx.ids`) when nobody has it yet. */
  resolve(email: string): Promise<{ id: string; isNew: boolean }>;
  /** Append to the log; false when an event with this id already exists (idempotent ingest). */
  appendEvent(event: SupporterEvent & { supporter_id: string }): Promise<boolean>;
  eventsFor(supporterId: string): Promise<SupporterEvent[]>;
  getProjection(email: string): Promise<SupporterProjection | null>;
  getProjectionById(id: string): Promise<SupporterProjection | null>;
  /** Only the projector writes here (ADR 003 rule 3). */
  saveProjection(projection: SupporterProjection): Promise<void>;
  /**
   * Supporters with confirmed consent for `list` (ADR 010 rule 5), by id ascending, after the id
   * `after`, at most `limit`: the page a bulk send works through. Pending members are not in it,
   * nor is one whose address is blocked (`mailBlock`), nor a member of any list in `except`.
   */
  members(
    list: string,
    page: { after: string | null; limit: number; except?: readonly string[] }
  ): Promise<SupporterProjection[]>;
  countMembers(list: string): Promise<number>;
  /**
   * The confirmed members of `list` as a bulk send sees them: who gets it and who is left out.
   * Members of any list in `except` are in neither number.
   */
  audience(list: string, except?: readonly string[]): Promise<MailAudience>;
  /**
   * List joins and leaves from `from` up to and including `until`, oldest first, then by event id
   * (`activity.ts`): a `newsletter.subscribed` that is not `confirmed: false` or a `consent.given`
   * joins, a `newsletter.unsubscribed` or `consent.withdrawn` leaves; an event without a list is
   * neither (an erased supporter's events have empty props).
   */
  listChanges(from: Date, until: Date): Promise<ListChange[]>;
  /**
   * The supporters a filter matches (`listing.ts`), newest activity first, after the position
   * `after`, at most `limit`, with the count of every match. An erased supporter matches nothing.
   */
  page(
    filter: SupporterFilter,
    page: { after: SupporterPosition | null; limit: number }
  ): Promise<SupporterPage>;
}

/** How long a reservation without a projection holds its seat (`SupporterAdmissions`). */
export const ADMISSION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Seats for addresses whose projection does not exist yet (ADR 015 rule 3 with ADR 019 rule 3):
 * the projection only grows after the outbox ingest, so `form.submit` reserves the seat in its
 * own transaction and ingest releases it once the projection row exists. Serialised per tenant
 * by `lock`. A reservation older than ADMISSION_WINDOW_MS (7 days) no longer counts and is
 * swept by the next `reserve` of that tenant: a signup whose event never arrived must not hold a
 * seat forever. `release` and that window are the whole lifetime of a reservation, and it stores
 * a hash of tenant and address, not the address (ADR 019 rule 7). `UsageReader.supporters()`
 * counts the projection only (what the admin shows as supporters); `count()` here adds the
 * reservations, because a cap must hold before the worker runs. Rejected: counting
 * `submissions` (every retry of one address would count), and writing the projection from
 * forms (ADR 003 rule 3: only the projector writes it).
 */
export interface SupporterAdmissions {
  /** Serialise admissions of this tenant until the transaction ends. */
  lock(): Promise<void>;
  /**
   * Supporters plus live reservations without a projection, in one statement (one snapshot).
   * With `max`, the limit the caller compares it with, the answer may be a minute old as long as
   * the limit is too far away to be reached in that minute; near the limit it is always exact.
   */
  count(max?: number): Promise<number>;
  /** Whether this address already holds a live reservation. */
  pending(email: string): Promise<boolean>;
  /** Reserve a seat for the address (idempotent); sweeps this tenant's expired reservations. */
  reserve(email: string): Promise<void>;
  /** Release after the projection exists; a missing reservation is fine. */
  release(email: string): Promise<void>;
}

declare module '../ports.js' {
  interface TransactionContext {
    supporters: SupporterRepository;
    admissions: SupporterAdmissions;
    /** What the per-person export reads (`record/export.ts`). */
    supporterRecords: SupporterRecordReader;
  }
}

// Sending is a port (ADR 010 rule 7): the adapter delivers, the mailing domain decides whether
// and what to send. First adapters: Scaleway TEM and a console mailer (packages/mail-tem).
//
// Every send is preceded by an intent row (`MailSend`, ADR 019 rule 6) whose key the adapter
// receives. A provider without an idempotency key (TEM) cannot be asked "did this key arrive";
// it can only list what it accepted, so `lookup` returns provider ids and the core decides, by
// counting, whether one of them belongs to this intent (`settleIntent` in send-attempts.ts). Rejected:
// a status enum on the intent row, which has to be kept in step with three transactions; the
// state is derived from which timestamps are set (docs/reference/mail.md).

import type { BulkMailPolicy, SendingDomainRepository } from './domain/ports.js';
import type { EmailDocument, EmailSite, RenderedEmail } from './email.js';
import type { Actor } from '../principal.js';

export interface MailAddress {
  email: string;
  name?: string;
}

export interface MailMessage {
  from: MailAddress;
  to: MailAddress;
  /** Where an answer goes; absent is `from`. Never in `headers`: a provider has its own field. */
  replyTo?: MailAddress;
  subject: string;
  text: string;
  html: string;
  /** Extra headers, e.g. List-Unsubscribe (RFC 8058) on bulk mail. */
  headers?: Record<string, string>;
  /** Transactional and bulk mail get separate queues and limits (ADR 010 rule 9). */
  stream: 'transactional' | 'bulk';
}

/** A closed time range on the provider's clock. */
export interface MailWindow {
  since: Date;
  until: Date;
}

/**
 * The provider answered, and took nothing, for a reason that concerns the account and not this
 * message: a full quota, too many requests, a key it refuses. The mail waits and is offered again
 * (`REFUSED_GIVE_UP_MS`). Never for a time-out, a 5xx or an answer an adapter does not recognise:
 * those may come after acceptance and stay unknown. A message the provider will never take (a
 * malformed address) is no refusal in this sense either: waiting does not mend it.
 */
export class MailRefusedError extends Error {
  override name = 'MailRefusedError';
}

export interface Mailer {
  /**
   * Deliver one message; `key` is the intent key (`<subscriber>:<event id>`), unique per message.
   * Throws on any failure, including one after the provider may have accepted the message; only
   * `MailRefusedError` says that it certainly did not. `tenantId` is the site it is sent for: a
   * provider that gives each site an account of its own (ADR 010 rule 7) sends from that one.
   */
  send(message: MailMessage, key: string, tenantId: string): Promise<{ providerId: string }>;
  /**
   * Every message the provider accepted for this recipient and subject in the window, in any
   * status. `null` when it cannot say completely: an error, no answer, or more than one page.
   * The adapter lists; it never judges which message is whose.
   */
  lookup(
    message: MailMessage,
    window: MailWindow,
    tenantId: string
  ): Promise<{ providerIds: string[] } | null>;
}

/**
 * What became of a mail after the provider accepted it: `bounced`, the address does not take mail;
 * `complained`, the reader reported it. A refusal of the mail itself (its content, the sender's
 * domain, a full mailbox) is neither: the next mail to that address may well arrive.
 */
export type MailOutcomeKind = 'bounced' | 'complained';

export interface MailOutcome {
  /** What `Mailer.send` returned for it. */
  providerId: string;
  kind: MailOutcomeKind;
  recipient: string;
  /** When the provider last changed the mail. */
  at: Date;
}

/** Reading at the provider what became of its mail; an adapter decides what counts as which. */
export interface MailFeedback {
  /**
   * Every bounce and complaint about the mail created in the window, of all tenants together.
   * `null` when it cannot say completely: an error, no answer, or more than it can page through.
   */
  outcomes(window: MailWindow): Promise<MailOutcome[] | null>;
}

/** The same reading at a provider that gives each site an account of its own. */
export interface SiteMailFeedback {
  /** As `MailFeedback.outcomes`, for one site; empty for a site without an account. */
  outcomesOf(tenantId: string, window: MailWindow): Promise<MailOutcome[] | null>;
}

/** A site's own account at a mail provider, with the key that sends and reads for that site only. */
export interface SiteMailAccount {
  accountId: string;
  secret: string;
}

/**
 * Where an adapter keeps those accounts. Each call is a transaction of its own, never part of a
 * use case: an account opened at the provider exists whether or not that use case commits, and a
 * row that rolled back would leave it there, unknown, holding one of few places.
 */
export interface SiteMailAccounts {
  get(tenantId: string): Promise<SiteMailAccount | null>;
  /** Stores the account, or replaces the key of the one the site has. */
  save(tenantId: string, account: SiteMailAccount): Promise<void>;
}

/**
 * One intent row per message. State is derived (docs/reference/mail.md): no `attemptedAt` means
 * new; `claimedUntil` in the future means in flight; `attemptedAt` without `sentAt` and with the
 * lease expired means unknown until reconciled, or refused when `refusedAt` is set; `sentAt` means
 * done; `abandonedAt` means given up.
 */
export interface MailSend {
  key: string;
  subscriber: string;
  eventId: string;
  attemptedAt: Date | null;
  /** The lease of the attempt in flight; set by `claim`, moved to the failure time by `failed`. */
  claimedUntil: Date | null;
  attempts: number;
  sentAt: Date | null;
  abandonedAt: Date | null;
  /** The last attempt certainly sent nothing (refused, or proven); the next claim clears it. */
  refusedAt: Date | null;
  /** Since when that is so, over the refusals of one wait. */
  refusedSince: Date | null;
  providerId: string | null;
  lastError: string | null;
  /**
   * `sha256(tenant id, lower(recipient), subject)` as hex: intents that a provider listing cannot
   * tell apart share it. Never the address itself. Null on rows from before migration 0013.
   */
  correlation: string | null;
  /** What the provider reported about it later (outcomes/service.ts); null for nothing heard. */
  outcome: MailOutcomeKind | null;
}

export type MailIntent = Pick<MailSend, 'key' | 'subscriber' | 'eventId'> & { correlation: string };

export interface MailSendsRepository {
  get(key: string): Promise<MailSend | null>;
  /**
   * Claim an attempt in one statement: insert the intent, or take it over when it is not sent,
   * not abandoned, its lease has expired and its `attemptedAt` is still `expected` (what the
   * caller read; null for a new intent). Returns the claimed row, or null when another caller
   * holds or took the claim. Commit before the provider call.
   */
  claim(
    intent: MailIntent,
    attempt: { at: Date; until: Date; expected: Date | null }
  ): Promise<MailSend | null>;
  sent(key: string, at: Date, providerId: string | null): Promise<void>;
  /** Record a failed call and end its lease at `at`: the outcome is unknown from then on. */
  failed(key: string, error: string, at: Date): Promise<void>;
  /**
   * Record a certain refusal and end the lease at `at`: nothing was sent, so the claim it took
   * does not count as an attempt.
   */
  refused(key: string, error: string, at: Date): Promise<void>;
  /** Give up. `unsent`: the last attempt provably sent nothing, so offering it again is safe. */
  abandon(key: string, at: Date, unsent?: boolean): Promise<void>;
  /**
   * Open given-up intents again, the longest given up first, at most `limit`: their attempts and
   * their wait start over at `at`. What is known about the last attempt stays, so nothing is sent
   * blind.
   */
  reopen(limit: number, at: Date): Promise<MailSend[]>;
  /** This tenant's intents with this correlation whose attempt started within the range. */
  siblings(correlation: string, attemptedWithin: MailWindow): Promise<MailSend[]>;
  /** The mail a refusal keeps waiting: how much, since when, and what the provider said last. */
  waiting(): Promise<{ count: number; since: Date | null; lastError: string | null }>;
  /**
   * Attempted, not sent, lease expired at `now`, abandoned or not: what #17 shows. Without what
   * `waiting` counts: a full quota can hold thousands, and their outcome is not uncertain.
   */
  unresolved(now: Date): Promise<MailSend[]>;
  /**
   * Counts per day in `zone` since `since`: sent by `sentAt`, given up by `abandonedAt`, and
   * attempted without either and with the lease expired at `now` by `attemptedAt`; what a refusal
   * keeps waiting is on no day yet. Only days with a count; never an address.
   */
  daily(since: Date, now: Date, zone: string): Promise<MailDayCount[]>;
  /** Which of these provider ids are sends of this tenant without an outcome. */
  withoutOutcome(providerIds: readonly string[]): Promise<string[]>;
  /**
   * Store the outcome of the send with this provider id, once: null when this tenant has no such
   * send or its outcome is known.
   */
  recordOutcome(providerId: string, kind: MailOutcomeKind, at: Date): Promise<MailSend | null>;
  /** How many attempts of this subscriber started at or after `since`: the throughput count. */
  attemptedSince(subscriber: string, since: Date): Promise<number>;
}

export interface MailDayCount {
  /** `YYYY-MM-DD` in the zone asked for. */
  day: string;
  sent: number;
  unknown: number;
  abandoned: number;
}

/**
 * Turns an item's mail model into table HTML and a text part (ADR 004 rule 2, ADR 010 rule 6):
 * the core knows no HTML. Pure and synchronous; first adapter `packages/render-email`.
 */
export interface EmailRenderer {
  render(email: EmailDocument): RenderedEmail;
}

/** A stable public address, and the draft page originally created for this list. */
export interface MailArchive {
  list: string;
  locale: string;
  slug: string;
  pageId: string | null;
}

export interface MailArchivesRepository {
  site(): Promise<{ slug: string; defaultLocale: string; locales: string[] }>;
  forList(list: string): Promise<MailArchive[]>;
  forPage(pageId: string): Promise<MailArchive[]>;
  bySlug(slug: string): Promise<MailArchive | null>;
  insert(archive: MailArchive): Promise<boolean>;
  setPage(list: string, pageId: string): Promise<void>;
  lock(): Promise<void>;
}

/** One locale of an edition: the revision that was published then and the mail made from it. */
export interface MailEditionLocale {
  locale: string;
  revisionId: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * One send of one item to one list, as it was sent (ADR 018 rule 4). The repository can add an
 * edition and move its delivery state; nothing changes what was sent.
 */
export interface MailEdition {
  id: string;
  itemId: string;
  list: string;
  /** Confirmed members of the list when it was sent, without the skipped ones. */
  recipients: number;
  /** Confirmed members left out because mail to their address is blocked. */
  skipped: number;
  /**
   * The lists whose confirmed members are left out, because they are told by another edition of the
   * same announcement (follow.ts); empty for any other edition.
   */
  exceptLists: string[];
  sentAt: Date;
  /** The last supporter id the delivery handled; null before the first. */
  deliveredThrough: string | null;
  /** When the delivery reached the end of the list. */
  completedAt: Date | null;
  locales: MailEditionLocale[];
}

/** An edition without its mail, for a list of what an item was sent as. */
export type MailEditionSummary = Omit<
  MailEdition,
  'locales' | 'deliveredThrough' | 'exceptLists'
> & {
  locales: Pick<MailEditionLocale, 'locale' | 'subject'>[];
};

export type EditionScheduleFailure =
  'late' | 'authorization' | 'suspended' | 'readiness' | 'limit' | 'failed';

/** An installation-local plan, distinct from the immutable mail that may result. */
export interface EditionSchedule {
  id: string;
  itemId: string;
  at: Date;
  locales: string[];
  site: EmailSite;
  actor: Actor;
  failure: EditionScheduleFailure | null;
}

export interface MailEditionsRepository {
  /** All writes to a plan hold the content item lock. */
  schedule(itemId: string): Promise<EditionSchedule | null>;
  setSchedule(schedule: EditionSchedule): Promise<void>;
  clearSchedule(itemId: string): Promise<void>;
  insert(
    edition: Omit<MailEdition, 'deliveredThrough' | 'completedAt' | 'exceptLists'> &
      Partial<Pick<MailEdition, 'exceptLists'>>
  ): Promise<void>;
  get(id: string): Promise<MailEdition | null>;
  /** Whether this tenant sent the edition, without reading its mail. */
  exists(id: string): Promise<boolean>;
  /** The editions of one item, newest first. */
  forItem(itemId: string): Promise<MailEditionSummary[]>;
  /** The preceding edition on the same list in this locale, by send time. */
  previous(
    list: string,
    locale: string,
    excludeItemId: string
  ): Promise<{ itemId: string; revisionId: string } | null>;
  advance(id: string, supporterId: string): Promise<void>;
  complete(id: string, at: Date): Promise<void>;
}

/** One mail of a welcome series: an item of the site, so many days after joining the list. */
export interface MailAutomationStep {
  itemId: string;
  delayDays: number;
}

/**
 * A welcome series (ADR 010 rule 10, MY-258): one per list, its steps in order of delay. Only
 * people who join the list while it is on get it, each step at most once (`MailAutomationRun`).
 */
export interface MailAutomation {
  id: string;
  list: string;
  enabled: boolean;
  steps: MailAutomationStep[];
  createdAt: Date;
  updatedAt: Date;
}

/** One person in one series: when they joined, and the last step position handled (-1: none). */
export interface MailAutomationRun {
  automationId: string;
  supporterId: string;
  startedAt: Date;
  through: number;
}

export interface MailAutomationsRepository {
  list(): Promise<MailAutomation[]>;
  get(id: string): Promise<MailAutomation | null>;
  forList(list: string): Promise<MailAutomation | null>;
  /** Insert or replace the series with this id, its steps included. */
  save(automation: MailAutomation): Promise<void>;
  /** Start the series for a person; false when they were in it before (once is once). */
  start(automationId: string, supporterId: string, at: Date): Promise<boolean>;
  run(automationId: string, supporterId: string): Promise<MailAutomationRun | null>;
  /** Mark position `through` handled; false when the run was already there or past it. */
  advance(automationId: string, supporterId: string, through: number): Promise<boolean>;
  /** Per series: how many people started it, and per position how many got that far. */
  reach(automationId: string): Promise<{ started: number; reached: number[] }>;
}

/** What can be followed by mail: a section, or a podcast. */
export interface FollowTarget {
  kind: 'section' | 'podcast';
  id: string;
}

/**
 * Following a section or a podcast by mail (ADR 010 rule 10): the signup form whose list hears of
 * new articles in the section or new episodes of the podcast, and since when it is on. Null
 * `enabledSince` when off.
 */
export interface MailFollow {
  target: FollowTarget;
  formId: string;
  enabled: boolean;
  enabledSince: Date | null;
  updatedAt: Date;
}

/** Why an announcement sent nothing. */
export type MailFollowSkip = 'monthly_limit' | 'no_recipients' | 'no_sending_domain';

/** One article announced to the followers of one of its sections or its podcast: once for each, ever. */
export interface MailFollowAnnouncement {
  itemId: string;
  target: FollowTarget;
  /** The edition that carried it; null when it was skipped. */
  editionId: string | null;
  skipped: MailFollowSkip | null;
  announcedAt: Date;
}

export interface MailFollowsRepository {
  list(): Promise<MailFollow[]>;
  get(target: FollowTarget): Promise<MailFollow | null>;
  /** Insert or replace the follow of its target. */
  save(follow: MailFollow): Promise<void>;
  /** Whether the article was announced before, to any followers, sent or skipped. */
  announced(itemId: string): Promise<boolean>;
  /** Record an announcement; false when these followers were told before (once is once). */
  announce(announcement: MailFollowAnnouncement): Promise<boolean>;
  /** The latest announcement of a section or podcast, sent or skipped. */
  latest(target: FollowTarget): Promise<MailFollowAnnouncement | null>;
}

/** What a mail image is a drawing of; one key has one image, for good. */
export interface MailImageKey {
  itemId: string;
  /** The revision the mail was made from. */
  revisionId: string;
  locale: string;
  blockId: string;
  /** SHA-256 hex of everything the drawing shows, the version of the drawing code included. */
  fingerprint: string;
}

/** An image drawn for a mail (images.ts): a PNG in the blob store under `mailImageKey`. */
export interface MailImage extends MailImageKey {
  id: string;
  /** SHA-256 hex of the bytes. */
  checksum: string;
  width: number;
  height: number;
  alt: string;
  createdAt: Date;
}

/** Adds and reads; nothing changes or removes an image a mail may point at. */
export interface MailImagesRepository {
  get(id: string): Promise<MailImage | null>;
  find(key: MailImageKey): Promise<MailImage | null>;
  /** False when the key has an image already; the stored one stays. */
  insert(image: MailImage): Promise<boolean>;
}

declare module '../ports.js' {
  interface TransactionContext {
    mailSends: MailSendsRepository;
    mailArchives: MailArchivesRepository;
    mailEditions: MailEditionsRepository;
    mailAutomations: MailAutomationsRepository;
    mailFollows: MailFollowsRepository;
    mailImages: MailImagesRepository;
    emailRenderer: EmailRenderer;
    /** The site's own sending domain and how this installation sends bulk mail (domain/). */
    sendingDomain: SendingDomainRepository;
    bulkMail: BulkMailPolicy;
  }
}

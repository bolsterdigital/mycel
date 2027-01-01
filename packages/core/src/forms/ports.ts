// Storage contracts for validated form definitions, immutable submissions and private mail
// settings. Rejected: exposing private recipient configuration through the public form port.
import type { FormMailState, FormMailSettings } from './mail-model.js';
import type { FormDefinition, Submission } from './model.js';

export interface FormRepository {
  list(): Promise<(FormDefinition & { updatedAt: Date | null })[]>;
  lock(id: string): Promise<FormDefinition | null>;
  save(base: FormDefinition, value: FormDefinition): Promise<boolean>;
  findById(id: string): Promise<FormDefinition | null>;
  insert(form: FormDefinition): Promise<void>;
}

export interface SubmissionRepository {
  page(
    filter: {
      formId: string;
      q?: string | undefined;
      status?: 'confirmed' | 'unconfirmed' | undefined;
      from?: string | undefined;
      until?: string | undefined;
    },
    options: { after?: { createdAt: string; id: string } | undefined; limit: number }
  ): Promise<{ rows: Submission[]; total: number }>;
  insert(submission: Submission): Promise<void>;
  findById(id: string): Promise<Submission | null>;
  findByFeedBusinessId(id: string): Promise<Submission | null>;
  /**
   * Record the double opt-in confirmation once: true when this call set `confirmedAt`, false
   * when it was already set (the second click) or the submission does not exist. The single
   * conditional update is what makes `mailing.opt_in.confirm` idempotent (ADR 010 rule 5).
   */
  confirm(id: string, at: Date): Promise<boolean>;
  /**
   * Record that the address confirmed a campaign signature, once, in its own fact: true when this
   * call set `participationConfirmedAt`. Never touches `confirmedAt`, so a signature and a consent
   * confirmation of the same submission cannot turn each other into a no-op (ADR 033 rule 7).
   */
  confirmParticipation(id: string, at: Date): Promise<boolean>;
  /** Forget the consent to show a first name (ADR 049 rule 6); false when there was none. */
  withdrawNameConsent(id: string): Promise<boolean>;
}

/**
 * Fixed-window counter. `hit` counts this attempt and says whether it is within the limit. It
 * runs in the use case's transaction, so a rejected attempt must still commit: use cases return
 * a `rejected` result instead of throwing.
 */
export interface RateLimiter {
  hit(key: string, limit: { max: number; windowSeconds: number }): Promise<boolean>;
  /**
   * Sliding window of one: true when no earlier successful `cooldown` on `key` happened in the
   * last `seconds`, and records this one; false records nothing, so a refused attempt never
   * extends the wait (a bot could otherwise keep a real address closed forever). At most one
   * day: the hourly sweep deletes older windows (brief form-intake § 1); every adapter refuses
   * a longer one with `checkCooldown`.
   */
  cooldown(key: string, seconds: number): Promise<boolean>;
  /** Forget the last success of `cooldown` on `key`: what it was for did not happen. */
  release(key: string): Promise<void>;
}

/** The longest cooldown a `RateLimiter` remembers: the hourly sweep keeps a day of windows. */
export const MAX_COOLDOWN_SECONDS = 24 * 60 * 60;

/** Throws when `seconds` is outside (0, one day], so memory and Postgres refuse alike. */
export function checkCooldown(seconds: number): void {
  if (!(seconds > 0 && seconds <= MAX_COOLDOWN_SECONDS))
    throw new Error(`cooldown: ${seconds}s is outside (0, one day]`);
}

declare module '../ports.js' {
  interface TransactionContext {
    forms: FormRepository;
    submissions: SubmissionRepository;
    rateLimits: RateLimiter;
  }
}

export interface FormMailRepository {
  get(): Promise<FormMailState>;
  reserveBudget(month: string, count: number, max: number): Promise<boolean>;
  save(baseVersion: number, value: FormMailSettings): Promise<FormMailState | null>;
}
declare module '../ports.js' {
  interface TransactionContext {
    formMail: FormMailRepository;
  }
}

export interface FormFeedRepository {
  get(): Promise<import('./feed/model.js').FormFeedState>;
  save(
    baseVersion: number,
    value: import('./feed/model.js').FormFeedSettings,
    actor: NonNullable<import('./feed/model.js').FormFeedState['actor']>
  ): Promise<import('./feed/model.js').FormFeedState | null>;
}
declare module '../ports.js' {
  interface TransactionContext {
    formFeeds: FormFeedRepository;
  }
}

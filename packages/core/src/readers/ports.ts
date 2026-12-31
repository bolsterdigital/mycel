// Storage for reader sign-in and what a reader holds: the pending links, the sessions and the
// personal podcast feeds of one tenant. All run inside a use case's tenant transaction like any
// repository. None is the tenant's data in the export sense: a link lives fifteen minutes, a
// session twelve hours, and a feed's address hangs on this installation (ADR 048).

import type { PersonalFeed } from '../content/podcast/personal.js';
import type { ReaderSession, SigninLink } from './model.js';

export interface SigninLinkRepository {
  insert(link: SigninLink): Promise<void>;
  get(id: string): Promise<SigninLink | null>;
  /**
   * Use the link once, in one statement: sets `consumedAt` when the row has this token hash, is
   * not consumed and has not expired at `at`, and returns it. Null otherwise, so of two callers
   * with the same token exactly one gets the row.
   */
  consume(id: string, tokenHash: string, at: Date): Promise<SigninLink | null>;
}

export interface ReaderSessionRepository {
  insert(session: ReaderSession): Promise<void>;
  /** The session when it is neither revoked nor expired at `at`. */
  getLive(id: string, at: Date): Promise<ReaderSession | null>;
  /** End one session; false when it was already over or never existed. */
  revoke(id: string, at: Date): Promise<boolean>;
}

/** The podcast addresses of supporters (ADR 048): made and deleted, never changed. */
export interface PersonalFeedRepository {
  get(id: string): Promise<PersonalFeed | null>;
  ofSupporter(supporterId: string): Promise<PersonalFeed[]>;
  /** Stores the feed in place of the one its supporter has for this podcast, which ends. */
  replace(feed: PersonalFeed): Promise<void>;
  /** Ends the supporter's feed of a podcast; false when there is none. */
  remove(supporterId: string, podcastId: string): Promise<boolean>;
}

declare module '../ports.js' {
  interface TransactionContext {
    signinLinks: SigninLinkRepository;
    readerSessions: ReaderSessionRepository;
    personalFeeds: PersonalFeedRepository;
  }
}

// Storage of a site's one starter row, in the tenant's transaction like any repository, and the
// photos, which come with the installation and are no tenant data.

import type { StarterRecord, StarterTopic } from './model.js';

export interface StarterRepository {
  /** Null for a site that never asked for examples. */
  get(): Promise<StarterRecord | null>;
  /**
   * Puts the site in the queue; false when it waits there already or has its examples. One
   * statement decides, so of two requests at the same moment exactly one hears true.
   */
  request(asked: Pick<StarterRecord, 'pack' | 'locale' | 'topic'>, at: Date): Promise<boolean>;
  /** Ends the wait; false when the site was not in the queue. */
  settle(state: 'placed' | 'failed', at: Date): Promise<boolean>;
}

/** The AVIF of one of a topic's photos, by its key in `topics/`. */
export type LoadStarterPhoto = (topic: StarterTopic, photo: string) => Promise<Uint8Array>;

declare module '../ports.js' {
  interface TransactionContext {
    starter: StarterRepository;
  }
}

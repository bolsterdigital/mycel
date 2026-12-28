// Storage of announcements (ADR 045, migration 0113). A row is locked before it is changed, and
// the item it leads to after that (rule 9); `content.item.delete` takes only the item and then
// reads the bars, so the two cannot wait for each other. Rejected: the choice between bars as a
// query (`order by ... limit 1`), which would need the publication, campaign and event rules in
// SQL beside the ones in core.

import type { Announcement } from './model.js';

export interface AnnouncementRepository {
  get(id: string): Promise<Announcement | null>;
  /** The announcement, locked for the rest of the transaction. */
  lock(id: string): Promise<Announcement | null>;
  /** Newest first. */
  list(offset: number, limit: number): Promise<Announcement[]>;
  /**
   * Every one that is on and not past an end of its own at `now`, planned ones included. Whether
   * the target of one that follows it has ended is the caller's to find out.
   */
  running(now: Date): Promise<Announcement[]>;
  insert(announcement: Announcement): Promise<void>;
  /** Writes a locked announcement. */
  update(announcement: Announcement): Promise<void>;
  remove(id: string): Promise<void>;
}

declare module '../ports.js' {
  interface TransactionContext {
    announcements: AnnouncementRepository;
  }
}

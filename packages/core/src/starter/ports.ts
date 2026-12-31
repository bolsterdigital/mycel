// Storage of a site's one starter row, in the tenant's transaction like any repository, and the
// photos, which come with the installation and are no tenant data.

import type {
  FirstStep,
  FirstStepMoments,
  StarterExample,
  StarterInput,
  StarterRecord,
  StarterTopic,
} from './model.js';

export interface StarterRepository {
  /**
   * Null for a site that did not come filled. A site that never asked and whose first page came
   * from a key of the hoster answers `hoster`, `placed`, from the moment that page is there;
   * `keepSteps` makes that a row. The archive page of a newsletter is not counted as the first.
   */
  get(): Promise<StarterRecord | null>;
  /**
   * Puts the site in the queue; false when it waits there already or has its examples. One
   * statement decides, so of two requests at the same moment exactly one hears true.
   */
  request(asked: Pick<StarterInput, 'pack' | 'locale' | 'topic'>, at: Date): Promise<boolean>;
  /** Ends the wait; false when the site was not in the queue. */
  settle(state: 'placed' | 'failed', at: Date): Promise<boolean>;
  /**
   * What is still an example, oldest first: the items outside the trash of which the starter or a
   * key of the hoster sent every revision, and that were there when the site was settled or came
   * while such a key worked. Empty while the site waits for the starter. The page with the archive of a newsletter is left out: it comes with
   * the first signup form, the starter's too, and belongs to that form.
   */
  examples(): Promise<StarterExample[]>;
  /**
   * Keep `at` as the moment these steps were first done and answer every moment kept. A step that
   * has one keeps it, also against a transaction that found the same step a moment later. Only a
   * site whose examples are there has steps: any other keeps nothing.
   */
  keepSteps(steps: readonly FirstStep[], at: Date): Promise<FirstStepMoments>;
  /** Whether this member put the first steps away; null when they are no member of this site. */
  stepsHidden(operatorId: string): Promise<boolean | null>;
  /** Put them away for this member alone, or bring them back; false when they are no member. */
  hideSteps(operatorId: string, hidden: boolean): Promise<boolean>;
}

/** The AVIF of one of a topic's photos, by its key in `topics/`. */
export type LoadStarterPhoto = (topic: StarterTopic, photo: string) => Promise<Uint8Array>;

declare module '../ports.js' {
  interface TransactionContext {
    starter: StarterRepository;
  }
}

// Storage of a site's visibility and of its team's view passes, in the tenant's
// transaction like any repository. Who asks before a tenant context exists (the site directory,
// the identity store) reads the setting there, with the entitlements it belongs to.

import type { SiteVisibility } from './model.js';

export interface SiteVisibilityRepository {
  /** `public` for a site that never chose. */
  get(): Promise<SiteVisibility>;
  set(visibility: SiteVisibility, at: Date): Promise<void>;
}

/** An issued code, before a browser turned it into a pass; only hashes are stored. */
export interface NewSitePass {
  id: string;
  operatorId: string;
  /** Of the secret in the browser that began (ADR 047 rule 5). */
  stateHash: string;
  codeHash: string;
  createdAt: Date;
  /** Until when the code works; redeeming moves it to the end of the pass. */
  expiresAt: Date;
}

/** What a pass that stands says to the site's address. It names nobody: nobody there may know. */
export interface SitePass {
  /** Its holder put the team's bar away (ADR 047 rule 11). */
  barHidden: boolean;
}

export interface SitePassRepository {
  insert(pass: NewSitePass): Promise<void>;
  /** Keep the operator's newest `keep` rows on this site and end the others. */
  prune(operatorId: string, keep: number): Promise<void>;
  /**
   * Turn a code into a pass once, in one statement: true when an unused row has this code and
   * this state and has not expired at `at`. Of two callers with the same code one gets it.
   */
  redeem(
    match: { codeHash: string; stateHash: string },
    pass: { tokenHash: string; at: Date; expiresAt: Date }
  ): Promise<boolean>;
  /** The pass with this token while it stands at `at`, or null. Its row goes with the membership. */
  standing(tokenHash: string, at: Date): Promise<SitePass | null>;
  /** Keep whether the team's bar is put away, on the pass with this token while it stands. */
  setBarHidden(tokenHash: string, barHidden: boolean, at: Date): Promise<void>;
}

declare module '../ports.js' {
  interface TransactionContext {
    siteVisibility: SiteVisibilityRepository;
    sitePasses: SitePassRepository;
  }
}

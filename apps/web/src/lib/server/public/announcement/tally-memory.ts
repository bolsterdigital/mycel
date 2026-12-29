// The count in the announcement bar, kept for fifteen seconds (ADR 045 rule 11): the bar stands on
// every page of a site, and counting signatures or gifts for each of them would make a busy
// campaign slow down its own site. The only other tenant data the web process keeps between
// requests is the same total for the pages of a large campaign (ADR 033 rule 8). It is this narrow
// on purpose: one public total per tenant and campaign, nothing about a person, and an old one is
// gone after a quarter of a minute without anyone clearing it.
//
// One read at a time per campaign: everyone who asks while it runs waits for the same answer. The
// fifteen seconds start when the read does, so a slow one is not kept for longer. A read that
// fails is reported and leaves the bar without a count for the same time, so a page never fails
// over a number beside it and a database in trouble is not asked again by every page.
// Rejected: a shared cache (one more service for one number per site), a count that is written
// down when it changes (a second record beside the rows it counts), and no memory at all.

import type { CampaignTally } from '../../../campaign-count.js';
import type { Site } from '../../site.js';

const KEEP_MS = 15_000;
/** A bound, not a budget: a site shows one bar at a time, so this is a process with 500 of them. */
const MAX_KEPT = 500;

interface Kept {
  tally: Promise<CampaignTally | null>;
  /** When to ask again; null while the read runs. */
  until: number | null;
}

/** Reads a campaign's public count through the memory; null without one to show. */
export function tallyMemory(source: {
  load: (site: Site, campaignId: string) => Promise<CampaignTally | null>;
  failed: (error: unknown) => void;
  now?: () => number;
}): typeof source.load {
  const { load, failed, now = Date.now } = source;
  const kept = new Map<string, Kept>();
  return (site, campaignId) => {
    const key = `${site.tenant.id}:${campaignId}`;
    const found = kept.get(key);
    if (found && (found.until === null || now() < found.until)) return found.tally;
    const until = now() + KEEP_MS;
    const entry: Kept = {
      until: null,
      tally: load(site, campaignId)
        .catch((error: unknown) => {
          failed(error);
          return null;
        })
        .finally(() => {
          entry.until = until;
        }),
    };
    // Last in, so the first key is the one that was read longest ago.
    kept.delete(key);
    if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
    kept.set(key, entry);
    return entry.tally;
  };
}

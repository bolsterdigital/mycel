// The count in the announcement bar, kept for fifteen seconds (ADR 045 rules 11 and 13): the bar
// stands on every page of a site and its live tally asks for more, and counting signatures or gifts
// for each of them would make a busy campaign slow down its own site. The only other tenant data
// the web process keeps between requests is the same total for the pages of a large campaign (ADR
// 033 rule 8). It is this narrow on purpose: per tenant and campaign one public total and how long
// ago the latest acts in it were, nothing about a person, and an old one is gone after a quarter of
// a minute without anyone clearing it.
//
// One read at a time per campaign: everyone who asks while it runs waits for the same answer. The
// fifteen seconds start when the read does, so a slow one is not kept for longer. A read that
// fails is reported and leaves the bar without a count for the same time, so a page never fails
// over a number beside it and a database in trouble is not asked again by every page.
// Rejected: a shared cache (one more service for one number per site), a count that is written
// down when it changes (a second record beside the rows it counts), and no memory at all.

import type { LiveCampaign } from '@mycel/core';
import type { Site } from '../../site.js';

const KEEP_MS = 15_000;
/** A bound, not a budget: a site shows one bar at a time, so this is a process with 500 of them. */
const MAX_KEPT = 500;

/** What was read, with the moment of reading: the ages in it count from there. */
export interface KeptCount {
  live: LiveCampaign | null;
  readAt: number;
}

interface Kept {
  count: Promise<KeptCount>;
  /** When to ask again; null while the read runs. */
  until: number | null;
}

/** Reads a campaign's public count through the memory; `live` is null without one to show. */
export function tallyMemory(source: {
  load: (site: Site, campaignId: string) => Promise<LiveCampaign | null>;
  failed: (error: unknown) => void;
  now?: () => number;
}): (site: Site, campaignId: string) => Promise<KeptCount> {
  const { load, failed, now = Date.now } = source;
  const kept = new Map<string, Kept>();
  return (site, campaignId) => {
    const key = `${site.tenant.id}:${campaignId}`;
    const found = kept.get(key);
    if (found && (found.until === null || now() < found.until)) return found.count;
    const readAt = now();
    const entry: Kept = {
      until: null,
      count: load(site, campaignId)
        .catch((error: unknown) => {
          failed(error);
          return null;
        })
        .then((live) => {
          entry.until = readAt + KEEP_MS;
          return { live, readAt };
        }),
    };
    // Last in, so the first key is the one that was read longest ago.
    kept.delete(key);
    if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
    kept.set(key, entry);
    return entry.count;
  };
}

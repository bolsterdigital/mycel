// A site's sending domain (ADR 010 rule 8): the domain its bulk mail goes out from, the DNS
// records that domain needs and whether each was found. The mail provider names the records and
// looks them up (ports.ts); what counts as verified is decided here, so every provider is held to
// the same rule: the provider accepts the domain, every record it requires is there, and so is a
// DMARC policy, whatever the provider thinks of it.
//
// Warm-up is a ceiling per 24 hours on a domain's first days of bulk mail, next to the tenant's
// `mail.bulk_per_minute`. It starts with the first bulk mail, not with verification: a domain
// verified a month ago that never sent is as unknown to a mailbox provider as a new one.
// Rejected: a lower rate per minute (a list of three hundred would take five hours to leave,
// and a small list needs no warming at all) and a ceiling that follows what was really sent the
// days before (a second counter to keep, for a difference no site has yet).

import { z } from 'zod';
import type { MailAddress } from '../ports.js';
import type { BulkMailPolicy } from './ports.js';

export const SendingDomainRecord = z.object({
  type: z.enum(['CNAME', 'TXT', 'MX']),
  /** The full name the record goes on, `selector._domainkey.example.org`. */
  name: z.string().min(1).max(300),
  value: z.string().min(1).max(2000),
  purpose: z.enum(['dkim', 'return_path', 'spf', 'dmarc']),
  /** The provider does not accept the domain without it. */
  required: z.boolean(),
  /** What the provider saw in DNS when it last looked. */
  found: z.boolean(),
});
export type SendingDomainRecord = z.infer<typeof SendingDomainRecord>;

/** A record bulk mail waits for: one the provider requires, and DMARC always. */
export const blocks = (record: SendingDomainRecord): boolean =>
  !record.found && (record.required || record.purpose === 'dmarc');

/**
 * Whether bulk mail may go out from the domain. A provider that reports no DMARC record at all
 * verifies nothing: its adapter owes the lookup (ports.ts).
 */
export function recordsVerify(state: {
  usable: boolean;
  records: readonly SendingDomainRecord[];
}): boolean {
  return (
    state.usable && state.records.some((r) => r.purpose === 'dmarc') && !state.records.some(blocks)
  );
}

/** The local part of an address: `news` of `news@example.org`. */
const localPart = (address: string): string => address.slice(0, address.lastIndexOf('@'));

/** Where a site's bulk mail goes out from: its own domain, the installation's address, nowhere. */
export const BulkRoute = z.enum(['own', 'installation', 'none']);
export type BulkRoute = z.infer<typeof BulkRoute>;

/** Why that is nowhere: a domain the site has yet to set up, or an installation that sends none. */
export const BulkRefusal = z.enum(['no-sending-domain', 'not-offered']);
export type BulkRefusal = z.infer<typeof BulkRefusal>;

type Policy = Pick<BulkMailPolicy, 'sendsFrom'>;

/**
 * The one place that decides whether a site may send bulk mail and from where, for a send, its
 * preview and a retry alike: its own domain once that is verified, else the installation's
 * address where that is allowed, and nothing where the installation sends none.
 */
export function bulkRoute(
  { sendsFrom }: Policy,
  domain: { verifiedAt: Date | null } | null
): BulkRoute {
  if (sendsFrom === 'none') return 'none';
  if (domain?.verifiedAt) return 'own';
  return sendsFrom === 'site' ? 'none' : 'installation';
}

/** Why a site may send no bulk mail, or null when it may; `mailing.edition.*` refuses with it. */
export function bulkRefusal(
  policy: Policy,
  domain: { verifiedAt: Date | null } | null
): BulkRefusal | null {
  if (bulkRoute(policy, domain) !== 'none') return null;
  return policy.sendsFrom === 'none' ? 'not-offered' : 'no-sending-domain';
}

/**
 * The address bulk mail goes out from on a route, or null when that is nowhere. `from` is the
 * installation's own address (MAIL_FROM); its local part names every site's sender, so
 * `news@host.example` becomes `news@site.example`.
 */
export function bulkAddress(
  from: string,
  route: BulkRoute,
  domain: { domain: string } | null
): string | null {
  if (route === 'none') return null;
  return route === 'own' && domain ? `${localPart(from)}@${domain.domain}` : from;
}

/** The address a site's bulk mail goes out from, or null when it may send none. */
export const bulkSender = (
  from: string,
  policy: Policy,
  domain: { domain: string; verifiedAt: Date | null } | null
): string | null => bulkAddress(from, bulkRoute(policy, domain), domain);

/**
 * Who a single mail to a visitor is from: the site, at the installation's own address. A visitor
 * knows the organisation and not the software it runs on, so a mail under another name reads as
 * spam. Mail to the team (an invitation, a result) keeps the installation's name, the one they
 * sign in under.
 */
export const siteSender = (from: MailAddress, site: { name: string }): MailAddress => ({
  email: from.email,
  name: site.name,
});

const DAY_MS = 24 * 60 * 60 * 1000;
/** Bulk mails a domain may start in its first 24 hours; doubles every day after. */
export const WARM_UP_START = 500;
/** After this many days the ceiling is gone: the tenth day allows 256,000. */
export const WARM_UP_DAYS = 10;

/**
 * The most bulk mails a domain may start per 24 hours at `now`, or null when it is warm.
 * `firstBulkAt` is when its first bulk mail left; null before that, which is day one.
 */
export function warmUpDailyMax(firstBulkAt: Date | null, now: Date): number | null {
  const days = firstBulkAt ? Math.floor((now.getTime() - firstBulkAt.getTime()) / DAY_MS) : 0;
  if (days >= WARM_UP_DAYS) return null;
  return WARM_UP_START * 2 ** Math.max(0, days);
}

/** When the ceiling ends; null before the first bulk mail, when nothing counts down yet. */
export const warmUpEnds = (firstBulkAt: Date | null): Date | null =>
  firstBulkAt ? new Date(firstBulkAt.getTime() + WARM_UP_DAYS * DAY_MS) : null;

/** The most newsletters a domain may start per 24 hours, and how that number moves. */
export interface DailyCeiling {
  dailyMax: number;
  /** It doubles every day until the domain is warm; false for a ceiling the hoster raises. */
  grows: boolean;
  /** When it ends by itself; null before the first bulk mail, and for one that does not. */
  until: Date | null;
}

/**
 * The ceiling that holds now: the lower of the warm-up and `cap`, the tenant's `mail.bulk_per_day`
 * or, when that is 0, what the mailer allows a new account (`BulkMailPolicy.dailyMax`).
 */
export function dailyCeiling(
  firstBulkAt: Date | null,
  now: Date,
  { perDay, policy }: { perDay: number; policy: Pick<BulkMailPolicy, 'dailyMax'> }
): DailyCeiling | null {
  const warm = warmUpDailyMax(firstBulkAt, now);
  const cap = perDay || policy.dailyMax || null;
  if (cap !== null && (warm === null || cap <= warm))
    return { dailyMax: cap, grows: false, until: null };
  return warm === null ? null : { dailyMax: warm, grows: true, until: warmUpEnds(firstBulkAt) };
}

/** A sending domain as a front shows it. */
export const SendingDomain = z.object({
  domain: z.string(),
  records: z.array(SendingDomainRecord),
  verifiedAt: z.string().datetime().nullable(),
  lastCheckedAt: z.string().datetime().nullable(),
  /** Daily checks in a row that did not verify; three withdraw the verification. */
  checkFailures: z.number().int().nonnegative(),
  /** The daily ceiling (`dailyCeiling`), null without one or while the domain is not verified. */
  warmUp: z
    .object({
      dailyMax: z.number().int().positive(),
      /** Whether it doubles every day; false when only the hoster raises it. */
      grows: z.boolean(),
      /** Null until the first bulk mail starts the count, and when it does not grow. */
      until: z.string().datetime().nullable(),
    })
    .nullable(),
});
export type SendingDomain = z.infer<typeof SendingDomain>;

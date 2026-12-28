// Removing a site (ADR 015 rule 7 as amended 2026-12-28): what the platform API, the command line
// and the worker share. A removal is a row in the installation register, written by the platform
// and carried out by the worker or the command line under a role of its own (ADR 011 rule 2); it
// runs under no tenant, so it is no use case and no MCP tool.
//
// Rejected: removing in the request that asks (the fronts would need a role that deletes, and the
// files and the mail provider are not a transaction), and a soft "deleted" status on the tenant
// (every reader of every table would have to know it, and nothing would be gone).

import { z } from 'zod';
import { UseCaseError } from '../errors.js';
import { SendingDomainUnavailableError } from '../mailing/domain/ports.js';
import { SubscriptionStatus, isSubscriptionFinal } from '../money/subscription-model.js';
import type { TransactionContext } from '../ports.js';

/** How long the slug of a removed site stays taken, so nobody takes over a known address. */
export const REMOVED_SLUG_HOLD_DAYS = 90;

/** The body of `POST /platform/tenants/:id/delete`. */
export const TenantRemovalInput = z
  .object({
    /** ADR 035 for every operator this removal leaves without a site and without a key. */
    eraseOperators: z.boolean().optional(),
  })
  .strict();
export type TenantRemovalInput = z.infer<typeof TenantRemovalInput>;

/** One row of the register. It names a site and a platform actor, never a person. */
export interface TenantRemoval {
  tenantId: string;
  slug: string;
  requestedAt: Date;
  /** The platform actor of the audit log: a token fingerprint, `cli`. */
  requestedBy: string;
  eraseOperators: boolean;
  /** When rows and files were gone; null while the worker still has to. */
  appliedAt: Date | null;
  revokedAt: Date | null;
}

/** What one run removed of one site. */
export interface TenantRemovalResult {
  tenantId: string;
  slug: string;
  /** Rows deleted, over every table. */
  rows: number;
  /** Files deleted from the store. */
  files: number;
  /** Operator accounts erased because this was their only site (`eraseOperators`). */
  operators: number;
}

/** Everything the store holds of one site: its media and video, and the archives it asked for. */
export const tenantBlobPrefixes = (tenantId: string): string[] => [
  `tenants/${tenantId}/`,
  `exports/${tenantId}/`,
];

/** Whether `removal` still keeps its slug from a new site at `now`. */
export const holdsSlug = (
  removal: Pick<TenantRemoval, 'requestedAt' | 'revokedAt'>,
  now: Date
): boolean =>
  removal.revokedAt === null &&
  now.getTime() - removal.requestedAt.getTime() < REMOVED_SLUG_HOLD_DAYS * 24 * 60 * 60 * 1000;

/** Only a suspended site is removed: a wrong slug then never costs a living one. */
export const removalNeedsSuspension = (slug: string): UseCaseError =>
  new UseCaseError('conflict', `${slug} is not suspended; suspend a site before removing it`);

/**
 * ADR 015 rule 7 starts with the gifts. Mycel charges a mandate itself, so a gift that still runs
 * would stop without a word to its giver; ending it is the site's own act, with its notice.
 */
export const removalNeedsEndedGifts = (slug: string): UseCaseError =>
  new UseCaseError(
    'conflict',
    `${slug} still has a recurring gift or membership that runs; cancel them on the site before removing it`
  );

/** Whether the site of this transaction has a recurring gift or membership that is not over. */
export async function hasRunningGifts(ctx: TransactionContext): Promise<boolean> {
  for (const status of SubscriptionStatus.options)
    if (!isSubscriptionFinal(status) && (await ctx.subscriptions.list({ status }, 0, 1)).length)
      return true;
  return false;
}

/**
 * Tell the mail provider to forget the site's sending domain, before the row that names the
 * registration goes. As in `mailing.domain.remove`: a provider that cannot be reached does not
 * hold up the removal, because a registration it keeps verifies nothing later.
 */
export async function releaseSendingDomain(ctx: TransactionContext): Promise<boolean> {
  const row = await ctx.sendingDomain.get();
  if (!row?.providerRef || !ctx.bulkMail.domains) return false;
  try {
    await ctx.bulkMail.domains.remove(row.providerRef);
    return true;
  } catch (e) {
    if (!(e instanceof SendingDomainUnavailableError)) throw e;
    return false;
  }
}

export const slugHeldByRemoval = (slug: string, until: Date): UseCaseError =>
  new UseCaseError(
    'conflict',
    `the slug "${slug}" belonged to a removed site and stays taken until ${until.toISOString().slice(0, 10)}`
  );

/** An archive of a removed site would be removed again by the next run. */
export const tenantWasRemoved = (tenantId: string): UseCaseError =>
  new UseCaseError(
    'conflict',
    `the site ${tenantId} was removed from this installation; revoke the removal before bringing it back`
  );

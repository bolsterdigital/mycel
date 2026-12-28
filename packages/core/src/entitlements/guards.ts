// The two checks of ADR 015 rule 3, over the Principal, so a use case enforces its entitlement
// once and in core (never in a front). Both refuse with `limit_exceeded`, which every front
// renders as "upgrade or contact your host" without naming a price. Suspension is a property of
// the tenant, enforced once for every command in `Invoker.run` (`guardSuspended`); `requireActive`
// is that same answer for work that runs outside the Invoker.

import { UseCaseError } from '../errors.js';
import type { TransactionContext } from '../ports.js';
import type { Principal } from '../principal.js';
import type { FeatureName, LimitName } from './model.js';

export function entitled(principal: Principal, feature: FeatureName): boolean {
  const e = principal.entitlements;
  if (feature.startsWith('blocks.')) return e.blocks[feature.slice('blocks.'.length)] !== false;
  return e[feature as Exclude<FeatureName, `blocks.${string}`>];
}

/**
 * `issue` replaces the generic key where a module has its own wording for the editor (assist
 * says "assistance is not available" rather than naming the entitlement); the check is the same.
 * `params` says which thing was refused, for a front that names it (a block's type).
 */
export function requireEntitled(
  principal: Principal,
  feature: FeatureName,
  issue = 'entitlements.feature-off',
  params?: Record<string, string>
): void {
  if (!entitled(principal, feature))
    throw new UseCaseError('limit_exceeded', `this site is not entitled to ${feature}`, [
      { path: '', message: issue, ...(params ? { params } : {}) },
    ]);
}

/** Whether this tenant's document makes `limit` soft (ADR 015 rule 9). */
export const softLimit = (principal: Pick<Principal, 'entitlements'>, limit: LimitName): boolean =>
  (principal.entitlements.soft_limits as readonly LimitName[]).includes(limit);

/**
 * The number at which growth is refused: the limit itself when it is hard, the ceiling above a
 * soft mail limit, and no number at all above a soft supporter limit. The one place that reads
 * softness, so every check of a limit that can be soft asks here and never reads the key itself.
 * A ceiling under its limit means nothing and is the limit: soft mail without a ceiling is hard.
 */
export function enforcedLimit(
  principal: Pick<Principal, 'entitlements'>,
  limit: LimitName
): number {
  const e = principal.entitlements;
  if (!softLimit(principal, limit)) return e[limit];
  return limit === 'mail.monthly_max'
    ? Math.max(e['mail.monthly_max'], e['mail.monthly_ceiling'])
    : Number.POSITIVE_INFINITY;
}

/**
 * Refuses when `add` more would take `current` past what the tenant may grow to
 * (`enforcedLimit`); at the limit is fine.
 */
export function withinLimit(
  // The entitlements alone, so a platform operation without a principal counts the same way
  // (the admin restore of ADR 035 rule 3).
  ctx: { principal: Pick<TransactionContext['principal'], 'entitlements'> },
  limit: LimitName,
  current: number,
  add = 1,
  issue = `entitlements.limit.${limit}`
): void {
  const max = enforcedLimit(ctx.principal, limit);
  if (current + add > max)
    throw new UseCaseError('limit_exceeded', `this site has reached ${limit} (${max})`, [
      { path: '', message: issue },
    ]);
}

/**
 * A limit as a number, for work that paces itself by it instead of refusing at it (the bulk mail
 * throughput): a rate has no "current plus one" for `withinLimit` to compare.
 */
export const limitOf = (principal: Pick<Principal, 'entitlements'>, limit: LimitName): number =>
  principal.entitlements[limit];

/**
 * For work that runs outside `Invoker.run` (a scheduled publication, TODO #8a): the same answer
 * `guardSuspended` gives a command. A job handler calls it before it changes anything visible
 * and, on `suspended`, returns `{ next }` to try again later without losing its payload (the
 * pinned revision), rather than letting the throw consume an attempt (ADR 015 rule 7).
 */
export function requireActive(principal: Principal): void {
  if (!active(principal))
    throw new UseCaseError('suspended', 'this site is suspended; only reading and export work');
}

/** The test behind `requireActive`, for a handler that answers a suspension without a throw. */
export function active(principal: Principal): boolean {
  return principal.tenantStatus !== 'suspended';
}

/** Reserve accepted form actions atomically; sent messages alone miss pending/unknown effects. */
export async function reserveFormMailBudget(
  ctx: TransactionContext,
  month: string,
  count: number
): Promise<void> {
  const max = enforcedLimit(ctx.principal, 'mail.monthly_max');
  if (!(await ctx.formMail.reserveBudget(month, count, max)))
    throw new UseCaseError('limit_exceeded', 'entitlements.limit.mail.monthly_max', [
      { path: '', message: 'entitlements.limit.mail.monthly_max' },
    ]);
}

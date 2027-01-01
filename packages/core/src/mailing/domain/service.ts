// The sending domain of one site (ADR 010 rule 8): read, add, verify and remove, plus the daily
// re-check and the question every bulk sender asks first, `requireBulkSender`. One domain per
// site, the site's own data under RLS; registering and looking up DNS is the mail provider's
// (ports.ts), so nothing here knows a selector or a provider's name.
//
// Verifying follows custom hostnames (tenants/service.ts): a check that finds the records sets
// `verifiedAt` once and resets the run of misses; a check that does not reports what is missing
// and changes nothing. Withdrawing is the daily job's policy: three misses in a row, so a DNS
// outage or a record removed by accident costs no newsletter within three days. A provider that
// does not answer counts as nothing. A check decides only about the registration it read: one
// that was removed or replaced while the provider looked gets nothing stored (ports.ts).
//
// Rejected: verifying inside `add` (the records cannot be in DNS yet), keeping the old
// registration when a domain is removed and added again (its DNS records would verify the new
// one), and one platform job that walks every site's domain (a cross-tenant read of tenant data,
// ADR 011 rule 1).

import { z } from 'zod';
import { limitOf, requireEntitled } from '../../entitlements/guards.js';
import { UseCaseError } from '../../errors.js';
import type { JobOutcome } from '../../jobs/ports.js';
import { jobKey } from '../../jobs/types.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import { normalizeCustomHostname } from '../../tenants/model.js';
import { iso } from '../../util/date.js';
import {
  BulkRefusal,
  BulkRoute,
  SendingDomain,
  bulkRefusal,
  bulkRoute,
  dailyCeiling,
  recordsVerify,
  type SendingDomainRecord,
} from './model.js';
import {
  SendingDomainUnavailableError,
  type ProviderDomain,
  type SendingDomainProvider,
  type SendingDomainRow,
} from './ports.js';
import '../../jobs/ports.js';

/** How often a sending domain is re-checked, and after how many misses in a row it lapses. */
export const DOMAIN_REVERIFY_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const DOMAIN_REVERIFY_MAX_FAILURES = 3;
/** A second run shortly after a recorded check (a worker that crashed) counts no second miss. */
export const DOMAIN_REVERIFY_MIN_GAP_MS = 60 * 60 * 1000;

const refuse = (issue: string, message: string) =>
  new UseCaseError('conflict', message, [{ path: '', message: `mailing.domain.${issue}` }]);

function toDomain(ctx: TransactionContext, row: SendingDomainRow): SendingDomain {
  const ceiling = row.verifiedAt
    ? dailyCeiling(row.firstBulkAt, ctx.clock.now(), {
        perDay: limitOf(ctx.principal, 'mail.bulk_per_day'),
        policy: ctx.bulkMail,
      })
    : null;
  return {
    domain: row.domain,
    records: row.records,
    verifiedAt: iso(row.verifiedAt),
    lastCheckedAt: iso(row.lastCheckedAt),
    checkFailures: row.checkFailures,
    warmUp: ceiling && { ...ceiling, until: iso(ceiling.until) },
  };
}

/**
 * Refuses, in words a front can explain, when this site may send no bulk mail: the installation
 * sends none, or asks for a domain of the site's own and this site has none, or none that is
 * verified (yet, or any more).
 */
export async function requireBulkSender(ctx: TransactionContext): Promise<void> {
  const row = await ctx.sendingDomain.get();
  const refusal = bulkRefusal(ctx.bulkMail, row);
  if (!refusal) return;
  const missing = row
    ? 'the sending domain of this site is not verified'
    : 'this site has no sending domain';
  throw new UseCaseError(
    'conflict',
    refusal === 'not-offered' ? 'this installation sends no newsletters' : missing,
    [{ path: '', message: `mailing.edition.${refusal}` }]
  );
}

/** Plan the daily re-check; one already planned stays as it is. */
async function planReverify(ctx: TransactionContext): Promise<void> {
  await ctx.jobs.enqueue({
    type: 'mailing.domain.reverify',
    key: jobKey('mailing.domain.reverify', ctx.principal.tenantId),
    runAt: new Date(ctx.clock.now().getTime() + DOMAIN_REVERIFY_INTERVAL_MS),
    payload: {},
  });
}

function provider(ctx: TransactionContext): SendingDomainProvider {
  if (!ctx.bulkMail.domains)
    throw refuse('unmanaged', 'this installation sets up no sending domains');
  return ctx.bulkMail.domains;
}

export interface DomainCheck {
  /** False when the provider gave no answer: nothing was decided or changed. */
  checked: boolean;
  verified: boolean;
  row: SendingDomainRow;
}

/**
 * Have the provider look at DNS and store what it saw. A provider that no longer knows the
 * registration gets the domain registered afresh, so the records shown are the ones that count.
 * Sets `verifiedAt` the first time everything is there; never withdraws it (see the header).
 * Null when the site no longer has this registration once the provider answered.
 */
export async function verifySendingDomain(
  ctx: TransactionContext,
  row: SendingDomainRow
): Promise<DomainCheck | null> {
  const domains = provider(ctx);
  let state: ProviderDomain;
  try {
    const known = row.providerRef ? await domains.check(row.providerRef) : null;
    if (!known) {
      // The provider took its time to say so, and registering is no read: a domain the site removed
      // meanwhile must not come back at the provider.
      const current = await ctx.sendingDomain.get();
      if (current?.domain !== row.domain || +current.createdAt !== +row.createdAt) return null;
    }
    state = known ?? (await domains.register(row.domain));
  } catch (e) {
    if (!(e instanceof SendingDomainUnavailableError)) throw e;
    return { checked: false, verified: false, row };
  }
  const records: SendingDomainRecord[] = state.records;
  // The first write settles it: in Postgres it holds the row until this transaction ends.
  if (!(await ctx.sendingDomain.saveState(row, { providerRef: state.ref, records }))) return null;
  const verified = recordsVerify(state);
  const now = ctx.clock.now();
  let { verifiedAt, lastCheckedAt, checkFailures } = row;
  if (verified) {
    if (!verifiedAt) {
      await ctx.sendingDomain.setVerified(row, now);
      verifiedAt = now;
    }
    await ctx.sendingDomain.recordCheck(row, now, 0);
    lastCheckedAt = now;
    checkFailures = 0;
  }
  return {
    checked: true,
    verified,
    row: { ...row, providerRef: state.ref, records, verifiedAt, lastCheckedAt, checkFailures },
  };
}

export const getSendingDomain = defineUseCase({
  name: 'mailing.domain.get',
  kind: 'query',
  description:
    "The sending domain of this site with the DNS records it needs and whether each was found; where newsletters go out from now (`route`: the site's `own` domain, the address of the `installation`, or `none` when the site may send none) and why it may send none (`refusal`: `no-sending-domain` until the site has a verified one, `not-offered` where this installation sends no newsletters at all); whether this installation sets up sending domains at all (`managed`) and whether a site needs one of its own (`required`).",
  requires: 'content:read',
  input: z.object({}).strict(),
  output: z.object({
    managed: z.boolean(),
    required: z.boolean(),
    route: BulkRoute,
    refusal: BulkRefusal.nullable(),
    domain: SendingDomain.nullable(),
  }),
  examples: [{ input: {} }],
  async handler(ctx) {
    const row = await ctx.sendingDomain.get();
    return {
      managed: ctx.bulkMail.domains !== null,
      required: ctx.bulkMail.sendsFrom === 'site',
      route: bulkRoute(ctx.bulkMail, row),
      refusal: bulkRefusal(ctx.bulkMail, row),
      domain: row ? toDomain(ctx, row) : null,
    };
  },
});

export const addSendingDomain = defineUseCase({
  name: 'mailing.domain.add',
  kind: 'command',
  description:
    'Give this site a sending domain for its newsletters: registers the domain with the mail provider and answers with the DNS records to place. Nothing is sent from it until those records verify. A site has one sending domain; remove it to choose another.',
  requires: 'tenant:admin',
  consumes: null,
  input: z.object({ domain: z.string().trim().min(1).max(300) }).strict(),
  output: SendingDomain,
  examples: [{ input: { domain: 'example.org' } }],
  async handler(ctx, input) {
    requireEntitled(ctx.principal, 'mailing.enabled');
    const domains = provider(ctx);
    const domain = normalizeCustomHostname(input.domain, ctx.platform);
    if (await ctx.sendingDomain.get())
      throw refuse('exists', 'this site has a sending domain already');
    // In the words of a domain another site has: which address this installation uses is no secret,
    // but to the site it is the same thing.
    if (ctx.bulkMail.reserved?.includes(domain))
      throw refuse('taken', 'that domain is already in use');
    const createdAt = ctx.clock.now();
    // The row first: a domain another site holds is refused before the provider hears of it.
    if (!(await ctx.sendingDomain.insert({ domain, createdAt })))
      throw refuse('taken', 'that domain is already in use');
    let state: ProviderDomain;
    try {
      state = await domains.register(domain);
    } catch (e) {
      if (!(e instanceof SendingDomainUnavailableError)) throw e;
      throw refuse('unavailable', 'the mail provider did not answer');
    }
    await ctx.sendingDomain.saveState(
      { domain, createdAt },
      { providerRef: state.ref, records: state.records }
    );
    await planReverify(ctx);
    return toDomain(ctx, {
      domain,
      providerRef: state.ref,
      records: state.records,
      verifiedAt: null,
      lastCheckedAt: null,
      checkFailures: 0,
      firstBulkAt: null,
      createdAt,
    });
  },
});

export const verifySendingDomainUseCase = defineUseCase({
  name: 'mailing.domain.verify',
  kind: 'command',
  description:
    "Have the mail provider look up the DNS records of this site's sending domain now, and mark it verified when every required record and a DMARC policy are there; reports per record what was found otherwise. `checked` is false when the provider gave no answer.",
  requires: 'tenant:admin',
  input: z.object({}).strict(),
  output: z.object({ checked: z.boolean(), verified: z.boolean(), domain: SendingDomain }),
  examples: [{ input: {} }],
  async handler(ctx) {
    const row = await ctx.sendingDomain.get();
    if (!row) throw refuse('none', 'this site has no sending domain');
    await planReverify(ctx);
    const check = await verifySendingDomain(ctx, row);
    if (!check) throw refuse('changed', 'the sending domain changed during the check');
    return {
      checked: check.checked,
      verified: check.verified,
      domain: toDomain(ctx, check.row),
    };
  },
});

export const removeSendingDomain = defineUseCase({
  name: 'mailing.domain.remove',
  kind: 'command',
  description:
    'Remove the sending domain of this site. Newsletters then go out from the address of the installation, or not at all where a site needs a domain of its own.',
  requires: 'tenant:admin',
  input: z.object({}).strict(),
  output: z.object({ domain: z.string() }),
  examples: [{ input: {} }],
  async handler(ctx) {
    const row = await ctx.sendingDomain.get();
    if (!row) throw refuse('none', 'this site has no sending domain');
    // Best effort: a registration the provider keeps verifies nothing later, because a new
    // registration of the same domain replaces it (ports.ts).
    if (row.providerRef && ctx.bulkMail.domains)
      try {
        await ctx.bulkMail.domains.remove(row.providerRef);
      } catch (e) {
        if (!(e instanceof SendingDomainUnavailableError)) throw e;
      }
    await ctx.sendingDomain.remove();
    return { domain: row.domain };
  },
});

/**
 * One run of `mailing.domain.reverify`: the daily check. Three misses in a row withdraw the
 * verification, and bulk mail then waits or falls back to the installation's address
 * (`bulkRoute`); it comes back by itself once the records do.
 */
export async function reverifySendingDomain(ctx: TransactionContext): Promise<JobOutcome> {
  const row = await ctx.sendingDomain.get();
  // Removed since it was planned, or the installation stopped managing domains: nothing to plan.
  if (!row || !ctx.bulkMail.domains) return {};
  const now = ctx.clock.now();
  const last = row.lastCheckedAt?.getTime();
  if (last !== undefined && now.getTime() - last < DOMAIN_REVERIFY_MIN_GAP_MS)
    return { next: new Date(last + DOMAIN_REVERIFY_INTERVAL_MS) };
  const next = new Date(now.getTime() + DOMAIN_REVERIFY_INTERVAL_MS);

  const check = await verifySendingDomain(ctx, row);
  // Replaced or removed meanwhile: the next run looks at what the site has then.
  if (!check?.checked || check.verified) return { next };

  const failures = row.checkFailures + 1;
  await ctx.sendingDomain.recordCheck(row, now, failures);
  if (failures >= DOMAIN_REVERIFY_MAX_FAILURES && row.verifiedAt)
    await ctx.sendingDomain.setVerified(row, null);
  return { next };
}

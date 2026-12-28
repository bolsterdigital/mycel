// What a tenant may use and how much of it it uses (ADR 015 rules 2 and 6), for the tenant's own
// admin. Both answer from the Principal (which carries the effective entitlements, loaded before
// the tenant context by `mycel_auth`) and from `ctx.usage`; neither ever shows the stored document
// or a price. Setting entitlements is not here: that is the platform API (packages/api,
// platform.ts), outside the registry, because it runs as no tenant (ADR 002 rule 4).

import { z } from 'zod';
import { defineUseCase } from '../registry.js';
import { enforcedLimit, softLimit } from './guards.js';
import { Entitlements, TenantStatus } from './model.js';
import type { TransactionContext } from '../ports.js';
import { trafficMonth } from './ports.js';
import { invitationOpen, type Member } from '../operators/model.js';

const Count = z.number().int().nonnegative();
const Used = z.object({ used: Count, max: Count });

/**
 * A limit that can be soft (ADR 015 rule 9): `over` is how far the site is past `max`, zero under
 * it, so a hoster reads an overrun without doing the sum.
 */
const Soft = { soft: z.boolean(), over: Count };

export const TenantUsage = z.object({
  supporters: Used.extend(Soft),
  mail: z.object({
    usedThisMonth: Count,
    max: Count,
    ...Soft,
    /** Where a soft limit refuses after all; null while the limit is hard. */
    ceiling: Count.nullable(),
  }),
  storage: z.object({ usedBytes: Count, maxBytes: Count }),
  /** Originals and playback versions at the video provider, uploads under way included. */
  video: z.object({ usedBytes: Count, maxBytes: Count }),
  /** Bytes of sound and video sent to visitors this UTC calendar month; measured, not limited. */
  traffic: z.object({ audioBytesThisMonth: Count, videoBytesThisMonth: Count }),
  operators: Used,
  customDomains: Used,
  /**
   * Whether someone invited to administer the site has not come in yet, and the last time an
   * administrator who did come in logged in. A time and a yes or no, never who.
   */
  admins: z.object({ invitationOpen: z.boolean(), lastLoginAt: z.string().datetime().nullable() }),
  status: TenantStatus,
});
export type TenantUsage = z.infer<typeof TenantUsage>;

/**
 * Where the administrators of a site stand: is an invitation unanswered, and when was the last
 * login of one who answered. An operator's login is counted on the installation, not per site
 * (`Member.lastLoginAt`), so only a login since the membership was made says they reached this
 * site. Rejected: the last login of any admin, which would call a site visited because its new
 * admin once logged in to another one.
 */
export function adminStanding(members: Member[]): TenantUsage['admins'] {
  const admins = members.filter((m) => m.capabilities.includes('tenant:admin'));
  const arrived = admins.filter((m) => !invitationOpen(m)).map((m) => m.lastLoginAt!);
  return {
    invitationOpen: admins.some(invitationOpen),
    // ISO strings in UTC sort as times.
    lastLoginAt: arrived.sort().at(-1) ?? null,
  };
}

/**
 * The usage of the tenant of `ctx`, against the limits its principal carries. The hoster reads the
 * same answer through the platform API, so a site and its host never see two numbers.
 */
export async function readUsage(ctx: TransactionContext): Promise<TenantUsage> {
  const e = ctx.principal.entitlements;
  const [supporters, mail, storage, video, traffic, operators, customDomains, members] =
    await Promise.all([
      ctx.usage.supporters(),
      ctx.usage.mailsThisMonth(),
      ctx.usage.storageBytes(),
      ctx.videos.usage(),
      ctx.traffic.month(trafficMonth(ctx.clock.now())),
      ctx.usage.operators(),
      ctx.usage.customHostnames(),
      ctx.members.list(),
    ]);
  const mailCeiling = enforcedLimit(ctx.principal, 'mail.monthly_max');
  const softMail = mailCeiling > e['mail.monthly_max'];
  return {
    supporters: {
      used: supporters,
      max: e['supporters.max'],
      soft: softLimit(ctx.principal, 'supporters.max'),
      over: Math.max(0, supporters - e['supporters.max']),
    },
    mail: {
      usedThisMonth: mail,
      max: e['mail.monthly_max'],
      // Soft without a ceiling above the limit refuses at the limit, which is hard.
      soft: softMail,
      over: Math.max(0, mail - e['mail.monthly_max']),
      ceiling: softMail ? mailCeiling : null,
    },
    storage: { usedBytes: storage, maxBytes: e['media.storage_max_bytes'] },
    video: { usedBytes: video.storageBytes, maxBytes: e['video.storage_max_bytes'] },
    traffic: { audioBytesThisMonth: traffic.audio, videoBytesThisMonth: traffic.video },
    operators: { used: operators, max: e['operators.max'] },
    customDomains: { used: customDomains, max: e['custom_domains.max'] },
    admins: adminStanding(members),
    status: ctx.principal.tenantStatus,
  };
}

export const getUsage = defineUseCase({
  name: 'tenant.usage.get',
  kind: 'query',
  description:
    'Show how much of each limit this site uses: supporters, mail this month, storage, video, operators and custom domains, the sound and video sent this month, and whether an invited administrator has yet to log in.',
  requires: 'tenant:admin',
  // Strict: an input without fields still refuses what it does not know.
  input: z.object({}).strict(),
  output: TenantUsage,
  examples: [{ input: {} }],
  handler: (ctx) => readUsage(ctx),
});

export const getEntitlements = defineUseCase({
  name: 'tenant.entitlements.get',
  kind: 'query',
  description:
    'Show the effective entitlements of this site: which features are on and every limit, defaults included.',
  requires: 'tenant:admin',
  input: z.object({}).strict(),
  output: Entitlements,
  examples: [{ input: {} }],
  async handler(ctx) {
    return ctx.principal.entitlements;
  },
});

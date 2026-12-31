// Operators, their memberships of tenants, and API keys (TODO #7, ADR 002 rules 3 and 4). An
// operator is platform data: one person, identified by the IdP's `(issuer, subject)` once they
// have logged in, or by an address alone while an invitation waits. What they may do is decided
// per tenant by a membership; an API key belongs to one tenant and carries its own capabilities.
//
// Tokens are `mycel_` plus 32 random bytes in base64url. Only their SHA-256 is stored: with 256
// bits of entropy the hash is an unguessable lookup key, so a salt or a slow hash (argon2) would
// add cost without adding safety. Rejected: a key id inside the token, which would give a lookup
// that still needs the secret compared in constant time and a format to keep stable.

import { z } from 'zod';
import { TenantStatus } from '../entitlements/model.js';
import { Actor, Capability } from '../principal.js';
import { sha256Hex } from '../util/digest.js';
import { normalizeEmail } from '../util/email.js';
import { randomToken } from '../util/token.js';
import { Role, roleFor } from './roles.js';

export const Email = z.preprocess(
  (v) => (typeof v === 'string' ? normalizeEmail(v) : v),
  z.string().email().max(320)
);

/** Agents and integrations never manage members or keys: a key never carries `tenant:admin`. */
export const KeyCapability = Capability.exclude(['tenant:admin']);
export type KeyCapability = z.infer<typeof KeyCapability>;

/** A non-empty set without duplicates, so a stored list is never a surprise to read back. */
const capabilitySet = <T extends z.ZodTypeAny>(item: T) =>
  z
    .array(item)
    .min(1)
    .refine((list) => new Set(list).size === list.length, 'capabilities must not repeat');

export const Capabilities = capabilitySet(Capability);
export const KeyCapabilities = capabilitySet(KeyCapability);

export const Operator = z.object({
  id: z.string().guid(),
  email: z.string().email(),
  name: z.string().nullable(),
  emailVerifiedAt: z.string().datetime().nullable(),
  lastLoginAt: z.string().datetime().nullable(),
});
export type Operator = z.infer<typeof Operator>;

/**
 * A row of the member list of one tenant. `pending`: the operator has never logged in.
 * `lastLoginAt` is the operator's last login anywhere on the installation (the team screen's
 * "Last active"); `invitedAt` is when this membership was made, which the invitation mail reads
 * to tell an open invitation from a used or replaced one.
 */
export const Member = z.object({
  operatorId: z.string().guid(),
  email: z.string().email(),
  name: z.string().nullable(),
  capabilities: z.array(Capability),
  pending: z.boolean(),
  lastLoginAt: z.string().datetime().nullable(),
  invitedAt: z.string().datetime(),
});
export type Member = z.infer<typeof Member>;

/**
 * Whether an invitation is still open: the person has not logged in since the membership was
 * made. An operator who already had an account and is added to a second site gets the mail too,
 * until their next login. Rejected: `pending` alone, which would leave that operator unaware.
 */
export const invitationOpen = (m: Pick<Member, 'lastLoginAt' | 'invitedAt'>): boolean =>
  m.lastLoginAt === null || Date.parse(m.lastLoginAt) < Date.parse(m.invitedAt);

/** The outbox event of an invitation, sent and sent again. */
export const MEMBER_INVITED = 'tenant.member.invited';

/** What the outbox carries: the membership's operator id, never the address. */
export interface MemberInvitedProps {
  operatorId: string;
}

/**
 * What became of the mail of an invitation: `sent` to the outbox, or `held` because this
 * installation makes invitations wait for the hoster (`PlatformConfig.invitationsAwaitHoster`).
 */
export const InvitationMail = z.enum(['sent', 'held']);
export type InvitationMail = z.infer<typeof InvitationMail>;

/**
 * An open invitation as the hoster reads it: who to make an account for and since when, and the
 * id that lets its mail go. No name, role or capability: the hoster needs none of them.
 */
export const OpenInvitation = z.object({
  operatorId: z.string().guid(),
  email: z.string().email(),
  invitedAt: z.string().datetime(),
});
export type OpenInvitation = z.infer<typeof OpenInvitation>;

/**
 * Someone with access to a site as the hoster reads them: whose account at the identity provider
 * must ask for a second step before the site may do more. `invitationOpen` marks who may not have
 * an account there yet. No name, capability or login time: the hoster needs none of them.
 */
export const SiteMember = z.object({
  operatorId: z.string().guid(),
  email: z.string().email(),
  invitationOpen: z.boolean(),
});
export type SiteMember = z.infer<typeof SiteMember>;

/**
 * Who someone is at the identity provider: the `iss` and `sub` of a validated ID token, together
 * the key of an operator. A subject alone names nobody; another issuer may use the same one.
 */
export const OperatorIdentity = z
  .object({ issuer: z.string().url().max(500), subject: z.string().min(1).max(255) })
  .strict();
export type OperatorIdentity = z.infer<typeof OperatorIdentity>;

/**
 * A site someone may open the admin of, as the hoster's own menu links to it. No role or
 * capability: the admin decides on every request, the menu only shows the way there.
 */
export const OperatorSite = z.object({
  tenantId: z.string().guid(),
  slug: z.string(),
  name: z.string(),
  status: TenantStatus,
  adminUrl: z.string().url(),
});
export type OperatorSite = z.infer<typeof OperatorSite>;

/** One invitation mail per address per day beyond the first, like the reader's sign-in link. */
export const INVITE_RESEND_COOLDOWN_SECONDS = 24 * 60 * 60;

/** What the key list shows. Never the hash, never the token. */
export const ApiKeySummary = z.object({
  id: z.string().guid(),
  name: z.string(),
  prefix: z.string(),
  capabilities: z.array(KeyCapability),
  createdBy: Actor,
  createdAt: z.string().datetime(),
  lastUsedAt: z.string().datetime().nullable(),
  /** When it stops by itself; null for a key that works until it is revoked. */
  expiresAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
});
export type ApiKeySummary = z.infer<typeof ApiKeySummary>;

/**
 * Whether a key still works at `now`: the one rule for a request that comes in with it and for
 * work that asks later whether its maker may still do this.
 */
export const keyWorks = (
  key: { revokedAt: Date | string | null; expiresAt: Date | string | null },
  now: Date
): boolean => key.revokedAt === null && (key.expiresAt === null || new Date(key.expiresAt) > now);

/**
 * What the use cases return: the stored set plus the role it amounts to (#101), so HTTP, MCP and
 * the admin name the same role. Additive: the capabilities stay in the output and stay the truth.
 */
export const MemberView = Member.extend({ role: Role });
export type MemberView = z.infer<typeof MemberView>;
export const ApiKeyView = ApiKeySummary.extend({ role: Role });
export type ApiKeyView = z.infer<typeof ApiKeyView>;

export const withRole = <T extends { capabilities: readonly Capability[] }>(row: T) => ({
  ...row,
  role: roleFor(row.capabilities),
});

export const TOKEN_PREFIX = 'mycel_';
export const TOKEN_PATTERN = /^mycel_[A-Za-z0-9_-]{43}$/;
/** Characters of the token kept in clear, enough to recognise a key in a list. */
export const PREFIX_LENGTH = 12;

export interface GeneratedKey {
  token: string;
  prefix: string;
  hash: string;
}

/** A fresh token, its display prefix and its storage hash. */
export async function generateApiKey(): Promise<GeneratedKey> {
  const token = TOKEN_PREFIX + randomToken(32);
  return { token, prefix: token.slice(0, PREFIX_LENGTH), hash: await hashApiKey(token) };
}

export const hashApiKey = (token: string): Promise<string> => sha256Hex(token);

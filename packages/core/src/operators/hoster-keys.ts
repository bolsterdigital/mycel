// A key the hoster issues for one site (ADR 002 rule 7): how the hoster's own software fills a new
// site, which has no administrator yet who could make a key, without the platform token that opens
// every site. What it may do is fixed here and what the hoster chooses is only its name and its
// end, so no caller can ask for a wider or an endless one.
//
// Issuing and revoking run in the site's own transaction under a system principal, like the
// invitations and the starter: the platform role gets no grant on keys for it (ADR 011 rule 1).
// They are functions, not use cases: the hoster acts under no membership, so there is nothing for
// the registry to authorise, and each writes the audit row no Invoker writes here.
//
// The switch `api_keys` does not apply: it says what the site may do with keys of its own, and the
// hoster is the one who sets it. The site's administrator sees the key in `tenant.key.list` and
// can revoke it like any other.
//
// Rejected: capabilities in the request (a leaked platform token or a mistake would then hand out
// supporters), a token signed over the site and an end (it could not be revoked without a table),
// and revoking any key of the site here (an administrator's keys are the site's).

import { z } from 'zod';
import { hashInput } from '../audit/model.js';
import { requireActive } from '../entitlements/guards.js';
import { notFound } from '../errors.js';
import type { TransactionContext } from '../ports.js';
import type { Actor } from '../principal.js';
import { generateApiKey, type ApiKeySummary, type KeyCapability } from './model.js';
import './ports.js';

/**
 * Fill a site and publish it; nobody's data, no newsletter, no connections, no management.
 * Beside these, such a key is the only caller of what the registry marks `hosterOnly` (a site's
 * own font, ADR 013 rule 1): that is not a capability, because an administrator would hold it.
 * `forms:write` is here because `campaign.create` asks it to bind a form: without it a petition
 * page can be made that nobody can sign. It also lets the key hand in a form as a visitor does,
 * but as a trusted caller, so without the spam defence; it reads no submission back.
 */
export const HOSTER_KEY_CAPABILITIES: readonly KeyCapability[] = [
  'content:read',
  'content:write',
  'content:publish',
  'forms:write',
  'media:read',
  'media:write',
];

/** Who a hoster's key is made by; migration 0128 refuses such a key without an end. */
export const HOSTER = { kind: 'system', job: 'platform' } as const satisfies Actor;

export const issuedByHoster = (key: Pick<ApiKeySummary, 'createdBy'>): boolean =>
  key.createdBy.kind === 'system' && key.createdBy.job === HOSTER.job;

/** Every key the hoster issued for this site, ended ones too: what they made is still theirs. */
export const hosterKeys = async (ctx: TransactionContext): Promise<ApiKeySummary[]> =>
  (await ctx.apiKeys.list()).filter(issuedByHoster);

export const HosterKeyInput = z
  .object({
    /** What the site's administrator reads in the list of keys. */
    name: z.string().trim().min(1).max(100),
    /** Long enough for one job, and never longer than a day. */
    expiresInMinutes: z
      .number()
      .int()
      .min(5)
      .max(24 * 60)
      .default(60),
  })
  .strict();
export type HosterKeyInput = z.infer<typeof HosterKeyInput>;

/** The one answer that holds the token. */
export interface IssuedHosterKey {
  id: string;
  token: string;
  prefix: string;
  capabilities: KeyCapability[];
  expiresAt: string;
}

/** `by`: a fingerprint of the platform token, never the token. */
interface HosterActor {
  actorId: string;
  requestId: string | null;
}

async function record(
  ctx: TransactionContext,
  by: HosterActor,
  action: 'issue' | 'revoke',
  keyId: string,
  input: Record<string, unknown>
): Promise<void> {
  await ctx.audit.record({
    id: ctx.ids.next(),
    tenantId: ctx.principal.tenantId,
    occurredAt: ctx.clock.now(),
    actorKind: 'platform',
    actorId: by.actorId,
    operation: `platform.key.${action}`,
    effect: null,
    inputHash: await hashInput(ctx.inputHasher, input),
    result: 'ok',
    requestId: by.requestId,
    subjectId: keyId,
  });
}

/** Issue a key for this site. Refused for a suspended one, which nothing may fill. */
export async function issueHosterKey(
  ctx: TransactionContext,
  { name, expiresInMinutes }: HosterKeyInput,
  by: HosterActor
): Promise<IssuedHosterKey> {
  requireActive(ctx.principal);
  const id = ctx.ids.next();
  const createdAt = ctx.clock.now();
  const expiresAt = new Date(createdAt.getTime() + expiresInMinutes * 60_000);
  const capabilities = [...HOSTER_KEY_CAPABILITIES];
  const { token, prefix, hash } = await generateApiKey();
  await ctx.apiKeys.insert({
    id,
    name,
    prefix,
    keyHash: hash,
    capabilities,
    createdBy: HOSTER,
    createdAt,
    expiresAt,
  });
  await record(ctx, by, 'issue', id, { name, expiresInMinutes });
  return { id, token, prefix, capabilities, expiresAt: expiresAt.toISOString() };
}

/**
 * Revoke a key the hoster issued for this site; a suspended site is no reason to refuse. Doing it
 * twice changes nothing and is audited once. A key the site made itself is not found here.
 */
export async function revokeHosterKey(
  ctx: TransactionContext,
  keyId: string,
  by: HosterActor
): Promise<{ id: string }> {
  const key = (await ctx.apiKeys.list()).find((k) => k.id === keyId);
  if (!key || !issuedByHoster(key)) throw notFound('key', 'that id among the keys the host issued');
  if (await ctx.apiKeys.revoke(keyId, ctx.clock.now()))
    await record(ctx, by, 'revoke', keyId, { keyId });
  return { id: keyId };
}

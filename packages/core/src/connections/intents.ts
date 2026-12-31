import { iso } from '../util/date.js';
// Durable connector work keeps uncertainty separate from retryability (ADR 019/024).
// Rejected: retrying a thrown transport call, which may already have changed the provider.
import { z } from 'zod';
import type { TransactionContext } from '../ports.js';
import { active } from '../entitlements/guards.js';
import { notFound, UseCaseError } from '../errors.js';
import { defineUseCase } from '../registry.js';
import { keyWorks } from '../operators/model.js';
import { can, grants } from '../principal.js';
import { isTombstone } from '../supporters/erasure.js';
import { sha256Hex } from '../util/digest.js';
import { PROVIDER_RECONCILES, type ConnectionProvider } from './ports.js';
import { isFrozen } from './rules.js';
import { STAND_INTENTS } from './stand.js';
import { isSyntheticIntent, SYNTHETIC_SCOPE, SYNTHETIC_SOURCE } from './synthetic.js';
import { exampleId } from '../util/ids.js';

export const ConnectionIntentState = z.enum([
  'pending',
  'unknown',
  'succeeded',
  'blocked',
  'failed',
  // An operator confirmed by hand what happened to an `unknown` intent the transport cannot
  // reconcile. Terminal; the confirmation is the command's audit row.
  'resolved',
]);
export type ConnectionIntentState = z.infer<typeof ConnectionIntentState>;
export const ConnectionFailure = z.enum([
  'paused',
  'disconnected',
  'version',
  'credential',
  'authorization',
  'consent',
  'erasure',
  'suspended',
  'source',
  'quota',
  'pre_send',
  'ambiguous',
  'exhausted',
]);
export type ConnectionFailure = z.infer<typeof ConnectionFailure>;
export const CONNECTION_MAX_ATTEMPTS = 5;
export interface ConnectionIntent {
  id: string;
  connectionId: string;
  businessId: string;
  connectionVersion: number;
  credentialVersion: number;
  source: string;
  mappingVersion: string;
  supporterId: string | null;
  scope: string;
  actor: { kind: 'operator' | 'api-key'; id: string } | { kind: 'system'; id: string };
  key: string;
  state: ConnectionIntentState;
  failure: ConnectionFailure | null;
  attempts: number;
  revision: number;
  leaseToken: string | null;
  leaseUntil: Date | null;
  nextAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
export interface ConnectionAttempt {
  id: string;
  intentId: string;
  at: Date;
  kind: 'dispatch' | 'reconcile';
  outcome: 'started' | 'succeeded' | 'absent' | 'unknown' | 'pre_send' | 'blocked';
}
export type ConnectionIntentRequest = Pick<
  ConnectionIntent,
  | 'connectionId'
  | 'businessId'
  | 'connectionVersion'
  | 'source'
  | 'mappingVersion'
  | 'supporterId'
  | 'scope'
>;
const requestSchema = z
  .object({
    connectionId: z.string().guid(),
    businessId: z.string().guid(),
    connectionVersion: z.number().int().positive(),
    source: z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/),
    mappingVersion: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/),
    supporterId: z.string().guid(),
    scope: z.string().regex(/^[a-z0-9][a-z0-9._:-]{0,63}$/),
  })
  .strict();

/** Current generic guards; an installed source additionally proves its mapping. */
export async function connectionIntentGuard(
  ctx: TransactionContext,
  row: ConnectionIntent
): Promise<ConnectionFailure | null> {
  if (!active(ctx.principal)) return 'suspended';
  const c = await ctx.connections.get(row.connectionId);
  if (!c || isFrozen(c)) return 'disconnected';
  if (c.state === 'paused') return 'paused';
  const synthetic = isSyntheticIntent(row);
  if (c.version !== row.connectionVersion || (!synthetic && !c.consentScopes.includes(row.scope)))
    return 'version';
  if (!c.hasCredential || c.credentialVersion !== row.credentialVersion) return 'credential';
  if (row.actor.kind === 'operator') {
    const m = await ctx.members.get(row.actor.id);
    if (!m || !grants(m.capabilities, 'connections:configure')) return 'authorization';
  } else if (row.actor.kind === 'api-key') {
    const k = (await ctx.apiKeys.list()).find((k) => k.id === row.actor.id);
    if (!k || !keyWorks(k, ctx.clock.now()) || !grants(k.capabilities, 'connections:configure'))
      return 'authorization';
  }
  if (synthetic) return null;
  if (!row.supporterId || (await ctx.connectionIntents.erased(row.supporterId))) return 'erasure';
  const supporter = await ctx.supporters.getProjectionById(row.supporterId);
  if (!supporter || isTombstone(supporter.email)) return 'erasure';
  if (
    !supporter.lists.includes(row.scope) &&
    !(c.provider === 'mailchimp' && c.consentAuthority === 'external' && row.source === 'form.feed')
  )
    return 'consent';
  return null;
}

/** Internal transaction boundary for installed sources, never a public arbitrary-payload route. */
export async function planConnectionIntent(
  ctx: TransactionContext,
  raw: ConnectionIntentRequest,
  authority?: { actor: ConnectionIntent['actor']; retainBlocked: true }
): Promise<ConnectionIntent> {
  const input = requestSchema.parse(raw);
  const actor = ctx.principal.actor;
  if (
    !can(ctx.principal, 'connections:configure') ||
    actor.kind === 'anonymous' ||
    actor.kind === 'reader'
  )
    throw new UseCaseError('forbidden', 'connection planning is not authorized');
  const old = await ctx.connectionIntents.byBusiness(input.connectionId, input.businessId);
  if (old) {
    if (Object.entries(input).some(([k, v]) => old[k as keyof ConnectionIntent] !== v))
      throw new UseCaseError('conflict', 'business intent already has another contract');
    return old;
  }
  const c = await ctx.connections.get(input.connectionId);
  if (!c) throw notFound('connection');
  const now = ctx.clock.now();
  const row: ConnectionIntent = {
    ...input,
    id: ctx.ids.next(),
    credentialVersion: c.credentialVersion,
    actor:
      actor.kind === 'operator'
        ? { kind: 'operator', id: actor.operatorId }
        : actor.kind === 'system'
          ? { kind: 'system', id: actor.job }
          : { kind: 'api-key', id: actor.keyId },
    key: await sha256Hex(
      JSON.stringify([ctx.principal.tenantId, input.connectionId, input.businessId])
    ),
    state: 'pending',
    failure: null,
    attempts: 0,
    revision: 0,
    leaseToken: null,
    leaseUntil: null,
    nextAt: now,
    createdAt: now,
    updatedAt: now,
  };
  if (authority) row.actor = authority.actor;
  const failure = await connectionIntentGuard(ctx, row);
  if (failure && !authority)
    throw new UseCaseError('conflict', `connection intent blocked: ${failure}`);
  if (failure) {
    row.failure = failure;
    row.state = failure === 'paused' || failure === 'suspended' ? 'pending' : 'blocked';
  }
  if (!(await ctx.connectionIntents.insert(row)))
    return planConnectionIntent(ctx, input, authority);
  await enqueueConnectionIntent(ctx, row.id, now);
  return row;
}
export async function enqueueConnectionIntent(
  ctx: TransactionContext,
  id: string,
  at: Date
): Promise<void> {
  await ctx.jobs.enqueue({
    type: 'connections.run',
    key: `connections.run:${ctx.principal.tenantId}:${id}`,
    runAt: at,
    payload: { intentId: id },
  });
}
const id = z.object({ id: z.string().guid() }).strict();
const example = { id: exampleId(0x1) };
const view = z.object({
  id: z.string().guid(),
  connectionId: z.string().guid(),
  state: ConnectionIntentState,
  failure: ConnectionFailure.nullable(),
  attempts: z.number().int().nonnegative(),
  nextAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  externalCopyAction: z.enum(['requested', 'confirmed', 'failed', 'manual']).nullable(),
  providerStatus: z
    .enum([
      'absent',
      'subscribed',
      'unsubscribed',
      'cleaned',
      'pending',
      'transactional',
      'archived',
    ])
    .optional(),
  providerConfirmedAt: z.string().datetime().nullable().optional(),
  /** What an operator with `connections:replay` can do next; the fronts render only this. */
  operatorAction: z.enum(['replay', 'resolve']).nullable(),
});

/**
 * Replay only where another attempt can be safe: a pending intent, or an unknown one whose
 * transport can reconcile first. An unknown intent without that proof is resolved by hand,
 * because re-sending it could repeat an effect the receiver already performed (ADR 019/024).
 */
function operatorAction(
  r: ConnectionIntent,
  provider: ConnectionProvider
): 'replay' | 'resolve' | null {
  const reconciles = PROVIDER_RECONCILES[provider];
  if (r.state === 'unknown')
    return reconciles && r.attempts < CONNECTION_MAX_ATTEMPTS ? 'replay' : 'resolve';
  return r.state === 'pending' && r.attempts < CONNECTION_MAX_ATTEMPTS ? 'replay' : null;
}
const asView = (r: ConnectionIntent, provider: ConnectionProvider, disconnected = false) => ({
  id: r.id,
  connectionId: r.connectionId,
  state: r.state,
  failure: r.failure,
  attempts: r.attempts,
  nextAt: r.nextAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  externalCopyAction: isSyntheticIntent(r)
    ? null
    : ((disconnected || r.failure === 'erasure'
        ? 'manual'
        : r.state === 'succeeded'
          ? 'confirmed'
          : r.state === 'unknown' || r.state === 'resolved'
            ? 'manual'
            : r.state === 'blocked' || r.state === 'failed'
              ? 'failed'
              : 'requested') as 'requested' | 'confirmed' | 'failed' | 'manual'),
  operatorAction: operatorAction(r, provider),
});
async function withProviderStatus(
  ctx: TransactionContext,
  row: ConnectionIntent,
  provider: ConnectionProvider,
  disconnected = false
) {
  const receipt = provider === 'mailchimp' ? await ctx.mailchimpReceipts.get(row.id) : null;
  return {
    ...asView(row, provider, disconnected),
    ...(receipt
      ? { providerStatus: receipt.status, providerConfirmedAt: iso(receipt.confirmedAt) }
      : {}),
  };
}
export const listConnectionIntents = defineUseCase({
  name: 'connection.intent.list',
  description: 'List redacted recent delivery status for one managed connection.',
  kind: 'query',
  requires: 'connections:read',
  input: z.object({ connectionId: z.string().guid() }).strict(),
  output: z.object({ intents: z.array(view) }),
  examples: [{ input: { connectionId: example.id } }],
  async handler(ctx, { connectionId }) {
    const c = await ctx.connections.get(connectionId);
    if (!c) throw notFound('connection');
    return {
      intents: await Promise.all(
        (await ctx.connectionIntents.list(connectionId, STAND_INTENTS)).map((r) =>
          withProviderStatus(ctx, r, c.provider, c.state === 'disconnected')
        )
      ),
    };
  },
});

export const testConnection = defineUseCase({
  name: 'connection.test',
  description: 'Queue a signed webhook containing synthetic data only.',
  kind: 'command',
  requires: 'connections:configure',
  input: z.object({ id: z.string().guid() }).strict(),
  output: view,
  examples: [{ input: example }],
  async handler(ctx, { id }) {
    const c = await ctx.connections.get(id);
    if (!c) throw notFound('connection');
    if (c.provider === 'mollie')
      throw new UseCaseError('invalid_input', 'a Mollie connection delivers nothing to test');

    const actor = ctx.principal.actor;
    if (actor.kind === 'anonymous' || actor.kind === 'reader')
      throw new UseCaseError('forbidden', 'authentication required');
    const at = ctx.clock.now();
    const businessId = ctx.ids.next();
    const row: ConnectionIntent = {
      id: ctx.ids.next(),
      connectionId: id,
      businessId,
      connectionVersion: c.version,
      credentialVersion: c.credentialVersion,
      source: SYNTHETIC_SOURCE,
      mappingVersion: c.contractVersion,
      supporterId: null,
      scope: SYNTHETIC_SCOPE,
      actor:
        actor.kind === 'operator'
          ? { kind: 'operator', id: actor.operatorId }
          : actor.kind === 'api-key' || actor.kind === 'agent'
            ? { kind: 'api-key', id: actor.keyId }
            : { kind: 'system', id: actor.job },
      key: await sha256Hex(JSON.stringify([ctx.principal.tenantId, id, businessId])),
      state: 'pending',
      failure: null,
      attempts: 0,
      revision: 0,
      leaseToken: null,
      leaseUntil: null,
      nextAt: at,
      createdAt: at,
      updatedAt: at,
    };
    const failure = await connectionIntentGuard(ctx, row);
    if (failure) throw new UseCaseError('conflict', `connection test blocked: ${failure}`);
    await ctx.connectionIntents.insert(row);
    await enqueueConnectionIntent(ctx, row.id, at);
    return asView(row, c.provider);
  },
});
const intentWithProvider = async (ctx: TransactionContext, id: string) => {
  const row = await ctx.connectionIntents.get(id);
  const c = row && (await ctx.connections.get(row.connectionId));
  if (!row || !c) throw notFound('connection intent');
  return { row, provider: c.provider, disconnected: c.state === 'disconnected' };
};
export const getConnectionIntent = defineUseCase({
  name: 'connection.intent.get',
  description: 'Read redacted delivery status for one connection intent.',
  kind: 'query',
  requires: 'connections:read',
  input: id,
  output: view,
  examples: [{ input: example }],
  async handler(ctx, { id }) {
    const { row, provider, disconnected } = await intentWithProvider(ctx, id);
    return withProviderStatus(ctx, row, provider, disconnected);
  },
});
export const replayConnectionIntent = defineUseCase({
  name: 'connection.intent.replay',
  description:
    'Request a guarded retry of a pending intent, or reconciliation of an unknown one where the transport can prove the outcome.',
  kind: 'command',
  requires: 'connections:replay',
  input: id,
  output: view,
  examples: [{ input: example }],
  async handler(ctx, { id }) {
    const { row, provider } = await intentWithProvider(ctx, id);
    const failure = await connectionIntentGuard(ctx, row);
    if (failure) throw new UseCaseError('conflict', `connection intent blocked: ${failure}`);
    if (operatorAction(row, provider) !== 'replay')
      throw new UseCaseError(
        'conflict',
        row.state === 'unknown'
          ? 'connection intent outcome is unknown and needs manual resolution'
          : 'connection intent cannot be replayed'
      );
    // Preserve lease, uncertainty and backoff. The worker rechecks the original authority too.
    await enqueueConnectionIntent(
      ctx,
      id,
      row.nextAt > ctx.clock.now() ? row.nextAt : ctx.clock.now()
    );
    return asView(row, provider);
  },
});
export const resolveConnectionIntent = defineUseCase({
  name: 'connection.intent.resolve',
  description:
    'Mark an unknown intent as handled after checking the receiver by hand; it is never sent again.',
  kind: 'command',
  requires: 'connections:replay',
  input: id,
  output: view,
  examples: [{ input: example }],
  async handler(ctx, { id }) {
    const { row, provider } = await intentWithProvider(ctx, id);
    const now = ctx.clock.now();
    if (operatorAction(row, provider) !== 'resolve')
      throw new UseCaseError(
        'conflict',
        'only an unknown intent without reconciliation is resolved'
      );
    // A running attempt may still report; resolving under its lease would race that result.
    if (row.leaseUntil && row.leaseUntil > now)
      throw new UseCaseError('conflict', 'connection intent is being attempted');
    const next: ConnectionIntent = {
      ...row,
      state: 'resolved',
      leaseToken: null,
      leaseUntil: null,
      updatedAt: now,
    };
    if (!(await ctx.connectionIntents.replace(next, row.revision)))
      throw new UseCaseError('conflict', 'connection intent changed');
    return asView({ ...next, revision: row.revision + 1 }, provider);
  },
});

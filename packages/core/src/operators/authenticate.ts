// How each front turns a credential into a Principal (ADR 002 rule 3), in one place so HTTP, MCP
// and the web admin cannot drift apart. Pure over the IdentityStore port: the adapters decide
// where identities live, this file decides what they grant.

import { entitled } from '../entitlements/guards.js';
import type { Principal } from '../principal.js';
import { issuedByHoster } from './hoster-keys.js';
import { hashApiKey, keyWorks } from './model.js';
import type { ApiKeyRecord, IdentityStore } from './ports.js';

/**
 * What a key adds to a principal beside its capabilities: whether the hoster issued it, from the
 * stored row. One place, so the HTTP and the MCP front cannot differ.
 */
const origin = (key: ApiKeyRecord): Pick<Principal, 'issuedByHoster'> =>
  issuedByHoster(key) ? { issuedByHoster: true } : {};

const BEARER = /^Bearer\s+(\S+)\s*$/i;

/** The key a token names, or null when it is unknown, revoked or past its end. */
export async function activeKey(
  identity: IdentityStore,
  token: string | undefined,
  now: Date
): Promise<ApiKeyRecord | null> {
  if (!token) return null;
  const key = await identity.apiKeyByHash(await hashApiKey(token));
  return key && keyWorks(key, now) ? key : null;
}

/** HTTP: `Authorization: Bearer <token>`. The capabilities are the key's own, nothing more. */
export async function apiKeyPrincipal(
  identity: IdentityStore,
  authorization: string | undefined,
  now: Date
): Promise<{ principal: Principal; key: ApiKeyRecord } | null> {
  const key = await activeKey(identity, BEARER.exec(authorization ?? '')?.[1], now);
  if (!key) return null;
  const access = await identity.tenantAccess(key.tenantId);
  return {
    key,
    principal: {
      tenantId: key.tenantId,
      actor: { kind: 'api-key', keyId: key.id },
      capabilities: [...key.capabilities],
      entitlements: access.entitlements,
      tenantStatus: access.status,
      ...origin(key),
    },
  };
}

/** MCP: the same key, acting as one agent session. Looked up per call, so revocation is immediate. */
export async function agentPrincipalFor(
  identity: IdentityStore,
  token: string | undefined,
  sessionId: string,
  now: Date
): Promise<{ principal: Principal; key: ApiKeyRecord } | null> {
  const key = await activeKey(identity, token, now);
  if (!key) return null;
  const access = await identity.tenantAccess(key.tenantId);
  return {
    key,
    principal: {
      tenantId: key.tenantId,
      actor: { kind: 'agent', sessionId, keyId: key.id },
      capabilities: [...key.capabilities],
      entitlements: access.entitlements,
      tenantStatus: access.status,
      ...origin(key),
    },
  };
}

/** Why an operator with a valid session does not get into a site. */
export type OperatorRefusal = 'not_a_member' | 'second_step_required';

/**
 * Web admin: the operator's membership of the tenant in the URL, read on every request
 * (ADR 002 rule 3, ADR 014 rule 4), and the one place that asks for a second login step where the
 * tenant's document does (ADR 015 rule 10). Both are read per request, so a change applies at
 * once, also to a session that was already running. A session that does not say it had a second
 * step had none. Who is no member hears only that.
 */
export async function operatorAccess(
  identity: IdentityStore,
  session: { operatorId: string; secondStep?: boolean },
  tenantId: string
): Promise<Principal | OperatorRefusal> {
  const membership = (await identity.membershipsOf(session.operatorId)).find(
    (m) => m.tenantId === tenantId
  );
  if (!membership) return 'not_a_member';
  const access = await identity.tenantAccess(tenantId);
  const principal: Principal = {
    tenantId,
    actor: { kind: 'operator', operatorId: session.operatorId },
    capabilities: [...membership.capabilities],
    entitlements: access.entitlements,
    tenantStatus: access.status,
  };
  if (!session.secondStep && !entitled(principal, 'single_step_login'))
    return 'second_step_required';
  return principal;
}

/** The same for a caller that has nothing to explain: the principal, or null when refused. */
export async function operatorPrincipal(
  ...args: Parameters<typeof operatorAccess>
): Promise<Principal | null> {
  const access = await operatorAccess(...args);
  return typeof access === 'string' ? null : access;
}

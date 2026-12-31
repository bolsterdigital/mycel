// The Principal is how tenant context and authorization enter the core. Fronts build it from
// authentication (session, API key, MCP connection); nothing in a request payload may set it
// (ADR 002 rule 3). Capabilities are coarse on purpose; fine-grained rules live in use cases.

import { z } from 'zod';
import {
  DEFAULT_ACCESS,
  Entitlements,
  TenantStatus,
  type TenantAccess,
} from './entitlements/model.js';

export const Capability = z.enum([
  'content:read',
  'content:write',
  'content:publish',
  'forms:read',
  'forms:write',
  'supporters:read',
  'supporters:write',
  'supporters:export',
  'supporters:erase',
  'donations:read',
  'donations:write',
  'mailing:read',
  'mailing:send',
  'money:refund',
  'media:read',
  'media:write',
  'ai:assist',
  'connections:read',
  'connections:configure',
  'connections:credentials',
  'connections:replay',
  'tenant:admin',
]);
export type Capability = z.infer<typeof Capability>;

/**
 * Capabilities no use case requires yet, with the reason. They stay in the schema, because ADR 018
 * rule 5 names them and a stored set may hold one, but granting one limits nothing, so the admin
 * does not offer them as if it did. A test in registry.conformance.test.ts fails when a capability
 * is neither required nor listed here, and when a listed one gets a use case.
 * Rejected: removing them from the enum (a stored member or key would no longer parse), and
 * leaving them on offer with a warning (a choice that does nothing should not be a choice).
 */
export const PLANNED_CAPABILITIES: Readonly<Partial<Record<Capability, string>>> = {};

/**
 * What a form may offer: everything with a use case behind it, plus what the set being edited
 * already holds, so that saving a member does not silently drop a stored capability.
 */
export const offeredCapabilities = (held: readonly Capability[] = []): Capability[] =>
  Capability.options.filter((c) => !(c in PLANNED_CAPABILITIES) || held.includes(c));

export const Actor = z.discriminatedUnion('kind', [
  // Our stable operator id, never the IdP subject: an operator can move between identity
  // providers, and attribution (ADR 009 rule 9) must survive that. No address (ADR 035 rule 4):
  // the account row holds the current one, and an actor is copied into immutable history. A
  // stored actor of before migration 0053 still parses; zod drops its `email`.
  z.object({ kind: z.literal('operator'), operatorId: z.string() }),
  z.object({ kind: z.literal('api-key'), keyId: z.string() }),
  // An MCP session acts with exactly one API key's capabilities (ADR 018 rule 5).
  z.object({
    kind: z.literal('agent'),
    sessionId: z.string(),
    keyId: z.string(),
    onBehalfOf: z.string().optional(),
  }),
  z.object({ kind: z.literal('system'), job: z.string() }),
  // A visitor of a public page. The front derives `ipHash` from the connection (never from the
  // form body) so rate limits and provenance have a key without storing an IP address.
  z.object({
    kind: z.literal('anonymous'),
    channel: z.enum(['web']),
    ipHash: z.string().optional(),
  }),
  // A signed-in reader (ADR 016 rule 1): the session row it names says which supporter this is,
  // and a use case reads that row and the live projection each time (ADR 019 rule 5). No
  // supporter id and no address here, so a stored or logged actor identifies nobody once the
  // session row is gone. Only the web front builds one, from the reader cookie on the tenant's
  // own hostname; an API key or an agent never becomes a reader.
  z.object({ kind: z.literal('reader'), sessionId: z.string().guid() }),
]);
export type Actor = z.infer<typeof Actor>;

/**
 * The one form an actor takes at rest (ADR 035 rule 4): exactly the keys of its kind, so an
 * object that arrived with more (a session decoded into a principal, a test double, an older
 * stored row) cannot carry an address into a revision, plan, key, media row or register. Every
 * adapter that persists an actor writes this; stored-actor.conformance.test.ts in `@mycel/db`
 * reads every stored actor raw and holds it to this. Rejected: trusting the `Actor` type alone, which says nothing about extra keys of
 * the object at run time.
 */
export function storedActor(actor: Actor): Actor {
  switch (actor.kind) {
    case 'operator':
      return { kind: 'operator', operatorId: actor.operatorId };
    case 'api-key':
      return { kind: 'api-key', keyId: actor.keyId };
    case 'agent':
      return actor.onBehalfOf === undefined
        ? { kind: 'agent', sessionId: actor.sessionId, keyId: actor.keyId }
        : {
            kind: 'agent',
            sessionId: actor.sessionId,
            keyId: actor.keyId,
            onBehalfOf: actor.onBehalfOf,
          };
    case 'system':
      return { kind: 'system', job: actor.job };
    case 'anonymous':
      return actor.ipHash === undefined
        ? { kind: 'anonymous', channel: actor.channel }
        : { kind: 'anonymous', channel: actor.channel, ipHash: actor.ipHash };
    case 'reader':
      return { kind: 'reader', sessionId: actor.sessionId };
  }
}

/**
 * The same rule for an actor of unknown shape, as an import reads it from an archive (ADR 035
 * rule 5): an operator keeps its kind and its id and nothing else. Two id spellings exist at rest:
 * `operatorId` in an `Actor`, and `id` in the `{ kind, id }` form of form feeds and connection
 * intents. Anything that is not an operator object comes back as it was.
 */
export function storedActorJson(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const v = value as Record<string, unknown>;
  if (v['kind'] !== 'operator') return value;
  const out: Record<string, unknown> = { kind: 'operator' };
  if ('operatorId' in v) out['operatorId'] = v['operatorId'];
  if ('id' in v) out['id'] = v['id'];
  return out;
}

export const Principal = z.object({
  tenantId: z.string().guid(),
  actor: Actor,
  capabilities: z.array(Capability),
  /**
   * The tenant's effective entitlements and status (ADR 015 rule 3), loaded with the credential
   * before the tenant context exists (`IdentityStore.tenantAccess`, `SiteDirectory.resolve`).
   */
  entitlements: Entitlements,
  tenantStatus: TenantStatus,
  /**
   * True for a key the hoster issued for this site (ADR 002 rule 7), read from who made the key's
   * row at authentication, never from a request. It is what a capability cannot say: `tenant:admin`
   * holds every capability, and this is the one thing an administrator of the site does not have
   * (`hosterOnly` in the registry, ADR 013 rule 1). Absent on every other principal.
   */
  issuedByHoster: z.literal(true).optional(),
});
export type Principal = z.infer<typeof Principal>;

export function can(principal: Principal, capability: Capability): boolean {
  return grants(principal.capabilities, capability);
}

/**
 * The same rule over a stored capability set, for work that rechecks an actor's current grants
 * after the request (a membership or API key at dispatch time). One rule, so no two principals
 * can get different answers for the same capability.
 */
export function grants(capabilities: readonly Capability[], capability: Capability): boolean {
  return (
    capabilities.includes(capability) ||
    capabilities.includes('tenant:admin') ||
    capabilities.some((held) => IMPLIES[held]?.includes(capability) === true)
  );
}

/**
 * Capabilities that hold another (ADR 018 rule 5, amended 2026-11-16). Writing content means
 * reading it: a save returns the document, a duplicate copies it, and a writer who could not open
 * what they edit has no ordinary use. Rejected: refusing every write output to a writer without
 * `content:read` (a check per use case for a set nobody grants on purpose).
 */
const IMPLIES: Readonly<Partial<Record<Capability, readonly Capability[]>>> = {
  'content:write': ['content:read'],
};

/**
 * The stored set plus what it implies, for a front that shows or hides a screen per capability
 * with a plain `includes` (the admin layout hands this to its pages). Authorization itself stays
 * `grants`; this only keeps a menu from hiding what the gate allows.
 */
export const heldCapabilities = (capabilities: readonly Capability[]): Capability[] => [
  ...new Set([...capabilities, ...capabilities.flatMap((c) => IMPLIES[c] ?? [])]),
];

/**
 * A principal for background work (outbox subscribers, jobs, seed) acting inside one tenant.
 * Caps are enforced at the front door, where growth starts with a person's action (ADR 015
 * rule 7), so background work does not fail on one. A tenant job passes the tenant's current
 * `access` (`tenantJob` in packages/api loads it just before it runs), and a handler that
 * publishes calls `requireActive` first. Without `access` it carries the defaults and `active`,
 * which is no evidence of the tenant's status: outbox subscribers keep the defaults because
 * ingest is not growth (the seat was reserved at the signup) and a confirmation mail belongs to
 * a signup accepted before any suspension.
 */
export function systemPrincipal(
  tenantId: string,
  job: string,
  access: PrincipalAccess = DEFAULT_ACCESS
): Principal {
  return {
    tenantId,
    actor: { kind: 'system', job },
    capabilities: ['tenant:admin'],
    entitlements: access.entitlements,
    tenantStatus: access.status,
  };
}

/** The part of a tenant's access a principal carries; whether the site is open is the front's. */
export type PrincipalAccess = Pick<TenantAccess, 'entitlements' | 'status'>;

/** A tenant id and what the front loaded with it; a bare id means the defaults (tests only). */
export type TenantRef = string | ({ id: string } & PrincipalAccess);

/**
 * A public visitor. Fronts give it exactly the capabilities the page needs: `content:read` and
 * `forms:read` to render, `forms:write` (and nothing else) to submit. The web front passes the
 * resolved site, which carries its entitlements and status; a bare tenant id is for tests.
 */
export function anonymousPrincipal(
  tenant: TenantRef,
  capabilities: Capability[],
  ipHash?: string
): Principal {
  const access = typeof tenant === 'string' ? DEFAULT_ACCESS : tenant;
  return {
    tenantId: typeof tenant === 'string' ? tenant : tenant.id,
    entitlements: access.entitlements,
    tenantStatus: access.status,
    actor:
      ipHash === undefined
        ? { kind: 'anonymous', channel: 'web' }
        : { kind: 'anonymous', channel: 'web', ipHash },
    capabilities,
  };
}

/** Everything a reader session may carry: reading, and nothing that writes or manages. */
export const READER_CAPABILITIES: readonly Capability[] = ['content:read', 'media:read'];

/**
 * A signed-in reader on the site of the current request. The capabilities are fixed here, not
 * passed in: a cookie never grants more than reading, whatever the front would like to give it.
 * `reader.session.get` decides whether the session stands before the front builds this.
 */
export function readerPrincipal(tenant: TenantRef, sessionId: string): Principal {
  const access = typeof tenant === 'string' ? DEFAULT_ACCESS : tenant;
  return {
    tenantId: typeof tenant === 'string' ? tenant : tenant.id,
    entitlements: access.entitlements,
    tenantStatus: access.status,
    actor: { kind: 'reader', sessionId },
    capabilities: [...READER_CAPABILITIES],
  };
}

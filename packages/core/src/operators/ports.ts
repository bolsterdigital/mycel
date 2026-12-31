// Two kinds of port. `IdentityStore` answers the questions authentication asks before a tenant
// context exists (who is this operator, which tenants may they enter, which key is this); its
// adapter reads across tenants through the dedicated `mycel_auth` role (ADR 011 rule 1). The
// repositories run inside a use case's tenant transaction like any other and see one tenant only.

import type { TenantAccess } from '../entitlements/model.js';
import type { Actor, Capability } from '../principal.js';
import type {
  ApiKeySummary,
  KeyCapability,
  Member,
  Operator,
  OperatorIdentity,
  OperatorSite,
} from './model.js';
import type { OperatorPreferences } from './preferences.js';

/** Claims the web front takes from a validated ID token. Core never sees OIDC itself. */
export interface LoginClaims {
  issuer: string;
  subject: string;
  /** Normalised by the store. */
  email: string;
  emailVerified: boolean;
  name?: string | null;
}

export interface OperatorMembership {
  tenantId: string;
  slug: string;
  name: string;
  capabilities: Capability[];
}

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  capabilities: KeyCapability[];
  /** Who made the key; `issuedByHoster` reads it for the principal. */
  createdBy: Actor;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface IdentityStore {
  /**
   * Record a login and return the operator. `(issuer, subject)` is the identity: a known pair
   * updates address, name and last login, and keeps `emailVerifiedAt` only while the address is
   * unchanged and still verified. An unknown pair claims the pending invitation for its address
   * only when the IdP vouches for the address (`emailVerified`). Any other unknown pair is no
   * operator: the answer is null and nothing is stored, so a login nobody invited leaves no
   * address behind. Rejected: an account per login, swept after a term (personal data of people
   * who never get a site, kept for as long as the term runs).
   */
  login(claims: LoginClaims): Promise<Operator | null>;
  membershipsOf(operatorId: string): Promise<OperatorMembership[]>;
  /**
   * The sites of the operator with this identity, by slug, for the hoster's menu. Empty for an
   * identity that never logged in here, without a membership, or erased: the three look alike. An
   * open invitation has no identity yet, so it is in no answer until its first login.
   */
  sitesOf(identity: OperatorIdentity): Promise<Omit<OperatorSite, 'adminUrl'>[]>;
  /** Revoked and ended keys are returned too; the caller refuses them (`keyWorks`). */
  apiKeyByHash(hash: string): Promise<ApiKeyRecord | null>;
  /**
   * The tenant's effective entitlements (the stored document merged over the defaults) and its
   * status, for the Principal (ADR 015 rule 3). Defaults and `active` for an unknown tenant: the
   * credential that named it is checked by the caller.
   */
  tenantAccess(tenantId: string): Promise<TenantAccess>;
  /**
   * Count one login attempt for `key` (a keyed hash of the client address, never the address)
   * in the current fixed window and return whether it is within `max`. Shared between processes:
   * the Postgres store counts in `login_attempts` (0018, TODO #20b).
   */
  loginAttempt(key: string, limit: { max: number; windowSeconds: number }): Promise<boolean>;
  /** The operator's admin preferences (#88); the defaults for an unknown id. */
  preferencesOf(operatorId: string): Promise<OperatorPreferences>;
  /**
   * The account behind a session, read on every admin request (ADR 035 rule 3): its preferences,
   * or null when the account is gone (erased). A null account is no session: the cookie still
   * carries the address and name until it expires, and must never show them again.
   */
  accountOf(operatorId: string): Promise<{ preferences: OperatorPreferences } | null>;
  /** Replace them; nothing happens for an unknown id. */
  setPreferences(operatorId: string, preferences: OperatorPreferences): Promise<void>;
}

export interface OperatorRepository {
  /**
   * The operator an invitation for `email` goes to: the pending row for the address, else the one
   * operator who logged in with that address verified, else a new pending row with `newId`.
   * `ambiguous` when several verified operators share the address. Reveals nothing else about
   * operators outside this tenant.
   */
  forInvite(email: string, newId: string): Promise<{ id: string } | 'ambiguous'>;
}

export interface MembershipRepository {
  /** Lock the current tenant membership against removal or demotion during a send. */
  lockCapabilities(operatorId: string): Promise<Capability[] | null>;
  /** Serialise membership changes of this tenant until the transaction ends. */
  lock(): Promise<void>;
  list(): Promise<Member[]>;
  get(operatorId: string): Promise<Member | null>;
  /** Current tenant membership and verified inbox, for a test addressed to this operator. */
  verifiedInbox(operatorId: string): Promise<Pick<Member, 'email' | 'capabilities'> | null>;
  findByEmail(email: string): Promise<Member | null>;
  insert(operatorId: string, capabilities: Capability[], at: Date): Promise<void>;
  update(operatorId: string, capabilities: Capability[]): Promise<boolean>;
  remove(operatorId: string): Promise<boolean>;
}

export interface NewApiKey {
  id: string;
  name: string;
  prefix: string;
  keyHash: string;
  capabilities: KeyCapability[];
  createdBy: ApiKeySummary['createdBy'];
  createdAt: Date;
  /** Null: it works until it is revoked. Nothing can change it afterwards. */
  expiresAt: Date | null;
}

export interface ApiKeyRepository {
  /** Lock the key that works at `at` against revocation while a scheduled effect is committed. */
  lockActive(id: string, at: Date): Promise<Capability[] | null>;
  list(): Promise<ApiKeySummary[]>;
  insert(key: NewApiKey): Promise<void>;
  /** False when there is no such key or it was already revoked. */
  revoke(id: string, at: Date): Promise<boolean>;
  /** Unrevoked keys an operator created, for the membership rules in the service. */
  createdBy(operatorId: string): Promise<ApiKeySummary[]>;
  /** Minute resolution: a busy key does not write on every request. */
  touch(id: string, at: Date): Promise<void>;
}

declare module '../ports.js' {
  interface TransactionContext {
    operators: OperatorRepository;
    members: MembershipRepository;
    apiKeys: ApiKeyRepository;
  }
}

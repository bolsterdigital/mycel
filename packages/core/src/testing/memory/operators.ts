// Operators, memberships and API keys in memory: the tenant-scoped repositories and the
// authentication-time `IdentityStore` that reads across tenants.

import type { AttentionReads } from '../../attention/ports.js';
import type { ResultMailsRepository } from '../../results/ports.js';
import type { TenantAccess } from '../../entitlements/model.js';
import {
  keyWorks,
  type ApiKeySummary,
  type Member,
  type Operator,
  type OperatorIdentity,
} from '../../operators/model.js';
import {
  DEFAULT_OPERATOR_PREFERENCES,
  type OperatorPreferences,
} from '../../operators/preferences.js';
import type {
  ApiKeyRecord,
  ApiKeyRepository,
  IdentityStore,
  LoginClaims,
  MembershipRepository,
  OperatorMembership,
  OperatorRepository,
} from '../../operators/ports.js';
import type { Clock, Ids } from '../../ports.js';
import { normalizeEmail } from '../../util/email.js';
import { FakeClock, MemoryTenants, SequentialIds } from './fakes.js';
import type { MemoryStore, OperatorRow, StoredApiKey, TenantStore } from './store.js';
import { iso } from '../../util/date.js';

/** `ctx.operators`: an invite finds or creates the platform-wide operator row. */
export function memoryOperators(rows: Map<string, OperatorRow>): OperatorRepository {
  return {
    async forInvite(email, newId) {
      const all = [...rows.values()];
      const pending = all.find((o) => o.subject === null && o.email === email);
      if (pending) return { id: pending.id };
      const verified = all.filter(
        (o) => o.subject !== null && o.email === email && o.emailVerifiedAt
      );
      if (verified.length > 1) return 'ambiguous';
      if (verified[0]) return { id: verified[0].id };
      rows.set(newId, {
        id: newId,
        issuer: null,
        subject: null,
        email,
        emailVerifiedAt: null,
        name: null,
        lastLoginAt: null,
      });
      return { id: newId };
    },
  };
}

/** `ctx.members`; `lock` is the tenant's membership lock of the current run (TODO #20a). */
export function memoryMembers(
  s: TenantStore,
  operators: Map<string, OperatorRow>,
  lock: () => Promise<void>
): MembershipRepository {
  const memberOf = (operatorId: string): Member | null => {
    const m = s.members.get(operatorId);
    const o = operators.get(operatorId);
    return m && o
      ? {
          operatorId,
          email: o.email,
          name: o.name,
          capabilities: [...m.capabilities],
          pending: o.lastLoginAt === null,
          lastLoginAt: iso(o.lastLoginAt),
          invitedAt: m.createdAt.toISOString(),
        }
      : null;
  };
  return {
    lock,
    lockCapabilities: async (operatorId) => memberOf(operatorId)?.capabilities ?? null,
    list: async () =>
      [...s.members.keys()]
        .map(memberOf)
        .filter((m): m is Member => m !== null)
        .sort((a, b) => a.email.localeCompare(b.email)),
    get: async (operatorId) => memberOf(operatorId),
    async verifiedInbox(operatorId) {
      const member = memberOf(operatorId);
      return member && operators.get(operatorId)?.emailVerifiedAt
        ? { email: member.email, capabilities: member.capabilities }
        : null;
    },
    findByEmail: async (email) =>
      [...s.members.keys()].map(memberOf).find((m) => m?.email === email) ?? null,
    async insert(operatorId, capabilities, at) {
      s.members.set(operatorId, { capabilities: [...capabilities], createdAt: new Date(at) });
    },
    async update(operatorId, capabilities) {
      const m = s.members.get(operatorId);
      if (!m) return false;
      m.capabilities = [...capabilities];
      return true;
    },
    async remove(operatorId) {
      // The foreign key of `site_passes` (0117): a member's view passes go with the membership.
      for (const [id, pass] of s.sitePasses)
        if (pass.operatorId === operatorId) s.sitePasses.delete(id);
      return s.members.delete(operatorId);
    },
  };
}

/** `ctx.attentionReads`: the moment on the membership, forward only, as in packages/db. */
export function memoryAttentionReads(s: TenantStore): AttentionReads {
  return {
    seenAt: async (operatorId) => {
      const at = s.members.get(operatorId)?.attentionSeenAt;
      return at ? new Date(at) : null;
    },
    async markSeen(operatorId, at) {
      const m = s.members.get(operatorId);
      if (!m) return null;
      if (!m.attentionSeenAt || at > m.attentionSeenAt) m.attentionSeenAt = new Date(at);
      return new Date(m.attentionSeenAt);
    },
  };
}

/** `ctx.resultMails`: the primary key of `result_mails` and the choice on the membership (0108). */
export function memoryResultMails(s: TenantStore): ResultMailsRepository {
  return {
    async record(mail, subject) {
      const key = `${mail}:${subject}`;
      if (s.resultMails.has(key)) return false;
      s.resultMails.add(key);
      return true;
    },
    async forget(mail, subject) {
      s.resultMails.delete(`${mail}:${subject}`);
    },
    recorded: async (mail) =>
      new Set(
        [...s.resultMails]
          .filter((key) => key.startsWith(`${mail}:`))
          .map((key) => key.slice(mail.length + 1))
      ),
    async off(operatorId) {
      const m = s.members.get(operatorId);
      return m ? [...(m.resultMailsOff ?? [])] : null;
    },
    async setOff(operatorId, mails) {
      const m = s.members.get(operatorId);
      if (!m) return false;
      m.resultMailsOff = [...mails];
      return true;
    },
  };
}

const summary = (k: StoredApiKey) =>
  ({
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    capabilities: [...k.capabilities],
    createdBy: structuredClone(k.createdBy),
    createdAt: k.createdAt.toISOString(),
    lastUsedAt: iso(k.lastUsedAt),
    expiresAt: iso(k.expiresAt),
    revokedAt: iso(k.revokedAt),
  }) satisfies ApiKeySummary;

export function memoryApiKeys(s: TenantStore): ApiKeyRepository {
  return {
    async lockActive(id, at) {
      const key = s.apiKeys.get(id);
      return key && keyWorks(key, at) ? [...key.capabilities] : null;
    },
    list: async () => [...s.apiKeys.values()].sort((a, b) => b.id.localeCompare(a.id)).map(summary),
    async insert(key) {
      s.apiKeys.set(key.id, { ...structuredClone(key), lastUsedAt: null, revokedAt: null });
    },
    async revoke(id, at) {
      const k = s.apiKeys.get(id);
      if (!k || k.revokedAt) return false;
      k.revokedAt = new Date(at);
      return true;
    },
    createdBy: async (operatorId) =>
      [...s.apiKeys.values()]
        .filter(
          (k) =>
            !k.revokedAt && k.createdBy.kind === 'operator' && k.createdBy.operatorId === operatorId
        )
        .map(summary),
    async touch(id, at) {
      const k = s.apiKeys.get(id);
      if (k && (!k.lastUsedAt || at.getTime() - k.lastUsedAt.getTime() >= 60_000))
        k.lastUsedAt = new Date(at);
    },
  };
}

/**
 * The authentication-time view over a MemoryStore, like `createIdentityStore` over Postgres: it
 * reads every tenant's memberships and keys, which only this port may do (ADR 011 rule 1).
 */
export class MemoryIdentityStore implements IdentityStore {
  constructor(
    readonly store: MemoryStore,
    readonly tenants: MemoryTenants,
    readonly clock: Clock = new FakeClock(),
    readonly ids: Ids = new SequentialIds()
  ) {}

  /** An open invitation without a membership, for a test that only needs someone to log in. */
  pending(email: string): string {
    const id = this.ids.next();
    this.store.operators.set(id, {
      id,
      issuer: null,
      subject: null,
      email: normalizeEmail(email),
      emailVerifiedAt: null,
      name: null,
      lastLoginAt: null,
    });
    return id;
  }

  async login(claims: LoginClaims): Promise<Operator | null> {
    const email = normalizeEmail(claims.email);
    const now = this.clock.now();
    const rows = [...this.store.operators.values()];
    let row = rows.find((o) => o.issuer === claims.issuer && o.subject === claims.subject);
    if (row) {
      row.emailVerifiedAt = claims.emailVerified
        ? row.email === email && row.emailVerifiedAt
          ? row.emailVerifiedAt
          : now
        : null;
      row.email = email;
      row.name = claims.name ?? row.name;
      row.lastLoginAt = now;
    } else {
      const pending = claims.emailVerified
        ? rows.find((o) => o.subject === null && o.email === email)
        : undefined;
      if (!pending) return null;
      row = pending;
      Object.assign(row, {
        issuer: claims.issuer,
        subject: claims.subject,
        emailVerifiedAt: now,
        name: claims.name ?? null,
        lastLoginAt: now,
      });
    }
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      emailVerifiedAt: iso(row.emailVerifiedAt),
      lastLoginAt: iso(row.lastLoginAt),
    };
  }

  async membershipsOf(operatorId: string): Promise<OperatorMembership[]> {
    const out: OperatorMembership[] = [];
    for (const [tenantId, t] of this.store.tenants) {
      const m = t.members.get(operatorId);
      const info = await this.tenants.findById(tenantId);
      if (m && info)
        out.push({ tenantId, slug: info.slug, name: info.name, capabilities: [...m.capabilities] });
    }
    return out.sort((a, b) => a.slug.localeCompare(b.slug));
  }

  async sitesOf({ issuer, subject }: OperatorIdentity) {
    const row = [...this.store.operators.values()].find(
      (o) => o.issuer === issuer && o.subject === subject
    );
    if (!row) return [];
    return (await this.membershipsOf(row.id)).map(({ tenantId, slug, name }) => ({
      tenantId,
      slug,
      name,
      status: this.store.accessOf(tenantId).status,
    }));
  }

  async apiKeyByHash(hash: string): Promise<ApiKeyRecord | null> {
    for (const [tenantId, t] of this.store.tenants)
      for (const k of t.apiKeys.values())
        if (k.keyHash === hash)
          return {
            id: k.id,
            tenantId,
            capabilities: [...k.capabilities],
            createdBy: k.createdBy,
            expiresAt: k.expiresAt,
            revokedAt: k.revokedAt,
          };
    return null;
  }

  async tenantAccess(tenantId: string): Promise<TenantAccess> {
    return this.store.accessOf(tenantId);
  }

  async loginAttempt(key: string, { max, windowSeconds }: { max: number; windowSeconds: number }) {
    const windowMs = windowSeconds * 1000;
    const slot = `${key}:${Math.floor(this.clock.now().getTime() / windowMs)}`;
    const hits = (this.store.loginAttempts.get(slot) ?? 0) + 1;
    this.store.loginAttempts.set(slot, hits);
    return hits <= max;
  }

  async preferencesOf(operatorId: string): Promise<OperatorPreferences> {
    return {
      ...(this.store.operators.get(operatorId)?.preferences ?? DEFAULT_OPERATOR_PREFERENCES),
    };
  }

  async accountOf(operatorId: string): Promise<{ preferences: OperatorPreferences } | null> {
    const row = this.store.operators.get(operatorId);
    return row ? { preferences: { ...(row.preferences ?? DEFAULT_OPERATOR_PREFERENCES) } } : null;
  }

  async setPreferences(operatorId: string, preferences: OperatorPreferences): Promise<void> {
    const row = this.store.operators.get(operatorId);
    if (row) row.preferences = { ...preferences };
  }
}

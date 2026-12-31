// The platform API (ADR 015 rule 4, ADR 002 rule 4, TODO #16): how a hoster's billing system
// (for Bureau Bolster: the client portal) creates tenants and sets their entitlements and status.
// Mounted at `/platform/*` in the same Hono app, but outside the registry: these operations run
// under no tenant, so they are not use cases, not MCP tools and not in `/openapi.json` (that
// document describes the tenant API). They run as the `mycel_platform` role, entered from the
// authentication login; the API never holds the schema owner's credentials (ADR 011 rule 1).
// Their shape is in docs/reference/platform-api.md; the functions behind them are
// packages/db/src/platform.ts, which `npm run platform` calls too.
//
// One bearer token, PLATFORM_API_TOKEN, compared by `bearerMatches` (constant time over SHA-256
// digests). Without the variable the routes do not exist: a self-hoster manages tenants with the
// CLI. Every mutation writes its audit row in its own transaction
// (packages/db/src/platform.ts, TODO #17b); the server log keeps one operational line. Rejected:
// a `platform:admin` capability on an API key (keys are tenant data under forced RLS).

import { Hono } from 'hono';
import { z } from 'zod';
import {
  AdminRestoreInput,
  type AdminRestoreResult,
  type Entitlements,
  EntitlementsDocument,
  type ErrorReporter,
  HosterKeyInput,
  type IssuedHosterKey,
  Locale,
  type Logger,
  noopLogger,
  type OpenInvitation,
  type OperatorErasureResult,
  OperatorIdentity,
  type OperatorSite,
  notFound,
  type SiteMember,
  SiteVisibility,
  type StarterStanding,
  TenantRemovalInput,
  type TenantRemoval,
  TenantStatus,
  type TenantUsage,
  UseCaseError,
  VisitConnectionInput,
  type VisitConnectionView,
  zodIssues,
} from '@mycel/core';
import type { Metrics } from '@mycel/observability';
import { bearerMatches } from './bearer.js';
import { problemOnError, readJson, unauthorized } from './http-shape.js';
import { problem } from './problem.js';

/** A tenant as the platform API answers it: the stored document and the effective one. */
export interface PlatformTenantView {
  id: string;
  slug: string;
  name: string;
  defaultLocale: string;
  locales: string[];
  status: TenantStatus;
  visibility: SiteVisibility;
  primaryHostname: string | null;
  storedEntitlements: EntitlementsDocument;
  entitlements: Entitlements;
}

/** One tenant asked for by id: also where its admin is and how far its examples are. */
export interface PlatformTenantDetail extends PlatformTenantView {
  /** There from creation on: a site without examples has no `links` to welcome somebody with. */
  adminUrl: string;
  /** Null for a site that never asked. */
  starter: StarterStanding | null;
}

/** The platform functions of packages/db, bound to the authentication login (compose.ts). */
export interface PlatformStore {
  create(input: {
    slug: string;
    name: string;
    locales: string[];
    defaultLocale?: string | undefined;
    entitlements?: EntitlementsDocument | undefined;
    visibility?: SiteVisibility | undefined;
  }): Promise<PlatformTenantView>;
  list(): Promise<PlatformTenantView[]>;
  get(id: string): Promise<PlatformTenantDetail | null>;
  setEntitlements(id: string, document: unknown): Promise<PlatformTenantView | null>;
  setStatus(id: string, status: TenantStatus): Promise<PlatformTenantView | null>;
  /** What `tenant.usage.get` answers the site's own admin; null for an unknown tenant. */
  usage(id: string): Promise<TenantUsage | null>;
  /**
   * The site's open invitations, read in its own transaction: who waits for an account. Null for
   * an unknown tenant.
   */
  invitations(id: string): Promise<OpenInvitation[] | null>;
  /**
   * Everyone with access to the site, read in its own transaction: an address and whether they
   * came in. Null for an unknown tenant.
   */
  members(id: string): Promise<SiteMember[] | null>;
  /**
   * The sites whoever has this identity at the provider may open the admin of, and where. Empty
   * for an identity Mycel does not know: the caller learns no more than "no site".
   */
  sitesOf(identity: OperatorIdentity): Promise<OperatorSite[]>;
  /** Send the mail of one open invitation, once a day at most; null for an unknown tenant. */
  sendInvitation(id: string, operatorId: string): Promise<OpenInvitation | null>;
  /**
   * Put the examples of a new site in the queue, in its own transaction; the worker places them.
   * `input` is a `StarterInput` as it came in. Null for an unknown tenant.
   */
  requestStarter(id: string, input: unknown): Promise<StarterStanding | null>;
  /**
   * ADR 002 rule 7: a key for this one site that ends by itself, with rights nobody chooses. The
   * token is in this answer and in no other. Null for an unknown tenant.
   */
  issueKey(id: string, input: HosterKeyInput): Promise<IssuedHosterKey | null>;
  /** End a key `issueKey` gave; one the site made itself is not found. Null for an unknown tenant. */
  revokeKey(id: string, keyId: string): Promise<{ id: string } | null>;
  /** ADR 035 rules 1 to 3: the account, its memberships and keys on every tenant, by id. */
  eraseOperator(operatorId: string): Promise<OperatorErasureResult>;
  /** ADR 035 rule 3: `tenant:admin` for an address, only on a tenant without an admin. */
  restoreAdmin(tenantId: string, email: string): Promise<AdminRestoreResult | null>;
  /**
   * ADR 015 rule 7: register the removal of a suspended site; null for an unknown tenant. The
   * worker removes, within the hour.
   */
  remove(id: string, input: TenantRemovalInput): Promise<TenantRemoval | null>;
  /** The register of removed sites, newest first. */
  removals(): Promise<TenantRemoval[]>;
  /** Withdraw a registration in force; null when there is none for that id. */
  revokeRemoval(id: string): Promise<TenantRemoval | null>;
  /**
   * ADR 044 rule 9: the site in the visit counter that holds this tenant's visits, with a key that
   * reads only that. The key goes in and never comes out. Null for an unknown tenant.
   */
  connectVisits(id: string, input: VisitConnectionInput): Promise<VisitConnectionView | null>;
  visitConnection(id: string): Promise<{ connection: VisitConnectionView | null } | null>;
  disconnectVisits(id: string): Promise<{ connection: null } | null>;
  /** Stuck work across tenants, read as mycel_ops (TODO #17c, migration 0016). */
  ops: PlatformOpsStore;
}

export interface OpsQuery {
  tenantId?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

/** A page of stuck rows; the shapes are packages/db/src/infra/recovery.ts's, never a payload. */
export interface OpsPage {
  items: unknown[];
  nextCursor: string | null;
}

/** `ok`, or why nothing changed: unknown id, or a row that is not stuck (`conflict`). */
export type OpsRecovery = 'ok' | 'not_found' | 'not_exhausted';

/** Why a recovery changed nothing, in the words of both the platform API and `mycel ops`. */
export const OPS_REFUSALS: Record<Exclude<OpsRecovery, 'ok'>, string> = {
  not_found: 'no stuck row with that id',
  not_exhausted: 'not stuck: it has attempts left, is running right now, or is already done',
};

export interface PlatformOpsStore {
  summary(): Promise<unknown[]>;
  jobs(query: OpsQuery): Promise<OpsPage>;
  outbox(query: OpsQuery): Promise<OpsPage>;
  mail(query: OpsQuery): Promise<OpsPage>;
  /** The tenant recoveries' rules (`ops.job.retry|close`), for any tenant; each writes its audit row. */
  retryJob(id: string): Promise<OpsRecovery>;
  closeJob(id: string): Promise<OpsRecovery>;
  /** New passes for a dead event; subscribers that delivered are not run again. */
  retryEvent(id: string): Promise<OpsRecovery>;
}

export interface PlatformDeps {
  token: string;
  store: PlatformStore;
  /** Set by `createApp` from its observability; a bare platform app logs and reports nothing. */
  log?: Logger | undefined;
  errors?: ErrorReporter | undefined;
  metrics?: Metrics | undefined;
}

const CreateTenant = z
  .object({
    slug: z.string(),
    name: z.string().trim().min(1).max(200),
    locales: z.array(Locale).min(1),
    defaultLocale: Locale.optional(),
    entitlements: EntitlementsDocument.optional(),
    visibility: SiteVisibility.optional(),
  })
  .strict();
const SetStatus = z.object({ status: TenantStatus }).strict();
const Id = z.string().guid();
const OpsQuery = z
  .object({
    tenantId: Id.optional(),
    cursor: z.string().min(1).max(200).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new UseCaseError(
      'invalid_input',
      'body does not match the schema',
      zodIssues(parsed.error)
    );
  return parsed.data;
}

const found = <T>(value: T | null): T => {
  if (value === null) throw notFound('tenant');
  return value;
};

export function createPlatformApp({
  token,
  store,
  log = noopLogger,
  errors,
  metrics,
}: PlatformDeps): Hono {
  const app = new Hono();

  app.use('*', async (c, next) => {
    if (!bearerMatches(c.req.header('authorization'), token)) return unauthorized('platform token');
    await next();
  });

  app.post('/tenants', async (c) => {
    const input = parse(CreateTenant, await readJson(c.req));
    const tenant = await store.create(input);
    log.info('platform: tenant created', {
      tenantId: tenant.id,
      slug: tenant.slug,
      entitlements: JSON.stringify(tenant.storedEntitlements),
    });
    return c.json(tenant, 201);
  });

  app.get('/tenants', async (c) => c.json({ tenants: await store.list() }));

  app.get('/tenants/:id', async (c) =>
    c.json(found(await store.get(parse(Id, c.req.param('id')))))
  );

  app.get('/tenants/:id/usage', async (c) =>
    c.json(found(await store.usage(parse(Id, c.req.param('id')))))
  );

  // Who was invited to a site and has not logged in since, for the hoster who makes the accounts
  // (INVITATIONS_AWAIT_HOSTER): an address and a time each, and the id that sends the mail Mycel
  // held back. The log names the operator id, never the address.
  app.get('/tenants/:id/invitations', async (c) =>
    c.json({ invitations: found(await store.invitations(parse(Id, c.req.param('id')))) })
  );

  // Who has access to a site, for the hoster who turns on a second login step for each of them at
  // the identity provider before the site may do more. An address each, in no log line.
  app.get('/tenants/:id/members', async (c) =>
    c.json({ members: found(await store.members(parse(Id, c.req.param('id')))) })
  );

  app.post('/tenants/:id/invitations/:operatorId/send', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const operatorId = parse(Id, c.req.param('operatorId'));
    const invitation = found(await store.sendInvitation(id, operatorId));
    log.info('platform: invitation sent', { tenantId: id, operatorId });
    return c.json(invitation);
  });

  // The one route that puts content in a site: the examples a new one starts with, from the asker's
  // answers about the organisation (docs/reference/starter.md). Core refuses a site that has
  // something of its own; the worker places them, and `GET /tenants/:id` says how far it is. The
  // log names the site, never what was answered.
  app.post('/tenants/:id/starter', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const starter = found(await store.requestStarter(id, await readJson(c.req)));
    log.info('platform: starter asked', { tenantId: id, state: starter.state });
    return c.json(starter, 202);
  });

  // ADR 002 rule 7: the hoster's own software fills a new site with a key of that site, never with
  // the token of this API. The token is in no log line, and no cache may keep the answer.
  app.post('/tenants/:id/keys', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const key = found(await store.issueKey(id, parse(HosterKeyInput, await readJson(c.req))));
    log.info('platform: key issued', { tenantId: id, keyId: key.id, expiresAt: key.expiresAt });
    return c.json(key, 201, { 'cache-control': 'no-store' });
  });

  app.delete('/tenants/:id/keys/:keyId', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const key = found(await store.revokeKey(id, parse(Id, c.req.param('keyId'))));
    log.info('platform: key revoked', { tenantId: id, keyId: key.id });
    return c.json(key);
  });

  app.put('/tenants/:id/entitlements', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const tenant = found(await store.setEntitlements(id, await readJson(c.req)));
    log.info('platform: entitlements set', {
      tenantId: id,
      entitlements: JSON.stringify(tenant.storedEntitlements),
    });
    return c.json(tenant);
  });

  app.put('/tenants/:id/status', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const { status } = parse(SetStatus, await readJson(c.req));
    const tenant = found(await store.setStatus(id, status));
    log.info('platform: status set', { tenantId: id, status });
    return c.json(tenant);
  });

  // ADR 044 rule 9: which site in the visit counter is this tenant's, and the key that reads it.
  // The log names the site; the key is in no log line, audit row or answer.
  app.put('/tenants/:id/visits', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const input = parse(VisitConnectionInput, await readJson(c.req));
    const connection = found(await store.connectVisits(id, input));
    log.info('platform: visits connected', { tenantId: id, site: connection.site });
    return c.json({ connection });
  });

  app.get('/tenants/:id/visits', async (c) =>
    c.json(found(await store.visitConnection(parse(Id, c.req.param('id')))))
  );

  app.delete('/tenants/:id/visits', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const answer = found(await store.disconnectVisits(id));
    log.info('platform: visits disconnected', { tenantId: id });
    return c.json(answer);
  });

  // The other direction of `members`: which sites belong to the person who is logged in at the
  // hoster's portal, for a link to each admin. By issuer and subject, never by address: an address
  // can change hands, and the portal has both claims from a token it validated. It grants nothing;
  // the admin reads the membership again on every request.
  app.get('/operators/sites', async (c) =>
    c.json({ sites: await store.sitesOf(parse(OperatorIdentity, c.req.query())) })
  );

  // ADR 035: the installation erases an operator account by explicit id, never derived
  // from an address, name or subject; the result lists the tenants left without an admin, which
  // the admin restore repairs. The restore is refused on a tenant that has an admin.
  app.post('/operators/:id/erase', async (c) => {
    const operatorId = parse(Id, c.req.param('id'));
    const result = await store.eraseOperator(operatorId);
    log.info('platform: operator erased', {
      operatorId,
      tenants: result.tenants.length,
      changed: result.changed,
    });
    return c.json(result);
  });

  app.post('/tenants/:id/admin', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const { email } = parse(AdminRestoreInput, await readJson(c.req));
    const restored = found(await store.restoreAdmin(id, email));
    log.info('platform: admin restored', {
      tenantId: id,
      operatorId: restored.operatorId,
      kind: restored.kind,
    });
    return c.json(restored);
  });

  // ADR 015 rule 7: removing a site is asked here and carried out by the worker, under a role no
  // front can enter (ADR 011 rule 2). Only a suspended site, and not one whose gifts still run.
  // The answer is the register row; the site is gone when `GET /tenants/:id` answers 404.
  app.post('/tenants/:id/delete', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const input = parse(TenantRemovalInput, await readJson(c.req));
    const removal = found(await store.remove(id, input));
    log.info('platform: tenant removal registered', {
      tenantId: id,
      slug: removal.slug,
      eraseOperators: removal.eraseOperators,
    });
    return c.json(removal, 202);
  });

  app.get('/removals', async (c) => c.json({ removals: await store.removals() }));

  // A site removed by mistake and brought back from a backup would be removed again.
  app.post('/removals/:id/revoke', async (c) => {
    const id = parse(Id, c.req.param('id'));
    const removal = await store.revokeRemoval(id);
    if (!removal) throw notFound('removal in force');
    log.info('platform: tenant removal revoked', { tenantId: id, slug: removal.slug });
    return c.json(removal);
  });

  // Stuck work (TODO #17c): counts per tenant, then the rows, a page at a time; and the three
  // recoveries, as mycel_ops with the rules of the tenant's own (`ops.job.retry|close`). There is
  // no route that acts as a tenant's administrator: the hoster recovers as the platform, audited
  // as such.
  app.get('/ops/summary', async (c) => c.json({ tenants: await store.ops.summary() }));
  for (const [path, list] of [
    ['jobs', (q: OpsQuery) => store.ops.jobs(q)],
    ['outbox', (q: OpsQuery) => store.ops.outbox(q)],
    ['mail', (q: OpsQuery) => store.ops.mail(q)],
  ] as const)
    app.get(`/ops/${path}`, async (c) => c.json(await list(parse(OpsQuery, c.req.query()))));
  for (const [path, recover] of [
    ['jobs/:id/retry', (id: string) => store.ops.retryJob(id)],
    ['jobs/:id/close', (id: string) => store.ops.closeJob(id)],
    ['outbox/:id/retry', (id: string) => store.ops.retryEvent(id)],
  ] as const)
    app.post(`/ops/${path}`, async (c) => {
      const id = parse(Id, c.req.param('id'));
      const result = await recover(id);
      if (result === 'not_found') throw notFound('stuck row');
      if (result === 'not_exhausted')
        throw new UseCaseError('conflict', OPS_REFUSALS.not_exhausted);
      log.info('platform: recovered', { path, id });
      return c.json({ id });
    });

  app.notFound(() => problem('not_found', 'no such platform route'));
  app.onError(problemOnError({ metrics, errors }));
  return app;
}

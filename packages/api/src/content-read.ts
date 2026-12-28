// The cached read route of ADR 012 rule 7 (brief #8c § 10): published content as JSON for an
// app, an exporter or an agent, without an API key, apart from the use-case routes.
//
//   GET /v1/sites/{tenant}/content/{type}/{slug}?locale=
//
// The tenant comes from the path, looked up by slug in the tenant directory; the route builds
// that site's anonymous visitor (`content:read`, with the site's entitlements and status, as the
// web front does) and runs `content.published.get`, the one projection every representation
// derives from. No Authorization header and no cookie is read: a key of tenant A opens nothing
// more of tenant B, and nothing less of anyone, than an anonymous request does.
//
// So a restricted item is here what a visitor gets (ADR 016 rule 3): title, lead and teaser, with
// `gate` naming the prompt. This route has no reader: the reader's credential is a cookie on the
// site's own hostname (ADR 014), which this host never sees, and a key is not a reader.
//
// Caching matches the HTML of the site (brief § 9): `public` with a strong ETag of revision,
// locale and a digest of the body (authors' names and the section live outside the revision),
// and a 304 on If-None-Match; a teaser's tag says `teaser`, so it is never taken for the item.
// Unknown or closed tenant, unknown item and unpublished locale are one indistinguishable 404, `no-store`,
// so a later publication is not hidden behind a cached miss. Rejected: an API key per reader
// (a key in an app leaks, and it would be a second reader identity beside the session), and the
// use-case route `GET /v1/content.published.get` with its `private` cache (it answers per
// caller, this route per URL).

import { Hono } from 'hono';
import {
  UseCaseError,
  anonymousPrincipal,
  siteIsOpen,
  useCases,
  type Invoker,
  type Principal,
  type TenantAccess,
  type TenantDirectory,
  type TenantInfo,
} from '@mycel/core';
import { conditionalJson, etag } from './http-shape.js';
import { problem } from './problem.js';

export interface ContentReadDeps {
  invoker: Invoker;
  tenants: Pick<TenantDirectory, 'findBySlug'>;
  /** The tenant's entitlements and status, for its visitor's Principal (ADR 015 rule 3). */
  access(tenantId: string): Promise<TenantAccess>;
}

export const SECTION_READ_PATH = '/v1/sites/{tenant}/sections/{slug}';
export const CONTENT_READ_PATH = '/v1/sites/{tenant}/content/{type}/{slug}';
const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=600';
const NO_STORE = 'no-store';

/** Mounted under `/v1/sites` by `createApp`. */
export function createContentReadApp({ invoker, tenants, access }: ContentReadDeps): Hono {
  const app = new Hono();
  const missing = () =>
    problem('not_found', 'no published content at this address', [], {
      'cache-control': NO_STORE,
    });

  /**
   * The site's anonymous visitor, or null for a tenant that does not exist or is closed (ADR 047
   * rule 3): both read as nothing here, so an address does not say which it is.
   */
  async function visitorOf(tenant: TenantInfo | null): Promise<Principal | null> {
    if (!tenant) return null;
    const known = await access(tenant.id);
    return siteIsOpen(known)
      ? anonymousPrincipal({ id: tenant.id, ...known }, ['content:read'])
      : null;
  }

  app.get('/:tenant/content/:type/:slug', async (c) => {
    const { type, slug } = c.req.param();
    if (type !== 'page' && type !== 'article') return missing();
    const visitor = await visitorOf(await tenants.findBySlug(c.req.param('tenant')));
    if (!visitor) return missing();
    const locale = c.req.query('locale');
    let body: string;
    let key: string;
    let noindex = false;
    let cache = PUBLIC_CACHE;
    try {
      const item = await invoker.run(useCases.getPublished, visitor, {
        type,
        slug,
        ...(locale === undefined ? {} : { locale }),
      });
      if (item.edition) {
        c.header('cache-control', PUBLIC_CACHE);
        return c.redirect(item.edition.webUrl, 301);
      }
      body = JSON.stringify(item);
      key = `${item.revisionId}:${item.locale}${item.gate ? ':teaser' : ''}`;
      noindex = item.seo.noindex;
      if (item.vacancy) cache = 'public, max-age=0, must-revalidate';
    } catch (e) {
      if (e instanceof UseCaseError && e.code === 'not_found') return missing();
      if (e instanceof UseCaseError)
        return problem(e.code, e.message, e.issues, { 'cache-control': NO_STORE });
      throw e;
    }
    return conditionalJson(c.req.header('if-none-match'), body, {
      etag: etag(body, key),
      'cache-control': cache,
      // The editor's `seo.noindex` holds for this representation as for the HTML.
      ...(noindex ? { 'x-robots-tag': 'noindex' } : {}),
    });
  });

  app.get('/:tenant/sections/:slug', async (c) => {
    const { tenant: tenantSlug, slug } = c.req.param();
    const tenant = await tenants.findBySlug(tenantSlug);
    if (!tenant) return missing();
    const locale = c.req.query('locale') ?? tenant.defaultLocale;
    if (!tenant.locales.includes(locale)) return missing();
    const visitor = await visitorOf(tenant);
    if (!visitor) return missing();
    const offset = Number(c.req.query('offset') ?? '0');
    try {
      const section = await invoker.run(useCases.getPublicSection, visitor, {
        slug,
        locale,
        offset,
      });
      const body = JSON.stringify(section);
      return conditionalJson(c.req.header('if-none-match'), body, {
        etag: etag(body, `section:${locale}`),
        'cache-control': PUBLIC_CACHE,
      });
    } catch (e) {
      if (e instanceof UseCaseError && e.code === 'not_found') return missing();
      if (e instanceof UseCaseError)
        return problem(e.code, e.message, e.issues, { 'cache-control': NO_STORE });
      throw e;
    }
  });

  return app;
}

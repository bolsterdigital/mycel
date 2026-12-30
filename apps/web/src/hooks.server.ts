// Server hooks. `handle` decides, once per request and in this order (brief #14 decision 8):
//
//   1. `/healthz`, `/readyz` and `/internal/*`: host-agnostic, no checks (Caddy and the
//      orchestrator speak to the process by its internal name).
//   2. `/admin` and `/admin/*`: platform origin only (ADR 014 rule 4: operator cookies never
//      travel to a tenant site); elsewhere 404. Reads the session cookie into `locals.session`,
//      then that operator's preferences (#88): a chosen admin language wins over the
//      browser's `Accept-Language`.
//   3. Everything else is a site: resolved from the hostname (`SiteDirectory`), or, on a
//      development host, from the first path segment. The decision table is `decideSite`
//      (lib/server/site.ts); here it only becomes `locals.site`, a 301 or a 404. A site that is
//      not open then answers with its fixed page, before anything of it is read, unless the
//      visitor holds a view pass or the route is one of the few that stay open
//      (lib/server/public/closed/gate.ts, ADR 047).
//
// Before all that, a request body above 512K is a 413 unless it is a bounded media or brand upload
// (TODO #10b, #11 F): BODY_SIZE_LIMIT is 26M for media (docker/entrypoint.sh), and a public
// signup form has no reason to take more than adapter-node's default did. Actual bytes are
// counted as well as Content-Length, including chunked bodies and other media actions.
//
// It also sets <html lang> and its `dir` per response from the locale the route negotiated (ADR 007). `init`
// creates the composition root before the first request so the universal `reroute` hook finds it.
//
// Every request runs in a log context (TODO #17a): a request id (a valid incoming `X-Request-Id`
// or a fresh one, echoed in the response), the tenant once the site is known, and one access
// line with the route id, never the path with its query. `handleError` reports only `unknown`
// errors (thrown by our code): an `error(...)` from a route or a framework 404 is no failure.
//
// After `route`, every response gets the security headers of its kind (TODO #20c,
// lib/server/http/security-headers.ts): HSTS only when the request came over HTTPS, which with
// MYCEL_TRUST_PROXY=1 follows Caddy's X-Forwarded-Proto. The CSP is SvelteKit's (vite.config.ts);
// on the admin its frame-ancestors is tightened to 'none', except the framed previews ('self').
//
// A request to the admin that another site made is refused before the session is read
// (security-headers.ts).
//
// Before everything, a cross-site form post is a 403 (lib/server/http/csrf.ts): SvelteKit's own
// origin check is off so that this one can leave the RFC 8058 one-click unsubscribe exempt.
//
// `/_reports` takes the browser's reports on every hostname (lib/server/http/reports.ts).
//
// An admin response no route gave a Cache-Control is `private, no-store` (http-cache.ts).
//
// A page or article read with `?format=md` is answered as Markdown before routing, from the same
// read as its HTML (lib/server/public/text/markdown-page.ts).
//
// A served public page also gets the header that names its speculation rules
// (lib/server/http/speculation.ts) and the one that names the API catalog (ops/well-known.ts).
//
// The discovery documents exist on the platform origin and on a site's hostname: the first is no
// site but is a host a researcher looks at; the second passes the same decision as a page, so a
// redirecting hostname redirects and an unknown or unverified one is a 404.
//
// Public responses then pass `conditional` (brief #8c § 9, lib/server/http/http-cache.ts): a matching
// If-None-Match on a page with a strong ETag becomes a 304, and a 404 gets `no-store`.

import { langOf } from './i18n/index.js';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import {
  API_CATALOG_LINK,
  readSession,
  siteIsOpen,
  textDirection,
  WELL_KNOWN_API_CATALOG,
  WELL_KNOWN_SECURITY_TXT,
} from '@mycel/core';
import { requestIdFrom, runWithContext, setContext } from '@mycel/observability';
import { SESSION_COOKIE, clearCookie } from '#lib/server/admin/admin.js';
import { adminLanguage, onPlatformOrigin } from '#lib/server/admin/admin-paths.js';
import { runtime } from '#lib/server/runtime.js';
import { decideSite } from '#lib/server/site.js';
import { bodyLimit, boundedBody } from '#lib/server/http/body-limit.js';
import { csrfForbidden, csrfRefusal } from '#lib/server/http/csrf.js';
import {
  applySecurityHeaders,
  refusedCrossSite,
  REPORTS_PATH,
  type ResponseKind,
} from '#lib/server/http/security-headers.js';
import { PRIVATE_NO_STORE, conditional } from '#lib/server/http/http-cache.js';
import { SPECULATION_RULES_PATH, applySpeculationRules } from '#lib/server/http/speculation.js';
import { closedSite, privateView } from '#lib/server/public/closed/gate.js';
import { markdownResponse, wantsMarkdown } from '#lib/server/public/text/markdown-page.js';
import { withItalicPreload } from '#lib/theme/tokens.js';

const isAdmin = (path: string) => path === '/admin' || path.startsWith('/admin/');
const isDiscovery = (path: string) =>
  path === WELL_KNOWN_SECURITY_TXT || path === WELL_KNOWN_API_CATALOG;
const isProbe = (path: string) => path === '/healthz' || path === '/readyz';
const isInternal = (path: string) => isProbe(path) || path.startsWith('/internal/');
const kindOf = (path: string): ResponseKind =>
  isInternal(path) ? 'internal' : isAdmin(path) ? 'admin' : 'public';

export const init: ServerInit = () => {
  runtime();
};

export const handle: Handle = async (input) => {
  const rt = runtime();
  const { event } = input;
  const requestId = requestIdFrom(event.request.headers.get('x-request-id'), rt.http.newRequestId);
  const started = performance.now();
  return runWithContext({ requestId }, async () => {
    // The reads of a page share one transaction per site (`uow.share`); an operator's stay apart.
    const answer = async () => route(input);
    let response = await (kindOf(event.url.pathname) === 'public'
      ? rt.uow.share(answer)
      : answer());
    try {
      response.headers.set('x-request-id', requestId);
    } catch {
      // Immutable headers (`Response.redirect`, a proxied fetch): a copy takes them.
      response = new Response(response.body, response);
      response.headers.set('x-request-id', requestId);
    }
    const kind = kindOf(event.url.pathname);
    // What an operator sees depends on who they are and, before they chose one, their language.
    if (kind === 'admin' && !response.headers.has('vary'))
      response.headers.set('vary', 'cookie, accept-language');
    // And only they may see it: no cache keeps an admin page, unless the route chose its own value.
    // Rejected: `private, no-cache`, which leaves the page itself on disk, for Back to show after
    // a session that ended without a sign-out; a typed plain field comes back on Back either way.
    if (kind === 'admin' && !response.headers.has('cache-control')) {
      response.headers.set('cache-control', PRIVATE_NO_STORE);
      response.headers.delete('etag');
    }
    const open = !!event.locals.site && siteIsOpen(event.locals.site.access);
    if (kind === 'public' && open) applySpeculationRules(response);
    if (event.locals.closed === 'viewing') privateView(response);
    // A site's page only: the catalog is about what a visitor of that page could read by machine.
    if (
      kind === 'public' &&
      open &&
      rt.config.PUBLIC_API_URL &&
      response.status === 200 &&
      response.headers.get('content-type')?.startsWith('text/html')
    )
      response.headers.append('link', API_CATALOG_LINK);
    if (kind === 'public') response = conditional(event.request, response);
    // The previews its own pages frame: the live draft, an announcement bar, an e-mail and a form.
    const framed = /^\/admin\/[^/]+\/preview\/(draft|announcement|(email|form)\/[^/]+)$/.test(
      event.url.pathname
    );
    if (framed) {
      response.headers.set('cache-control', PRIVATE_NO_STORE);
      response.headers.set('x-robots-tag', 'noindex');
    }
    applySecurityHeaders(
      response.headers,
      kind,
      event.url.protocol === 'https:',
      framed,
      event.locals.pageSources ?? null,
      event.locals.videoUploadPage
    );
    rt.log[isProbe(event.url.pathname) ? 'debug' : 'info']('request', {
      method: event.request.method,
      route: event.route.id ?? 'unmatched',
      status: response.status,
      durationMs: Math.round(performance.now() - started),
    });
    return response;
  });
};

export const handleError: HandleServerError = ({ kind, error }) => {
  if (kind !== 'unknown') return;
  runtime().errors.capture(error);
};

const route: Handle = async ({ event, resolve }) => {
  const rt = runtime();
  const path = event.url.pathname;
  if (!import.meta.env.DEV && csrfForbidden(event.request, event.url.origin, event.route.id))
    return csrfRefusal(event.request);
  const request = await boundedBody(event.request, bodyLimit(event.request, event.url));
  if (!request) return new Response('Payload too large', { status: 413 });
  const render = () =>
    resolve(
      { ...event, request },
      {
        transformPageChunk: ({ html }) =>
          withItalicPreload(
            html
              .replace('%lang%', langOf(event.locals))
              .replace('%dir%', textDirection(langOf(event.locals)))
          ),
      }
    );

  // Reports and static speculation rules work on both public address forms.
  if (isInternal(path) || path === REPORTS_PATH || path === SPECULATION_RULES_PATH) return render();

  if (isAdmin(path)) {
    if (!onPlatformOrigin(event.url, rt.config.PUBLIC_BASE_URL))
      return new Response('Not found', { status: 404 });
    if (refusedCrossSite(event.request)) return new Response('Forbidden', { status: 403 });
    const session =
      (await readSession(rt.signer, rt.clock, event.cookies.get(SESSION_COOKIE))) ?? undefined;
    // The account is read on every admin request (ADR 035 rule 3): a session whose account was
    // erased is no session, and its cookie, which still carries the address and name, goes now.
    const account = session ? await rt.identity.accountOf(session.operatorId) : null;
    if (session && !account) clearCookie(event.cookies, SESSION_COOKIE);
    event.locals.session = account ? session : undefined;
    event.locals.preferences = account?.preferences;
    event.locals.lang = adminLanguage(
      event.locals.preferences?.uiLocale,
      event.request.headers.get('accept-language')
    );
    return render();
  }

  // The hostname, not the origin the admin insists on: this is a question about a host, and no
  // cookie or session is at stake.
  if (isDiscovery(path) && event.url.hostname === new URL(rt.config.PUBLIC_BASE_URL).hostname)
    return render();

  const decision = decideSite({
    hostname: event.url.hostname,
    path,
    search: event.url.search,
    found: await rt.sites.resolve(event.url.hostname),
    platform: rt.platform,
  });
  switch (decision.kind) {
    case 'serve': {
      event.locals.site = decision.site;
      event.locals.tenant = decision.site.tenant;
      setContext({ tenantId: decision.site.tenant.id });
      const refused = await closedSite(event, decision.site);
      if (refused) return refused;
      if (wantsMarkdown(event.request, event.url))
        return markdownResponse(decision.site, path, event.cookies);
      return render();
    }
    case 'redirect':
      return new Response(null, { status: 301, headers: { location: decision.location } });
    case 'path': {
      const tenant = await rt.tenants.findBySlug(decision.slug);
      if (!tenant) return new Response('Not found', { status: 404 });
      // Development only, so one uncached pre-context read per request is fine.
      event.locals.site = {
        tenant,
        form: 'path',
        access: await rt.identity.tenantAccess(tenant.id),
      };
      event.locals.tenant = tenant;
      setContext({ tenantId: tenant.id });
      const refused = await closedSite(event, event.locals.site);
      if (refused) return refused;
      if (wantsMarkdown(event.request, event.url))
        return markdownResponse(
          event.locals.site,
          path.slice(decision.slug.length + 1),
          event.cookies
        );
      return render();
    }
    case 'root':
      return render();
    case 'not_found':
      return new Response('Not found', { status: 404 });
  }
};

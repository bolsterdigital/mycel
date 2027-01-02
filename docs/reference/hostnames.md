# Hostnames and custom domains

How a request finds its tenant (ADR 014), what an operator does to put a site on their own domain, and what the hosting needs. The private hosting runbook has the production values; this page has the mechanism.

## Resolution

A tenant has one or more hostnames in `tenant_hostnames` (migration 0008):

| kind       | made by                                     | verified        | removable           |
| ---------- | ------------------------------------------- | --------------- | ------------------- |
| `platform` | tenant creation: `<slug>.<PLATFORM_DOMAIN>` | from the start  | never               |
| `custom`   | the tenant's admin (`tenant.hostname.add`)  | by a TXT record | yes, unless primary |

Exactly one hostname per tenant is **primary**. The web app decides per request, in `apps/web/src/hooks.server.ts`:

1. `/healthz` and `/internal/*`: served on any host (Caddy and the orchestrator use the container's internal name).
2. `/admin` and `/admin/*`: only on the platform origin (`PUBLIC_BASE_URL`). On a tenant hostname the admin is a 404, so operator cookies never travel to tenant sites.
3. Any other path: the hostname is looked up. Primary: the site is served. Verified (or platform) but not primary: `301` to the same path and query on the primary hostname. Unverified custom hostname: `404`. Unknown hostname: `404`, unless the host is in `DEV_HOSTS`, where the first path segment is the tenant slug (`http://localhost:5173/probe/signup`, development only).

The lookup runs before a tenant context exists, through the `mycel_auth` role (ADR 011 rule 1), and is cached in the process for thirty seconds per hostname. The admin invalidates the entry it just changed, so its own change is live at once; a change made elsewhere is live within that window.

Absolute site URLs (the confirmation mail, `pageUrl` on a submission, later feeds and canonical links) come from one function, `siteUrl` in `packages/core/src/tenants/url.ts`: the primary hostname with the scheme and port of `PUBLIC_BASE_URL`. Nothing builds a site URL from the request.

## Configuration

| Variable            | Meaning                                                                                                                                      | Development                     | Production           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------- |
| `PLATFORM_DOMAIN`   | Every tenant gets `<slug>.<PLATFORM_DOMAIN>` at creation.                                                                                    | `localhost`                     | a real domain        |
| `PUBLIC_BASE_URL`   | The platform origin: admin, OIDC redirect, and the scheme and port of every site URL.                                                        | `http://localhost:5173`         | `https://...`        |
| `DEV_HOSTS`         | Hosts that serve the `/{tenant}/...` path form when no hostname matches.                                                                     | `localhost,127.0.0.1` (default) | must be empty        |
| `SITE_URL_MODE`     | `hostnames`: site URLs use the primary hostname. `path`: the path form on `PUBLIC_BASE_URL` (tools that do not resolve `*.localhost`).       | `path` (default)                | `hostnames` (forced) |
| `MYCEL_TRUST_PROXY` | `1`: the web container reads host, protocol and client address from `x-forwarded-host`, `x-forwarded-proto` and `x-forwarded-for` (one hop). | `0`                             | `1` (required)       |

Browsers resolve `*.localhost` to loopback, so `http://probe.localhost:5173/signup` works in development without a hosts entry.

## Adding a custom domain (what the admin does)

In the admin of the site, section **Domains**:

1. **Add** the hostname (`www.example.org`; internationalised names are stored as punycode and shown in both forms). Nothing is served on it yet.
2. At the DNS provider, create the two records the page shows:
   - `TXT _mycel-verify.www.example.org` with the verification token. This proves control of the name.
   - `CNAME www.example.org` to the site's platform hostname (`<slug>.<PLATFORM_DOMAIN>`). An apex domain (`example.org` itself) cannot take a CNAME at most providers; the hoster documents the `A`/`AAAA` records to use instead. The TXT record is always required.
3. **Check DNS.** Mycel looks up the TXT record; when the token is there the hostname is verified. The page reports what it found otherwise (other TXT values, where the CNAME points), because DNS changes take time to spread. The CNAME is reported, never required: if DNS does not point at the platform, TLS simply never gets issued and nothing is served.
4. **Make primary.** From now on the site is served on the new domain and every other hostname of the site redirects to it. The platform hostname stays as a fallback and can be made primary again.

## Re-verification (what happens afterwards)

A custom hostname stays proven only while its TXT record is there. Adding a domain plans a check a day later (job `hostnames.reverify:<tenant>:<hostname>`), and every check plans the next one a day after it, whether the domain is verified or not, until the domain is removed. Checking DNS by hand in the admin does not move that schedule.

- **Record found**: the run of failures goes back to zero; a domain that had lost its verification is verified again (it does not become primary again by itself).
- **Record missing**: one failure is counted. After **three consecutive daily misses** (72 hours without the record) the verification is withdrawn: the domain stops being served and gets no new certificate, and if it was primary, the platform hostname becomes primary again (ADR 014 rule 2). Three days is the time an admin has to restore a record removed by accident; DNS hiccups and TTLs make a single miss weak evidence.
- **DNS did not answer** (server failure, time-out): nothing is counted and nothing changes; the next check is a day later. The admin's own check reports the same ("DNS did not answer") instead of an error.

The admin shows per custom domain when it was last checked and how many checks in a row missed the record. Sites resolve through a thirty-second cache, so a withdrawn domain can serve for up to half a minute longer. The check is the same `verifyHostname` function the admin's **Check DNS** calls; the policy is `reverifyHostname` in `packages/core/src/jobs/handlers.ts`.

## TLS (what the hosting does)

Caddy issues certificates on demand and asks the application first: `GET /internal/hostnames/allowed?domain=<host>` answers `200` (empty body) for the platform origin, a platform hostname and a verified custom hostname, and `404` for everything else. There is no list endpoint and no authentication: the answer is one bit the certificate would reveal anyway. `/internal/*` must not be reachable from outside; [`docker/caddy/Caddyfile`](../../docker/caddy/Caddyfile), the proxy of [`compose.yml`](../../compose.yml), blocks it and sets the forwarded headers the web container trusts with `MYCEL_TRUST_PROXY=1`. CI proves both with a real Caddy (`scripts/compose-proof.sh`, certificates from Caddy's own CA); the installation is [`docs/self-hosting.md`](../self-hosting.md).

## Well-known resources per host

Two documents answer on every host of an installation, and only when the operator configured what they state (`packages/core/src/ops/well-known.ts`): `/.well-known/security.txt` (RFC 9116, `SECURITY_CONTACT`) and `/.well-known/api-catalog` (RFC 9727, `PUBLIC_API_URL`, which `compose.yml` derives from `API_HOST`).

| Host                                                           | `security.txt`     | `api-catalog` anchors   | `Link` header                            |
| -------------------------------------------------------------- | ------------------ | ----------------------- | ---------------------------------------- |
| Primary hostname of a site, the development path form excepted | yes                | `<api>/v1/sites/<slug>` | on a 200 HTML page                       |
| Other verified or platform hostname of a site                  | 301 to the primary | 301 to the primary      | none, it redirects                       |
| Platform origin                                                | yes                | `<api>/v1`              | none: the admin has nothing to advertise |
| API host                                                       | yes                | `<api>/v1`              | on the catalog itself                    |
| Unknown hostname, unverified custom hostname                   | 404                | 404                     | none                                     |

The slug in a site's catalog is no secret: the platform hostname `<slug>.<domain>` already redirects to the custom domain. An unset value makes its document a 404 and, for the catalog, removes the `Link` header too. The contact is the operator's, one per installation; `SECURITY.md` is the project's own address for vulnerabilities in the code.

## A closed site

ADR 047. A site is open when its own setting (`tenant.visibility.get` and `.update`, on the Domains screen) is `public` and the hoster's entitlement `public_site` is on; both come with the hostname lookup above, so a change reaches another web process within its thirty seconds. On a site that is not open, `closedSite` (`apps/web/src/lib/server/public/closed/gate.ts`) answers every request on the site's address with one fixed page: `403`, `no-store`, `noindex`, nothing of the site in it. What stays open is the list in `closed/routes.ts`, held against the routes on disk by `routes.test.ts`. The public read API answers `404`. A check that watches a closed site from outside should expect `403`. The team views the site with the pass below.

## The view pass and the team's bar

ADR 047 rules 5 to 7 and 11. A member of the team opens a site, closed or open, with a pass. Every link to the site in the admin begins one:

1. `/_pass` on the site sets a cookie with a secret (30 minutes) and redirects to `/admin/<slug>/pass?state=<hash of the secret>`. A browser whose pass stands goes straight to the page.
2. The admin requires the ordinary login and membership and redirects to `/_pass/enter?code=…` on the site's primary hostname. The code works once, for one minute. On an open site whoever is not signed in as a member goes back without a code, so to the page itself, and meets no login. A member whose login lacks the second step this site asks for is told so, as on any screen of the admin.
3. The site exchanges code and secret for the pass cookie (`__Host-mycel_view`, 12 hours), empties what this browser had cached of it (`Clear-Site-Data`) and returns to the page the member asked for.

Answers to a pass holder are `private, no-store`: on a closed site all of them, on an open one its pages, since nothing else asks for the pass there. A pass ends with the membership and with the operator's erasure; five per operator and site, the oldest goes first. Over plain HTTP, in development, the cookies have no `__Host-` prefix, and in the path form they are limited to the site's own path.

Under a page its holder has the team's bar (`closed/bar.ts`, `TeamBar.svelte`, `static/_site/site-strip.css`). "Edit this page" leads to `/admin/<slug>/edit?path=<address on the site>`, which looks up what the site shows there and redirects to its edit screen, or to the dashboard. "Hide" posts to `/_pass/hide`; the bar then stays away for the rest of that pass, or until the next link from the admin. A page without a pass has nothing of this in it. With a shared cache in front of a site a member may get the copy it kept for visitors, which has no bar.

## The API over HTTP and MCP

The same four use cases are available to an API key or an agent with `tenant:admin` (which a key never has, so in practice: the admin UI): `tenant.hostname.list`, `tenant.hostname.add`, `tenant.hostname.verify`, `tenant.hostname.set_primary`, `tenant.hostname.remove`. The number of custom domains is an entitlement, `custom_domains.max` (ADR 015 rule 2).

## Constants

| Constant                | Value          | Where                                  | Why                                                                                           |
| ----------------------- | -------------- | -------------------------------------- | --------------------------------------------------------------------------------------------- |
| `SITE_CACHE_TTL_MS`     | 30 s           | `packages/db/src/hostnames.ts`         | how long a resolved hostname is cached, so a withdrawn domain serves at most this much longer |
| `SITE_CACHE_MAX`        | 10,000 entries | `packages/db/src/hostnames.ts`         | bounds the in-process hostname cache                                                          |
| `REVERIFY_INTERVAL_MS`  | 24 h           | `packages/core/src/tenants/service.ts` | how often a custom hostname is re-checked                                                     |
| `REVERIFY_MAX_FAILURES` | 3              | `packages/core/src/tenants/service.ts` | misses in a row after which a custom hostname lapses                                          |
| `REVERIFY_MIN_GAP_MS`   | 1 h            | `packages/core/src/jobs/handlers.ts`   | a rerun shortly after a recorded check does not count a second miss                           |

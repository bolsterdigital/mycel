# Entitlements

What one tenant may use, as data on the tenant: a flat document of feature switches and numeric limits on `tenants.entitlements`, plus a separate `tenants.status`. There is one edition; a hoster narrows it per tenant with this document, never with code or a plan name, and prices never appear (ADR 015, [`../adr/015-entitlements-as-data.md`](../adr/015-entitlements-as-data.md)). The code is `packages/core/src/entitlements/` (model, guards, usage port, the two queries). The platform sets the document and the status through the routes and CLI in [platform-api.md](platform-api.md), which also has the per-key table of where each key is enforced; every such change is audited ([audit.md](audit.md)).

## In short

**Entitlements** (ADR 015, PR #12) are a document per tenant on `tenants.entitlements`, plus `tenants.status`, set only through the platform functions in `packages/db/src/platform.ts` (the `/platform/*` API behind `PLATFORM_API_TOKEN`, and `npm run platform`; `docs/reference/platform-api.md`). They are **loaded** before the tenant context, with whatever establishes it: `IdentityStore.tenantAccess` for an API key, an MCP session or an admin membership (read per request, uncached), and `SiteDirectory.resolve` (cached per hostname for thirty seconds) for a public page; `mycel_app` never sees either column. They are **carried** on the `Principal` as the effective document (the stored one merged over `DEFAULT_ENTITLEMENTS`, which grant everything and keep the credit on) and `tenantStatus`; caps are enforced where growth starts, at a person's action, so background work does not fail on one. A tenant job carries the tenant's current access (`tenantJob` loads it with `IdentityStore.tenantAccess` just before it runs), and a handler that publishes calls `requireActive`, the same answer `guardSuspended` gives a command; outbox subscribers keep the defaults of `systemPrincipal`, because ingest is not growth (the seat was reserved at the signup, `ctx.admissions`) and a confirmation mail belongs to a signup accepted before any suspension. They are **enforced** in core only: `guardSuspended` in `Invoker.run` refuses every command for a suspended tenant except the two data-subject rights, export and `supporter.erase` (ADR 015 rule 7 and ADR 018 rule 5 as amended), and a use case that grows something declares `consumes: '<limit>'` and calls `withinLimit` (or `requireEntitled` for a switch); the registry conformance runs each such use case with that limit at zero, and `checkRegistry` makes a create, invite, add, submit or upload command say `consumes`, even if only `null`. Usage is counted on demand in the tenant's transaction (`ctx.usage`, `tenant.usage.get`).

## The document

`Entitlements` (`model.ts`) is one strict Zod object with three kinds of key:

| Kind             | Keys                                                                                                                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| switch           | `mailing.enabled`, `donations.enabled`, `custom_domain`, `api_keys`, `remove_branding`, `public_site`, `single_step_login`, `ai.assist` (`FEATURE_SWITCHES`)                                                                                                                                     |
| block types      | `blocks`: `{ <type>: boolean }`; a type is on unless the document says `false`                                                                                                                                                                                                                   |
| limit (`LIMITS`) | `supporters.max`, `mail.monthly_max`, `mail.monthly_ceiling`, `mail.bulk_per_minute`, `mail.bulk_per_day`, `media.storage_max_bytes`, `video.storage_max_bytes`, `video.stored_max_minutes`, `operators.max`, `custom_domains.max`, `ai.monthly_max`, `ai.pending_max`, `ai.operator_hourly_max` |

Beside them stands `soft_limits`, a list of limit names (see [Hard and soft](#hard-and-soft)).

A limit is a non-negative integer. `LimitName` is the Zod enum of `LIMITS`; `FeatureName` is a switch or `blocks.<type>`.

The document has two readings:

- **Written** (`EntitlementsDocument`, the partial of `Entitlements`): any subset of the keys, each valid, nothing unknown. `parseEntitlementsDocument` (`packages/core/src/tenants/platform.ts`) refuses anything else with `invalid_input`. The platform stores exactly what the hoster sent.
- **Read** (`effectiveEntitlements(stored)`): lenient, merged over `DEFAULT_ENTITLEMENTS`. Every known key that parses wins, an unknown or invalid key is ignored, a missing key gets the default; `blocks` entries are taken one by one when boolean. An empty document means everything with the default limits, and an older build reads a newer document.

`DEFAULT_ENTITLEMENTS` switches everything on except `remove_branding` (so the footer credit shows by default, ADR 015 rule 5) and allows every block type. A self-hoster never has to set anything.

## Status

`TenantStatus` is `active` or `suspended`. It is not an entitlement (ADR 015 rule 7): it decides whether commands run at all. `guardSuspended` (`packages/core/src/invoke.ts`) runs in `Invoker.run` before authorization and refuses every command except one with `effect: 'export'` or `effect: 'erase'` (the two data-subject rights, ADR 015 rule 7 and ADR 018 rule 5 as amended; a third exception needs a new ADR) with `suspended`; queries keep working, so the public site stays readable and the admin stays open. `requireActive(principal)` (`guards.ts`) is the same answer for work outside the Invoker: the scheduled `content.publish` job calls it and, when suspended, plans itself again a day later with its pin instead of using up an attempt; `mail.reconcile` checks the status directly and does the same.

## Loaded, carried, enforced

**Loaded** before the tenant context exists, as `TenantAccess` (`{ entitlements, status }`, both effective):

- `IdentityStore.tenantAccess(tenantId)` (`packages/db/src/operators.ts`, as `mycel_auth`) for an API key, an agent session or an admin membership, for the content read route, and for every tenant job (`tenantJob` in `packages/api/src/jobs.ts` loads it just before the unit of work). It is not cached: a change shows on the next request. An unknown tenant gets `DEFAULT_ACCESS`.
- `SiteDirectory.resolve(hostname)` (`packages/db/src/hostnames.ts`, as `mycel_auth`) for a public page: the resolved site carries the tenant's access, cached per hostname for `SITE_CACHE_TTL_MS`, so a platform change reaches the public site within that window. `invalidate(hostname?)` clears it.

`mycel_app` never reads `tenants.entitlements` or `tenants.status`: it reads the `tenant_directory` view (migration 0008), which leaves both out (0010).

The same read brings the site's own `visibility` (`site_visibility`, 0117). It is no entitlement, but a front needs both before a tenant context exists: `siteIsOpen(access)` is the one place that combines them (ADR 047 rule 1). Without `public_site` a site is closed to visitors whatever its own setting says.

`single_step_login` is asked before there is a principal: `operatorAccess` gives an operator whose session had one login step none while the switch is off ([operators.md](operators.md#a-second-login-step)).

**Carried** on the `Principal` (`packages/core/src/principal.ts`) as `entitlements` and `tenantStatus`. `systemPrincipal(tenantId, job, access?)` without `access` carries the defaults and `active`; outbox subscribers use it that way, because ingest is not growth (the seat was reserved at the signup) and a confirmation mail belongs to a signup accepted before any suspension.

**Enforced** in core only, through the checks in `guards.ts`, all of which throw `UseCaseError('limit_exceeded')` (rendered as "ask your host", never a price):

| Check                                       | Refuses when                                                 | Issue message                |
| ------------------------------------------- | ------------------------------------------------------------ | ---------------------------- |
| `requireEntitled(principal, feature)`       | the switch is off, or `blocks.<type>` is `false`             | `entitlements.feature-off`   |
| `withinLimit(ctx, limit, current, add = 1)` | `current + add > max`; reaching the limit exactly is allowed | `entitlements.limit.<limit>` |

`withinLimit` compares against `enforcedLimit(principal, limit)`, not against the key: for a soft limit that is another number.

## Hard and soft

A limit is hard unless the tenant's document names it in `soft_limits` (ADR 015 rule 9). The default is the empty list, so a self-host and a trial refuse at every limit.

| Limit              | Hard                                           | Soft                                                                      |
| ------------------ | ---------------------------------------------- | ------------------------------------------------------------------------- |
| `supporters.max`   | a new address is refused past it               | a new address is taken, with no upper number                              |
| `mail.monthly_max` | form mail and a newsletter send refuse past it | they run on to `mail.monthly_ceiling` and refuse past that                |
| every other limit  | refuses                                        | cannot be soft: the document is refused (`SOFTENABLE_LIMITS`, `model.ts`) |

A hoster softens a limit for the tenants it chooses, for example the ones that pay by size; the document never says why. `enforcedLimit` (`guards.ts`) is the one place that reads softness: it gives the limit itself when hard, the ceiling for soft mail and infinity for soft supporters. `withinLimit`, `reserveFormMailBudget` and the follow mail (`mailing/follow.ts`) ask it; `form.submit` and a reader's first sign-in skip the count past a soft supporter limit and still reserve the seat.

Written, a document that softens `mail.monthly_max` must set `mail.monthly_ceiling`, at or above the `mail.monthly_max` it reads to, and a ceiling without soft mail is refused (`parseEntitlementsDocument`): a mail costs money for each one sent, so soft mail always has an end. Read leniently, soft mail without a ceiling above its limit is hard, and a `soft_limits` with a name that cannot be soft softens nothing.

Past a soft limit nothing else changes: the site's administrators see that the site is over, the hoster reads by how much ([Usage](#usage)) and gets a signal ([capacity.md](capacity.md#signals)). Moving a site to a larger limit is the hoster's act, through the document.

The assistance use cases check `ai.assist` and the three `ai.*` limits in their own gate (`packages/core/src/assist/service.ts`), refusing with `limit_exceeded` once a count has reached its maximum.

## `consumes`

A use case that grows something countable declares the limit it grows: `consumes: '<limit>'` on `defineUseCase` (`packages/core/src/registry.ts`). `checkRegistry` (`registry-rules.ts`) fails a `consumes` that is not a known limit, a query with `consumes`, and a command named `create`, `invite`, `add`, `submit` or `upload` that does not declare `consumes` (a limit, or `null` for "grows nothing countable"). The registry conformance (`registry.conformance.test.ts`) runs `examples[0]` of every consuming use case with that limit set to zero and expects `limit_exceeded`, so a declared limit that is never checked fails the build. Today: `form.submit` (`supporters.max`, for a new address only), `media.upload` (`media.storage_max_bytes`), `media.video.create` (`video.storage_max_bytes`, and `video.stored_max_minutes` beside it), `tenant.member.invite` (`operators.max`), `tenant.hostname.add` (`custom_domains.max`, after `custom_domain`), `assist.alt.suggest` and `assist.translation.suggest` (`ai.monthly_max`). Caps are enforced where growth starts, at a person's action, so background work does not fail on one.

## Usage

`UsageReader` (`ports.ts`, `ctx.usage`) counts on demand inside the tenant's transaction as `mycel_app` (`packages/db/src/operations/usage.ts`), so the limit checks and the admin read the same numbers. Rejected: a materialized view.

| Method              | Counts                                                                  |
| ------------------- | ----------------------------------------------------------------------- |
| `supporters()`      | rows of the supporter projection                                        |
| `mailsThisMonth()`  | `mail_sends` with `sent_at` in the current UTC calendar month           |
| `storageBytes()`    | every byte of every live asset, original and variants                   |
| `customHostnames()` | custom hostnames, verified or not; the platform hostname does not count |
| `operators()`       | memberships, pending invitations included                               |

Video is counted by its own repository, not here: `ctx.videos.usage()` sums the bytes and seconds every upload holds at the video provider, uploads under way included, which is also what `media.video.create` checks.

Two queries, both `tenant:admin`: `tenant.usage.get` returns `{ used, max }` per limit (supporters, mail this month, storage in bytes, video in bytes, operators, custom domains), for supporters and mail also `soft` and `over` (how far past `max`, zero under it) and for mail `ceiling` (null while the limit is hard), the traffic of this month, `admins` (is an invitation to administer the site unanswered, and the last login of an administrator who came in; `adminStanding`), plus `status`; the hoster reads the same answer for any site with `GET /platform/tenants/:id/usage` ([platform-api.md](platform-api.md#routes)), built by the one function `readUsage`; `tenant.entitlements.get` returns the effective document. Neither shows the stored document or a price. Setting entitlements is not a use case: it runs under no tenant, in `setEntitlements` and `setStatus` (`packages/db/src/platform.ts`, as `mycel_platform`), which validate, replace the stored document and write the audit row in one transaction.

The admin warns from 80% of the supporter limit and of the month's mail (`LIMIT_WARN_SHARE`, `UsageList.svelte`, on the dashboard and under the site settings): near a hard limit that growth will be refused, near a soft one that it runs on, and past a soft one that the site is over. The hoster's own signal for mail comes earlier, at 70% (`MAIL_WARN_SHARE`).

## Traffic

What a site sends is measured, not limited: nothing is slowed down, refused or priced. `media_traffic` (migration 0116) holds one row per site and UTC calendar month with two sums, `audio_bytes` and `video_bytes`, and nothing about who asked for a file, when, or which file. `ctx.traffic` (`TrafficLedger`, `ports.ts`) reads and writes it.

- **Sound** leaves through the web process (`blobResponse`): an audio file of the media library and an episode of a podcast feed, whole or in ranges. The route counts the bytes handed over, so a download that stops at a third counts for a third and a `HEAD`, a `304` and a `416` count for nothing. The process adds up in memory and writes one sum per site a minute (`trafficMeter`, `packages/api/src/traffic.ts`); what a killed process held, at most a minute, is lost. Images and documents are not counted.
- **Video** leaves from the video provider, which counts it itself. Once an hour the worker takes over the provider's total for the month per site ([media.md](media.md#managed-video), `BUNNY_STATISTICS_KEY`), on the first day of a month also the total of the month before. Without that key the video sum stays zero.

When the two sums of a month together reach `TRAFFIC_SIGNAL_BYTES`, the hoster gets one signal ([capacity.md](capacity.md#signals)). `signalled_at` on the row remembers it, so neither a later look nor a restart gives a second one in that month. The table is `operational` in an export: a new installation counts from nothing.

## Constants

| Constant                   | Value     | Where                                     | Why                                                                                     |
| -------------------------- | --------- | ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `supporters.max`           | 1 000 000 | `packages/core/src/entitlements/model.ts` | default; generous enough that a self-hoster never meets it                              |
| `mail.monthly_max`         | 1 000 000 | `packages/core/src/entitlements/model.ts` | default; form mail and `mailing.edition.send` refuse past it                            |
| `mail.monthly_ceiling`     | 0         | `packages/core/src/entitlements/model.ts` | default; no room above the limit, so soft mail needs its own                            |
| `mail.bulk_per_minute`     | 120       | `packages/core/src/entitlements/model.ts` | default; newsletter messages a tenant starts per minute                                 |
| `mail.bulk_per_day`        | 0         | `packages/core/src/entitlements/model.ts` | default; newsletters per 24 hours from the site's own domain; 0 leaves it to the mailer |
| `media.storage_max_bytes`  | 50 GiB    | `packages/core/src/entitlements/model.ts` | default; originals, every variant and the audio of videos                               |
| `video.storage_max_bytes`  | 10 GiB    | `packages/core/src/entitlements/model.ts` | default; originals and playback versions at the video provider                          |
| `video.stored_max_minutes` | 120       | `packages/core/src/entitlements/model.ts` | default; minutes of video kept                                                          |
| `operators.max`            | 50        | `packages/core/src/entitlements/model.ts` | default; members plus pending invitations                                               |
| `TRAFFIC_SIGNAL_BYTES`     | 1 TB      | `packages/core/src/entitlements/ports.ts` | sound and video in one month from which the hoster hears once                           |
| `TRAFFIC_FLUSH_MS`         | 60 s      | `packages/api/src/traffic.ts`             | how often the web process writes the sound it counted                                   |
| `custom_domains.max`       | 20        | `packages/core/src/entitlements/model.ts` | default                                                                                 |
| `ai.monthly_max`           | 2 000     | `packages/core/src/entitlements/model.ts` | default; proposals per calendar month                                                   |
| `ai.pending_max`           | 3         | `packages/core/src/entitlements/model.ts` | default; proposals pending in the last ten minutes                                      |
| `ai.operator_hourly_max`   | 30        | `packages/core/src/entitlements/model.ts` | default; one operator's proposals in the last hour                                      |
| `SITE_CACHE_TTL_MS`        | 30 s      | `packages/db/src/hostnames.ts`            | how stale the public site's entitlements and status can be                              |
| `SITE_CACHE_MAX`           | 10 000    | `packages/db/src/hostnames.ts`            | hostnames in that cache, oldest out                                                     |
| `SUSPENDED_RETRY_MS`       | 24 h      | `packages/core/src/content/service.ts`    | when a scheduled publication of a suspended tenant looks again                          |

# Platform API

How a hoster creates tenants and sets what each may use (ADR 015 rule 4, PR #12). The hosted service's billing system (for Bureau Bolster: the client portal) calls it; a self-hoster uses the same functions through the `mycel` CLI and never needs the API. Prices, tier names and presets are the hoster's business and never appear in this repository.

These routes are **not** use cases: they run under no tenant (ADR 002 rule 4), so they are not in the registry, not MCP tools and not in `/openapi.json`. They run as the `mycel_platform` role, entered from the authentication login; the API never holds the schema owner's credentials (ADR 011 rule 1). That role may read and insert tenants, update their entitlements and status, read and insert platform hostnames, and, for the two operations of ADR 035 below, read and delete operator accounts, read memberships and keys across tenants and change them only inside one tenant's context (migration 0054), and write and remove a tenant's connection to the visit counter without reading its key back (migration 0120), and nothing else. The functions behind them are `packages/db/src/platform.ts`; the `mycel` CLI enters the same role from the operator connection.

## Enabling it

| Variable                   | Meaning                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PLATFORM_API_TOKEN`       | Bearer token, at least 32 characters. Unset: `/platform/*` does not exist (404). Needs nothing but `AUTH_DATABASE_URL`: the routes run as `mycel_platform`, entered from the authentication login (ADR 011 rule 1). |
| `INVITATIONS_AWAIT_HOSTER` | `1`: an invitation from a site's admin sends no mail until the hoster lets it go ([Invitations that wait](#invitations-that-wait-for-the-hoster)). Default `0`.                                                     |
| `PLATFORM_CREDIT_URL`      | Where the "Runs on Dreamkit CMS" footer credit links (ADR 015 rule 5). Default `https://dreamkit.eu`.                                                                                                               |
| `ADMIN_MANUAL_URL`         | Your manual for people who work in the admin, as one address with `{topic}` in it ([starter.md](starter.md#first-steps)). Unset: the admin links to no manual.                                                      |
| `ADMIN_DREAMKIT_MENU`      | `1`: the head of the admin's menu opens the services of Dreamkit (portal, docs, support and this one). For Dreamkit's own installations. Default `0`: that head is a link to the list of sites.                     |

The token is compared in constant time. It grants everything this page describes for every tenant, so it lives in the hoster's secret store and nowhere else, and the routes should not be reachable from the public internet ([`docker/caddy/Caddyfile`](../../docker/caddy/Caddyfile) answers 404 for `/platform/*` on the API host; a portal calls it over a private network).

## Routes

Every request carries `Authorization: Bearer <PLATFORM_API_TOKEN>`; without it, or with a wrong one, the answer is `401` Problem Details. Errors are Problem Details (`urn:mycel:problem:<code>`) like the tenant API.

| Method and path                                           | Body                                                                  | Answer                                                                                         |
| --------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `POST /platform/tenants`                                  | `{ slug, name, locales, defaultLocale?, entitlements?, visibility? }` | `201` tenant; `409` on a collision                                                             |
| `GET /platform/tenants`                                   |                                                                       | `{ tenants: [tenant] }`                                                                        |
| `GET /platform/tenants/:id`                               |                                                                       | tenant with its `adminUrl` and `starter`, or `404`                                             |
| `GET /platform/tenants/:id/usage`                         |                                                                       | usage, or `404`                                                                                |
| `GET /platform/tenants/:id/invitations`                   |                                                                       | `{ invitations: [{ operatorId, email, invitedAt }] }`, or `404`                                |
| `GET /platform/tenants/:id/members`                       |                                                                       | `{ members: [{ operatorId, email, invitationOpen }] }`, or `404`                               |
| `POST /platform/tenants/:id/invitations/:operatorId/send` |                                                                       | the invitation; `409` when it was used or a mail went today, `403` for a suspended site, `404` |
| `POST /platform/tenants/:id/starter`                      | the organisation's answers ([below](#filling-a-new-site))             | `202` starter; `409` for a site with content of its own, `403` for a suspended site, `404`     |
| `POST /platform/tenants/:id/keys`                         | `{ name, expiresInMinutes? }`                                         | `201` the key with its token; `403` for a suspended site, `404`                                |
| `DELETE /platform/tenants/:id/keys/:keyId`                |                                                                       | `{ id }`; `404` for a key the hoster did not issue                                             |
| `PUT /platform/tenants/:id/entitlements`                  | the full document (any subset of the keys below)                      | tenant, `400` on an unknown key                                                                |
| `PUT /platform/tenants/:id/status`                        | `{ status: "active" \| "suspended" }`                                 | tenant                                                                                         |
| `GET /platform/operators/sites?issuer=…&subject=…`        |                                                                       | `{ sites: [{ tenantId, slug, name, status, adminUrl }] }`; `400` without either parameter      |
| `POST /platform/operators/:id/erase`                      |                                                                       | erasure result; `404` for an id nobody knows                                                   |
| `POST /platform/tenants/:id/admin`                        | `{ email }`                                                           | restore result; `409` when the site has an admin, `404` for an unknown tenant                  |
| `POST /platform/tenants/:id/delete`                       | `{ eraseOperators? }`                                                 | `202` removal; `409` for a site that is active or has gifts that run, `404`                    |
| `PUT /platform/tenants/:id/visits`                        | `{ site, key }`                                                       | `{ connection: { site, connectedAt } }`; `400` for a name that is not the site's own, `404`    |
| `GET /platform/tenants/:id/visits`                        |                                                                       | `{ connection }`, null without one; `404`                                                      |
| `DELETE /platform/tenants/:id/visits`                     |                                                                       | `{ connection: null }`; `404`                                                                  |
| `GET /platform/removals`                                  |                                                                       | `{ removals: [removal] }`, newest first                                                        |
| `POST /platform/removals/:id/revoke`                      |                                                                       | removal; `404` when no removal is in force for that tenant id                                  |

A **tenant** in an answer:

```json
{
  "id": "0190…",
  "slug": "example",
  "name": "Example",
  "defaultLocale": "nl",
  "locales": ["nl", "en"],
  "status": "active",
  "visibility": "public",
  "primaryHostname": "example.mycel.site",
  "storedEntitlements": { "remove_branding": false, "supporters.max": 250 },
  "entitlements": { "mailing.enabled": true, "…": "…", "supporters.max": 250 }
}
```

`GET /platform/tenants/:id` adds two fields that the list and the answer to a change leave out: `starter` ([below](#filling-a-new-site)) and `adminUrl`, the canonical address of the site's admin (`https://admin.example.eu/admin/example`). `adminUrl` is there from the moment the site is made, whether or not it has examples: use it to welcome the administrator of a site that starts empty, where `starter` is null and there are no `links`. Somebody who is not logged in gets the login first; an invited administrator whose verified address is the invited one is let in by that first login. It is the same address as in [Which sites belong to a login](#which-sites-belong-to-a-login), and like there: use it as it comes.

`visibility` is the site's own setting, `public` or `closed` (ADR 047). Creation takes the first value, `public` when left out; after that only the site's administrator changes it. What the hoster decides is the entitlement `public_site`: with it off, visitors get the fixed page of a closed site and "make public" is refused.

`storedEntitlements` is exactly what the hoster last sent; `entitlements` is that document merged over the defaults, which is what the tenant gets. `PUT …/entitlements` replaces the stored document: send the whole thing, not a patch.

**Usage** is what `tenant.usage.get` answers the site's own admin, read in the site's own transaction, so a site and its host never see two numbers ([entitlements.md](entitlements.md#usage)): `{ used, max }` per limit, for `supporters` and `mail` also `soft` and `over` (how far past `max`; zero under it) and for `mail` the `ceiling` (null while hard), the bytes of sound and video sent this month, where the administrators stand (`admins`), and `status`. It is the one place a hoster reads how a site stands against its limits.

```json
{
  "supporters": { "used": 212, "max": 250 },
  "mail": { "usedThisMonth": 940, "max": 5000 },
  "storage": { "usedBytes": 73400320, "maxBytes": 5368709120 },
  "video": { "usedBytes": 2147483648, "maxBytes": 42949672960 },
  "traffic": { "audioBytesThisMonth": 1288490188, "videoBytesThisMonth": 64424509440 },
  "operators": { "used": 3, "max": 5 },
  "customDomains": { "used": 1, "max": 1 },
  "admins": { "invitationOpen": false, "lastLoginAt": "2026-12-28T09:14:03.000Z" },
  "status": "active"
}
```

`admins` says whether the person the hoster made administrator has come in. `invitationOpen` is true while a member with `tenant:admin` has not logged in since that membership was made; `lastLoginAt` is the latest login of an administrator who has, or `null`. It answers "did they get in" after `POST /platform/tenants/:id/admin` with a yes or no and a time, never an address or a name; who the members are is a route of its own ([Who has access](#who-has-access-to-a-site)). An operator's login is recorded for the installation, not per site, so the time is their last login anywhere, counted only once it is later than their membership of this site.

`POST /platform/tenants` refuses an existing slug, a slug whose platform hostname (`<slug>.<PLATFORM_DOMAIN>`) is the host of `PUBLIC_BASE_URL` or a development host, and a slug whose platform hostname some tenant already holds. It creates the platform hostname, verified and primary, in the same transaction.

Every mutation writes one row to the tenant's audit log in the same transaction (`docs/reference/audit.md`): actor kind `platform`, actor id the first eight hex characters of the SHA-256 of the token (the `mycel` CLI writes `cli`), operation `platform.tenant.create`, `platform.set_entitlements`, `platform.set_status`, `platform.starter.request`, `platform.operator.erase` (one row per affected site), `platform.visits.connect`, `platform.visits.disconnect`, `platform.key.issue`, `platform.key.revoke` or `platform.tenant.admin_restore`. A refused mutation writes nothing. The server log keeps one operational line per mutation as well.

## Filling a new site

A new site can start with examples: a small, finished campaign about the organisation's topic ([starter.md](starter.md)). `POST /platform/tenants/:id/starter` asks for them, with what the organisation told the hoster as the body. The fields are those of [starter.md § Asking](starter.md#asking), and every one may be left out; `name` and `locale` are then the site's own.

```json
{ "topic": "nature_climate", "organisation": "residents", "goals": ["petition", "news"] }
```

It answers `202` at once with the site's **starter**; the worker makes the examples. `GET /platform/tenants/:id` gives the same object as `starter`, null for a site that did not come filled. The list of tenants and the answer to a change leave it out.

```json
{
  "pack": "campaign",
  "state": "placed",
  "links": {
    "site": "https://wilg.example.eu/_pass",
    "petition": "https://admin.example.eu/admin/wilg/content/0190…",
    "news": "https://admin.example.eu/admin/wilg/content/0190…",
    "branding": "https://admin.example.eu/admin/wilg/site?section=brand",
    "team": "https://admin.example.eu/admin/wilg/leden"
  },
  "steps": {
    "view": "2027-01-05T09:12:44.000Z",
    "branding": null,
    "petition": null,
    "signature": null,
    "team": null,
    "examples": null
  },
  "touched_at": null
}
```

**Filled by your own software.** A site whose first page was placed with [a key you issued](#a-key-for-one-site) gives this object too, without having asked: `pack` is `hoster` and `state` is `placed` from that first page on, so whether your software is done is for your software to say. `petition` in `links` is then the first petition and `news` the oldest article nobody saved yet. Asking for the examples on such a site is refused with `409` ([starter.md](starter.md#a-site-a-hosters-software-filled)).

**How far.** `state` is `queued` until the worker is done, then `placed`, or `failed` after three runs that did not finish. Read it every few seconds; how long it takes is in [starter.md](starter.md#how-it-is-placed). Asking again changes nothing while the site waits or once it is filled, and tries again after `failed`.

**Where to.** `links` are there from `placed` on, whole addresses for the mail that welcomes somebody; use them as they come. `site` is the site itself, and lets a member of the team in while it is closed, after the login. `petition` and `news` open the example petition and an example article in the editor; each is found by its address, so it is left out when it was never asked for, was removed or moved to another address. `branding` is where the logo goes in; the colours are the entry above it in the same menu. `team` is the team screen.

**Which first steps.** `steps` is there from `placed` on too: each of the [first steps](starter.md#first-steps) this site has, with when it was first found done, or null. A step the site does not have is left out, such as `petition` on a site without one. Reading the answer finds a step done just as the dashboard does, so what you read once a day is right to the day, and what was done stays done. It says when, never who.

**Whether somebody began.** `touched_at` is when a person, or a key somebody made, first changed the site: its pages, menu, look, forms, campaigns or files. A login, an invitation, a signature, the examples themselves and whatever a key you issued does do not count. It is a time and nothing else, never who or what. It comes from the site's audit log and reaches back as far as that is kept (`AUDIT_RETENTION_DAYS`), so keep the first answer that is not null.

Refused with `409` for a site that has a page, an article or a form of its own, with `403` for a suspended site and with `400`, naming the field, for an answer that does not fit. A closed site is filled and stays closed. Both routes work in the site's own transaction, like the usage: the platform role has no right on the starter or on anything a site holds (ADR 011). The request that puts a site in the queue is audited in the site's log; what the organisation answered is in no audit row and no log line.

## A key for one site

Software of the hoster that fills or changes one site gets a key of that site, never the platform token ([ADR 002](../adr/002-single-postgres-rls-tenancy.md) rule 7). `POST /platform/tenants/:id/keys` issues one:

```json
{ "name": "Site builder", "expiresInMinutes": 120 }
```

`name` is what the site's administrator reads in the list of keys. `expiresInMinutes` is between 5 and 1440 and 60 when left out. The answer is the only one that holds the token:

```json
{
  "id": "0190…",
  "token": "mycel_…",
  "prefix": "mycel_AbCdEf",
  "capabilities": [
    "content:read",
    "content:write",
    "content:publish",
    "forms:write",
    "media:read",
    "media:write"
  ],
  "expiresAt": "2027-01-05T11:12:44.000Z"
}
```

It is an ordinary key for the tenant API: `Authorization: Bearer <token>` on `/v1/*`. The capabilities are always these six, so it reads no supporter and no submission, sends no newsletter and manages nothing, and it cannot open a closed site. `forms:write` is there to give a petition its form (`campaign.create`). It also lets the key hand in a form, like any key with that right: without the spam defence a visitor meets, and with the confirmation mail that form sends. It is also the only caller of `site.font.upload` and `site.font.delete`, which place and remove the site's own font ([fonts.md](fonts.md#a-sites-own-font-my-302)): those two ask for a key issued here, beside `content:write`, and refuse the site's administrator and every key the site made itself. It stops at `expiresAt` and cannot be extended; issue another one for a longer job. It works on a closed site and on one whose `api_keys` entitlement is off.

`DELETE /platform/tenants/:id/keys/:keyId` ends it sooner; do that when the job is done. It may be repeated, and it finds only keys issued here: a key an administrator made is the site's own. The site's administrator sees the key under API access and can revoke it too.

## Erasing an operator and restoring an admin

ADR 035. An operator account belongs to the installation, not to a site, so only the installation erases it: a person asks the maintainer, who runs the operation with the **operator id**; nothing derives an operator from an address, a name or an identity-provider subject. `POST /platform/operators/:id/erase` (or `mycel operators erase <id>`) removes, in one transaction, the account row (address, name, issuer and subject, a pending invitation included, and the preferences), every membership of that id and every API key it made on every site, and appends the id to the installation register `operator_erasures` (an id and a time, never an address). The answer lists per site whether a membership went, how many keys were revoked, how many archives expired, and `withoutAdmin` when no member holds `tenant:admin` any more; `changed: false` with `alreadyRegistered: true` means a repeated request found nothing left. Ids in revisions, plans, audit rows and keys stay; every screen shows them as a former team member. Names in free text (prose, key labels, connection purposes) are not found from an id, and the answer says so. Each affected site gets one audit row `platform.operator.erase` with effect `erase` and the operator id as subject; the number of revoked keys is in the hashed input and the revoked keys stay listed on the site. A live session of the erased operator reaches no site at once, and the admin clears its cookie on the next request. A later login with the same identity-provider account gets no account: it is a login nobody invited ([operators.md](operators.md#login-and-the-session)).

`POST /platform/tenants/:id/admin` with `{ "email": … }` (or `mycel tenants admin-restore <slug> <e-mail>`) repairs a site without an admin: only while no member holds `tenant:admin`, checked under the site's membership lock, it gives that address `tenant:admin` through the same path as `tenant.member.invite` (a member with that address gets the capability added; otherwise a pending invitation, within `operators.max`), audited as `platform.tenant.admin_restore`. On a site that has an admin it is refused with `409`: it is no way to add an admin beside existing ones.

## Who has access to a site

`GET /platform/tenants/:id/members` lists everyone with a membership of the site, whatever they may do there, oldest first. It exists for one purpose: a hoster who wants everyone with access to log in with a second step before the site may do more, for instance before it takes donations, turns that step on per person at the identity provider, by address.

```json
{
  "members": [
    { "operatorId": "0190…", "email": "admin@example.org", "invitationOpen": false },
    { "operatorId": "0190…", "email": "colleague@example.org", "invitationOpen": true }
  ]
}
```

`invitationOpen` is true while the person has not logged in since they were invited. Such a person may have no account at the identity provider yet, so an unknown address there is no reason to stop; someone who is new to this site and works on another one has an account and is listed as open too. `false` means they have logged in.

The answer holds no name, no capability and no login time, and the address is in no log line; do not store or log the list, read it again when it is needed. It is read in the site's own transaction, like the usage, so the platform role has no grant on members, and another site's members are never in it. A suspended site answers too. API keys are not in the list: a key belongs to the site, not to a person who logs in. The list is of the moment: a member invited after it was read is not in it.

## Which sites belong to a login

`GET /platform/operators/sites?issuer=…&subject=…` answers the opposite question of the members: the sites whose admin this person may open, by slug, for a hoster whose own portal shows a link to each.

```json
{
  "sites": [
    {
      "tenantId": "0190…",
      "slug": "example",
      "name": "Example",
      "status": "active",
      "adminUrl": "https://admin.example.eu/admin/example"
    }
  ]
}
```

**Who.** `issuer` and `subject` are the `iss` and `sub` of an ID token the caller validated itself, URL-encoded and otherwise unchanged; Mycel compares them exactly with what the same provider sent at the login here. The caller answers for that check: never pass a subject that came from a browser. There is no lookup by address, because an address can change hands.

**Where.** `adminUrl` is the canonical address of the site's admin, on the installation's own origin (`PUBLIC_BASE_URL`) and never on the site's hostname. Use it as it comes; do not build it from the slug.

**When a site is in the list:**

| Situation                                                            | Answer                                                                                                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Member of the site, whatever they may do there                       | listed                                                                                                         |
| Never logged in to Mycel, member of nothing, or an erased account    | `200` with an empty list; the three look alike                                                                 |
| Invited, but never logged in to Mycel                                | not listed until the first login, which ties the invitation to the identity; `invitationOpen` above shows them |
| Membership taken away                                                | gone from the next answer                                                                                      |
| Suspended site                                                       | listed with `status: "suspended"`; its admin still opens, to read and to export                                |
| Removed site                                                         | gone once the removal is carried out; until then suspended                                                     |
| Site that asks for a second login step (`single_step_login` `false`) | listed; its admin asks for that step                                                                           |

**When Mycel does not answer.** Only a `200` says anything about access. On a timeout, a `5xx`, a `401` or a `404` (a server without the token or from before this route) the caller does not know: leave the links out or say they are unavailable, and do not tell the person they have no sites. Ask when the menu is shown and do not store the answer.

The list grants nothing. The admin reads the membership on every request, so a link that is out of date ends in a refusal. The subject is in no log line of Mycel; it is in the query, so keep it out of the log of a proxy in between. The read runs as `mycel_auth`, the role that resolves a login's memberships (ADR 011 rule 1), and gives the platform role no new grant.

## Invitations that wait for the hoster

For a hoster whose identity provider has no self-registration: the button in Mycel's invitation mail only works once the hoster has made the person's account. With `INVITATIONS_AWAIT_HOSTER=1` on every process, an invitation a site's administrator makes (`tenant.member.invite`) gives the address its membership as always and sends no mail; `tenant.invitation.resend` sends none either. Both answer `mail: "held"` (`"sent"` otherwise), and the team screen says the person gets a mail to log in within one working day and does not offer "Send again". It is a setting of the installation, not an entitlement: it follows from how accounts are made, which is the same for every site. An invitation by the system (setup, the command line) is the hoster's own act and is never held; `POST /platform/tenants/:id/admin` never sent a mail.

`GET /platform/tenants/:id/invitations` lists the members of the site who have not logged in since they were invited, oldest first: the operator id, the address and the time of the invitation, nothing else. It is read in the site's own transaction, like the usage, so the platform role has no grant on members. The hoster makes the account from it; a new account gets the provider's activation mail, and the login with that verified address claims the invitation.

`POST /platform/tenants/:id/invitations/:operatorId/send` sends Mycel's invitation mail for one of them, for the person who had an account already and so gets no activation mail. It is the mail of "Send again", without an inviter's name, under the same limit of one per address per day: a repeated call answers `409` and sends nothing. Refused with `409` too once the person has logged in, and with `403` for a suspended site. Audited in the site's log as `platform.invitation.send`, with the operator id as subject; the address is in no log line. Both routes work without the setting as well; then the first mail went with the invitation.

## Removing a site

ADR 015 rule 8. A site is removed in two steps by two parties, so that no front ever holds a role that deletes (ADR 011): the platform API or the command line **registers** the removal, and the worker or the command line **carries it out**.

**Asking.** `POST /platform/tenants/:id/delete` registers a removal and answers `202` with the register row:

```json
{
  "tenantId": "018f…",
  "slug": "demo",
  "requestedAt": "2026-12-28T10:00:00.000Z",
  "requestedBy": "a1b2c3d4",
  "eraseOperators": false,
  "appliedAt": null,
  "revokedAt": null
}
```

It is refused with `409` for a site that is not suspended (suspend first: a wrong id then never costs a living site) and for a site with a recurring gift or membership that has not ended. Mycel charges mandates itself, so those gifts would stop without a word to their givers; the site's administrator cancels them on the site, which tells the giver, and a suspended site is switched on for that and suspended again. `eraseOperators: true` also erases, as `POST /platform/operators/:id/erase` does, every operator account this removal leaves without a membership or an active key on any site; without it accounts stay, because an account is a person's and not a site's.

**Removing.** The worker's hourly job `tenants.remove` carries out every registration in force; `mycel tenants delete <slug> [--erase-operators]` registers and removes at once. In order: the mail provider is told to forget the site's sending domain; one transaction as `mycel_removal` deletes every row that carries the tenant's id, table by table with children first, and the tenant row last; then every file under `tenants/<id>/` and `exports/<id>/` goes from the store; then the register row gets `appliedAt`. A run that is cut short is finished by the next one. The site is gone when `GET /platform/tenants/:id` answers `404`.

What a removal does not reach:

- **The video library.** A site's videos live in a library at the video provider that the hoster bound to that site (`BUNNY_VIDEO_LIBRARIES`, ADR 039). Delete the library there and take its binding out of the configuration. The run logs how many videos the site had (`videosLeft`), and `mycel tenants delete` prints it.
- **Backups.** The site is in the installation's snapshots until their rotation drops it.
- **A site that was switched on again** after it was registered. The run leaves it alone and logs a warning every hour; suspend it again or revoke the registration.

**The register** (`tenant_removals`, `GET /platform/removals`, `mycel tenants removals`) keeps one row per removed site: its id and slug, when, and which platform actor asked (a token fingerprint, `cli`). No person is in it. It is the lasting record of a removal, because the audit log of a removed site goes with the site; the audit rows `platform.tenant.remove` and `platform.tenant.remove.revoke` carry no tenant and name the site as their subject. The slug stays taken for ninety days after the request: `POST /platform/tenants` and `mycel tenants create` answer a conflict until then. An archive with the id of a removed site is refused by `mycel import`.

**Revoking.** `POST /platform/removals/:id/revoke` (`mycel tenants removals revoke <slug>`) withdraws a registration: before the worker ran, the site simply stays; after it, the slug and the id are free again, so the site can be brought back from an archive or a backup without being removed at the next run. Revoking brings nothing back by itself.

**After a restore.** A registered site that exists is removed whenever a run finds it, also when a restore brought it back in whatever state the snapshot had. A snapshot from before the removal holds a register that does not know it, so the register travels with the erasure registers in the 15-minute backup. The restore loads the newest one and `mycel tenants removals apply` then carries it out as the worker would, before the sites open ([`../self-hosting.md`](../self-hosting.md#restore), step 4). Per site the newest state wins: a revoked removal leaves the restored site alone.

## The visits of a site

A site's administrator reads its visits in Mycel (`analytics.visit.get`, [analytics.md](analytics.md#reading-visits-back)) once the hoster connected the site to the counter. `PUT /platform/tenants/:id/visits` takes the name of the site in Plausible and a key that reads it. The site also counts under that name, once its administrator switched measurement on: without a connection nothing is counted. Three things are the hoster's to get right, because Mycel cannot see them:

- **One Plausible team per site.** A key reads every site in its team, so a team with two sites would let one key read both.
- **A read-only key.** Mycel holds no credential that can change anything in Plausible.
- **The name.** It must be a hostname of the site, its platform address or a verified domain, and Mycel refuses another; it must also be spelled as Plausible has it, or every read answers "not available".

The key is stored encrypted and bound to this tenant and this name, and is in no answer, audit row, log line or export. Another `PUT` replaces both, which is how a key is rotated. `DELETE` forgets them and stops the counting; the site in Plausible and its statistics stay until you delete them there, also after the tenant is removed.

## Stuck work

Since PR #20 (migration 0016) the hoster sees what is stuck on every site: jobs that used up their attempts, outbox events that failed ten passes without reaching every subscriber, and mail intents whose outcome is unknown, that the provider refuses for now or that were given up (`docs/reference/mail.md`). These routes run as `mycel_ops`, a role of its own entered from the same authentication login, whose grants are on columns: a job's `payload` and an event's `props` and `actor` cannot be read by it, whatever the query. It may change a stuck row only, and only into a retry or a close (its update policies); reading is every row's metadata, because Postgres checks the new row of an update against the select policies too and a recovered row is no longer stuck (migration 0016 says why that is the smaller risk). The functions are `packages/db/src/infra/recovery.ts`.

| Method and path                       | Query                            | Answer                                                                                                                  |
| ------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /platform/ops/summary`           |                                  | `{ tenants: [{ tenantId, slug, name, status, exhaustedJobs, deadEvents, unknownMail, refusedMail, abandonedMail }] }`   |
| `GET /platform/ops/jobs`              | `tenantId?`, `cursor?`, `limit?` | `{ items: [{ id, tenantId, type, key, runAt, attempts, maxAttempts, lastError, createdAt }], nextCursor }`              |
| `GET /platform/ops/outbox`            | `tenantId?`, `cursor?`, `limit?` | `{ items: [{ id, tenantId, type, occurredAt, attempts, deliveredTo, lastError, availableAt }], nextCursor }`            |
| `GET /platform/ops/mail`              | `tenantId?`, `cursor?`, `limit?` | `{ items: [{ tenantId, key, subscriber, eventId, state, attempts, attemptedAt, abandonedAt, lastError }], nextCursor }` |
| `POST /platform/ops/jobs/:id/retry`   |                                  | `{ id }`; the job's attempts start again from zero, due now, `lastError` kept until the next run                        |
| `POST /platform/ops/jobs/:id/close`   |                                  | `{ id }`; the job is done without running, `lastError` kept; its key is free again                                      |
| `POST /platform/ops/outbox/:id/retry` |                                  | `{ id }`; the event's passes start again, due now; subscribers in `deliveredTo` do not run again                        |

The summary lists only tenants with something stuck, plus one row with `tenantId: null` for platform jobs. Pages are oldest first (jobs and events by id, mail by key); `limit` defaults to 50, at most 200; `nextCursor` is null on the last page. Every `lastError` is scrubbed again on the way out (`scrubText`). The lag figures stay on the worker's `/metrics` (`observability.md`).

The three recoveries follow the rules of the tenant's own (`ops.job.retry`, `ops.job.close`): only a job that used up its attempts and whose lease is free, only an event that failed every pass. Anything else is `409 conflict` (attempts left, running right now, already done) and an unknown id `404`. Each recovery writes one audit row in the same transaction, in the row's tenant's log (`tenant_id` null for a platform job): actor kind `platform`, operation `platform.ops.job.retry`, `platform.ops.job.close` or `platform.ops.outbox.retry`, subject the row's id. A refused recovery writes nothing. There is no route by which support acts as a tenant's administrator: the hoster recovers as the platform and is logged as such. Mail intents have no recovery route here (an intent is never closed by hand; its `mail.reconcile` job is retried, and a site's administrators offer given-up mail again with `ops.mail.retry`).

A site's own administrators see their stuck jobs and mail on `/admin/<slug>/status` and recover a job or given-up mail there (use cases `ops.status.get`, `ops.job.retry`, `ops.job.close`, `ops.mail.retry`, capability `tenant:admin`, audited like every command); dead outbox events are the hoster's only.

## The entitlements document

Flat keys, the names of ADR 015 rule 2. Missing keys get the default; an empty document means everything with these limits.

| Key                        | Kind              | Default       | Enforced in                                                                                               |
| -------------------------- | ----------------- | ------------- | --------------------------------------------------------------------------------------------------------- |
| `mailing.enabled`          | switch            | `true`        | planned (`scripts/gates/entitlements-enforced.test.mjs`)                                                  |
| `donations.enabled`        | switch            | `true`        | `donation.create`                                                                                         |
| `custom_domain`            | switch            | `true`        | `tenant.hostname.add`                                                                                     |
| `api_keys`                 | switch            | `true`        | `tenant.key.create`                                                                                       |
| `remove_branding`          | switch            | `false`       | the public layout: `false` shows the credit                                                               |
| `public_site`              | switch            | `true`        | `tenant.visibility.update` and the gate of a closed site                                                  |
| `single_step_login`        | switch            | `true`        | `operatorAccess`: every admin request of an operator                                                      |
| `blocks`                   | `{ type: false }` | `{}` (all on) | (per block type when a tree is saved)                                                                     |
| `supporters.max`           | limit             | 1 000 000     | `form.submit`, for a new address only                                                                     |
| `mail.monthly_max`         | limit             | 1 000 000     | form mail and `mailing.edition.send`                                                                      |
| `mail.monthly_ceiling`     | limit             | 0             | the same two, where a soft `mail.monthly_max` refuses                                                     |
| `soft_limits`              | list of limits    | `[]` (none)   | `enforcedLimit`: `supporters.max`, `mail.monthly_max`                                                     |
| `mail.bulk_per_minute`     | limit             | 120           | `mailing.edition.deliver`: newsletter throughput                                                          |
| `mail.bulk_per_day`        | limit             | 0             | `mailing.edition.deliver`: newsletters per 24 hours from the site's own domain; 0 leaves it to the mailer |
| `media.storage_max_bytes`  | limit             | 50 GiB        | `media.upload` (original plus every variant)                                                              |
| `video.storage_max_bytes`  | limit             | 10 GiB        | `media.video.create` (originals and playback versions)                                                    |
| `video.stored_max_minutes` | limit             | 120           | `media.video.create` (minutes of video kept)                                                              |
| `operators.max`            | limit             | 50            | `tenant.member.invite` (members plus pending invitations)                                                 |
| `custom_domains.max`       | limit             | 20            | `tenant.hostname.add`                                                                                     |
| `ai.assist`                | switch            | `true`        | `assist.alt.suggest`, `assist.translation.suggest`                                                        |
| `ai.monthly_max`           | limit             | 2 000         | the same two, proposals this calendar month                                                               |
| `ai.pending_max`           | limit             | 3             | the same two, proposals pending in the last ten minutes                                                   |
| `ai.operator_hourly_max`   | limit             | 30            | the same two, one operator's proposals in the last hour                                                   |

A refused action is `403` with `urn:mycel:problem:limit_exceeded` and an issue naming the key (`entitlements.limit.supporters.max`, `entitlements.feature-off`); the admin and the public pages turn that into "ask your host", never a price. Only growth is blocked: what a tenant already has stays published (ADR 015 rule 7).

**A second login step** (ADR 015 rule 10, [operators.md](operators.md#a-second-login-step)): `"single_step_login": false` refuses an operator who logged in with one step, from the next request and also in a session that was already running. Make sure the login service asks every member for a second step first: `GET /platform/tenants/:id/members` lists them. A server from before 2026-12-29 answers `400` to a document with this key.

**A soft limit** (ADR 015 rule 9, [entitlements.md](entitlements.md#hard-and-soft)) refuses nothing at `max`. `soft_limits` takes `supporters.max` and `mail.monthly_max` and nothing else. A document that softens mail must also set `mail.monthly_ceiling`, at or above `mail.monthly_max`; without it, or with a ceiling and no soft mail, the answer is `400` with an issue on `mail.monthly_ceiling`. For a site that pays by size and one that is on trial:

```json
{ "supporters.max": 5000, "mail.monthly_max": 20000, "soft_limits": ["supporters.max", "mail.monthly_max"], "mail.monthly_ceiling": 40000 }
{ "supporters.max": 250, "mail.monthly_max": 1000 }
```

The numbers are examples; what a tier holds is the hoster's (ADR 015 rule 3).

**Status** is not an entitlement. A `suspended` tenant answers every command with `403 urn:mycel:problem:suspended`, except the two data-subject rights, export and `supporter.erase` (ADR 015 rule 7 as amended); queries keep working, so the public site stays readable and the admin stays open.

When a change shows: the API and the admin read entitlements and status with the credential on every request, so at once; the public site reads them with the hostname, cached for thirty seconds per hostname.

## The CLI

```sh
mycel tenants list
mycel tenants create <slug> <name> nl,en [--closed]
mycel entitlements set <slug> '{"supporters.max": 250}'
mycel status set <slug> suspended
mycel operators erase <operator-id>
mycel tenants admin-restore <slug> <e-mail>
mycel tenants starter <slug> --file <input.json>
mycel tenants delete <slug> [--erase-operators]
mycel tenants removals
mycel tenants removals apply
mycel tenants removals revoke <slug>
mycel visits connect <slug> <site in the counter> < key
mycel visits show <slug>
mycel visits disconnect <slug>
mycel ops summary
mycel ops list jobs|outbox|mail [<slug>]
mycel ops retry jobs|outbox <id>
mycel ops close jobs <id>
```

`mycel` is `packages/api/src/runtime/cli.ts`. In the production stack it runs in the worker service, the one with `DATABASE_URL` (the operator role): `docker compose run --rm worker mycel tenants list`. From a checkout it reads `.env`: `npm run mycel -- tenants list`, or under its old name `npm run platform -- tenants list`. `mycel visits connect` reads the key from standard input, never from the command line, which other processes can see: `docker compose run --rm -T worker mycel visits connect <slug> <site>`. `mycel setup` adds a tenant with its first operator and a custom domain in one idempotent run ([`docs/self-hosting.md`](../self-hosting.md)). `mycel tenants starter` fills an empty site with examples ([starter.md](starter.md)).

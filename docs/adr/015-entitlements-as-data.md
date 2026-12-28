# ADR 015 - One codebase, no editions: features and limits are tenant entitlements

- **Status**: accepted
- **Date**: 2026-10-21
- **Builds on**: ADR 006 (open core boundary is the repository boundary)
- **Rule 7 amended**: 2026-11-10 (brief #169 C). A suspended tenant also accepts erasure requests (`supporter.erase`, effect `erase`): an erasure is owed to the person whose data it is, not a service to the tenant, and it publishes, sends and grows nothing. The worker applies registered erasures whatever the tenant's status. The original wording is retained below.
- **Rule 7 amended again**: 2026-12-28. The last sentence of rule 7 (deleting a tenant) is worked out in rule 8 below, which replaces it; the original wording is retained in rule 7.
- **Amended**: 2026-10-21 by ADR 017 (`sites.max` removed) and rule 7 below (over-limit, suspension and leaving); 2026-10-22 by PR #12 (`custom_domains.max` added to rule 2); 2026-10-22 by PR #12 (rule 4: the platform role); 2026-12-28 by [ADR 047](047-closed-site.md) (`public_site` added to rule 2, and rule 7 has one exception: switching that right off closes an open site to visitors)

## Context

Adoption of an open-source platform comes from people being able to run it and from a hosted offer with a low entry. Both invite the same mistake: an "enterprise" edition, a feature matrix in code, or `if (plan === 'pro')` scattered through services. ADR 006 already says the public repository is the whole product. What is missing is how a hosted free tier, a paid tier and a bespoke block (ADR 013) can differ per tenant without touching that rule.

## Decision

1. **There is one edition.** A self-hoster has every feature. Nothing in the public repository is disabled by licence key, build flag or edition.
2. **Differences per tenant are an `entitlements` document**, platform data on the tenant: feature switches (`blocks.<type>`, `mailing.enabled`, `donations.enabled`, `custom_domain`, `api_keys`, `remove_branding`, `public_site`) and limits (`supporters.max`, `mail.monthly_max`, `media.storage_max_bytes`, `operators.max`, `custom_domains.max`; the last added 2026-10-22, because a free tier without its own domain needs a count as well as the `custom_domain` switch). The schema lives in `packages/core`; the defaults grant everything with generous limits, so a self-hoster never has to think about it.
3. **Enforcement happens in `core`, once per use case**, through the `Principal` (which carries the tenant's entitlements) and an `entitled(principal, feature)` or `withinLimit(ctx, limit, current)` check. A use case that exceeds a limit fails with a typed error the fronts render as "upgrade or contact your host". Hosts, not Mycel, decide what a tier costs; prices never appear in this repository.
4. **The hosted service sets entitlements through the platform API** (`/platform/*`, as the dedicated `mycel_platform` role, ADR 011 rule 1), from its private billing system (the client portal). The open-source instance's single operator sets them with the CLI or leaves the defaults.
5. **A footer credit ("Runs on Mycel") is on by default** and is the one entitlement (`remove_branding`) the hosted free tier keeps switched off. It is a visible link, never tracking.
6. **Usage is measured, not guessed**: `tenant.usage` is a read model (supporters, mails this month, storage) that both the limit checks and the hosted billing read.

7. **Over a limit, suspended or leaving, the tenant keeps what it has.** Exceeding a limit blocks only the action that would grow it (no new supporters, no more mail this month); existing content stays published and readable, with one exception: without the right `public_site` a site is closed to visitors, while its team keeps viewing and exporting it (ADR 047 rule 9). A suspended tenant (`status: suspended`, set by the hoster) serves its public site read-only and keeps the admin open for export only. `tenant.export` (ADR 002 rule 5) is never gated by an entitlement or a suspension. Deleting a tenant first cancels its running subscriptions at the provider (ADR 005) and then removes data after a documented retention window; both steps are logged.

8. **Removing a tenant** (added 2026-12-28; replaces the last sentence of rule 7).
   1. **Only a suspended tenant is removed.** Whoever wants a site gone suspends it first, so a wrong slug never costs a living site. Removal is asked through the platform API (`POST /platform/tenants/:id/delete`) or `mycel tenants delete`; it runs under no tenant, so it is no use case and no MCP tool.
   2. **The gifts end first, and on the site.** Rule 7 said "cancels its running subscriptions at the provider". Mycel charges a mandate itself (ADR 005), so the subscription that runs is a row here, not an object at the provider, and removing it would stop someone's gift without a word. A removal is therefore refused while a recurring gift or membership of the tenant has not ended; ending them is the site's own act, which notes it in the giver's log and tells the giver. A suspended site with gifts that run is switched on for that, and suspended again.
   3. **The retention window is the hoster's suspension period.** Mycel removes when it is asked. How long a site stays suspended before that is the hoster's decision and the hoster's to document.
   4. **What goes:** every row that carries the tenant's id (content, forms and submissions, supporters and their events, the ledger, mail, the audit log, queues, hostnames, memberships, keys), the tenant row, every file under the tenant's prefixes in the store, and the registration of its sending domain at the mail provider. An operator this leaves without any site is erased as ADR 035 does it when the hoster asks (`eraseOperators`), never by default: an account is a person's, not a site's. **What stays:** the video library at the provider (ADR 039 rule 7: provider deletion is a separate effect; a library is the hoster's binding of one site, so the hoster deletes it there and takes the binding out), and the site inside the installation's backups until their rotation drops it.
   5. **One row stays in a register of the installation:** the tenant's id and slug, when, and which platform actor asked. No person is in it. It is the log rule 7 asked for, since the audit log of a removed tenant goes with the tenant; the audit rows of the request and of a revocation carry no tenant for the same reason. The slug stays taken for ninety days, so nobody takes over an address that people know, and an archive with the id of a removed tenant is not imported.
   6. **A registration can be revoked.** A site removed by mistake and brought back from a backup would otherwise be removed again. Revoking frees the slug and the id; it brings nothing back.
   7. **A front asks, the worker removes** (ADR 011 rules 1 and 2): the platform role writes the register, and the worker or the command line carries it out as `mycel_removal`, rows in one transaction and files after it. A registered site that exists is removed whenever a run finds it, which is what removes a site again after a restore. The first time it must still be suspended; a site switched on again since is left alone until it is suspended or the registration revoked.
   8. **After a restore** of a snapshot from before the removal, the register that snapshot holds does not know it. The restore procedure therefore loads the register of the newest snapshots first, as it does for the erasure registers (ADR 019 rule 8, ADR 035 rule 2), and runs `mycel tenants removals apply` before the sites open. The register travels with the erasure registers every fifteen minutes. It is not append-only as they are: the newest state of a site wins, so a revocation holds after a restore too.

## Rejected alternatives

- **Open core with a private "pro" package**: the standard commercial model, and incompatible with the claim that the public repository is the product; it also makes AGPL enforcement politically awkward.
- **Plans as an enum in code** (`free | pro | business`): forces the product to know pricing, and every new tier is a code change. Named entitlements let hosting invent tiers freely.
- **No limits at all**: a free hosted tier without caps is a spam vector and an unbounded cost; a self-hoster may simply raise the defaults.

## Consequences

- `Principal` gains `entitlements`; the composition root loads them with the tenant and caches per request.
- Each use case that creates something countable declares which limit it consumes; the registry conformance test asserts a limit check exists for those.
- The hosted free tier and paid tiers are a decision for the hoster (for Bureau Bolster: the private planning sibling and the client portal), not for this repository.
- Since 2026-12-28 (migration 0118) a tenant can be removed: `tenant_removals`, the role `mycel_removal` (ADR 011), the platform routes and `mycel tenants delete|removals`. `docs/reference/platform-api.md` § Removing a site.
- Entitlements and the usage read model were built early (PR #12) because the first hosted tenants need the caps and the branding switch.

# Architecture decision records

The contract the code is built against. Mycel, in these records and the other documents here, is the codename of Dreamkit CMS ([ADR 006](006-open-core-licensing.md)). How a decision gets here, and when one is superseded instead of edited: [ADR 000](000-adr-process.md). The status column repeats each file's `Status` line; `npm run lint:infra` fails when they differ or a file is missing from this table.

| ADR | Decision                                                                                                                                                        | Status   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 000 | [How decisions are recorded here](000-adr-process.md)                                                                                                           | accepted |
| 001 | [The domain core is framework-free; everything else is an adapter](001-framework-free-core.md)                                                                  | accepted |
| 002 | [One Postgres, `tenant_id` on every row, Row Level Security](002-single-postgres-rls-tenancy.md)                                                                | accepted |
| 003 | [A supporter is an e-mail-centric identity plus an append-only event log](003-supporter-identity-and-event-log.md)                                              | accepted |
| 004 | [Content is a tree of schematised blocks; client differences are data](004-content-as-schematised-blocks.md)                                                    | accepted |
| 005 | [Donations and subscriptions are an owned ledger; the PSP is an adapter](005-money-ledger.md)                                                                   | accepted |
| 006 | [Open core under AGPL-3.0, DCO instead of CLA, trademark reserved](006-open-core-licensing.md)                                                                  | accepted |
| 007 | [Every string and every piece of content is localisable from day one](007-i18n-from-day-one.md)                                                                 | accepted |
| 008 | [Current stack picks and the policy for accepting dependencies](008-stack-and-dependency-policy.md)                                                             | accepted |
| 009 | [HTML first, accessibility by construction, and every operation exposed to agents](009-accessibility-standards-and-mcp-first.md)                                | accepted |
| 010 | [Forms and mailing are built in; delivery and spam defence are bought or standardised](010-forms-and-mailing-built-in.md)                                       | accepted |
| 011 | [Background work crosses tenants through a dedicated role and the outbox only](011-background-roles-and-outbox.md)                                              | accepted |
| 012 | [Content types, authors, publishing lifecycle and the read route](012-content-types-and-publishing.md)                                                          | accepted |
| 013 | [The customisation ladder: how far a tenant may deviate, and how bespoke work lands](013-customisation-ladder.md)                                               | accepted |
| 014 | [Tenants are resolved from the hostname; custom domains are tenant data](014-tenant-hostnames-and-routing.md)                                                   | accepted |
| 015 | [One codebase, no editions: features and limits are tenant entitlements](015-entitlements-as-data.md)                                                           | accepted |
| 016 | [Readers are supporters with a session; access to content is enforced server-side](016-readers-access-and-paywall.md)                                           | accepted |
| 017 | [A tenant is one site; an organisation with several sites has several tenants](017-tenant-is-one-site.md)                                                       | accepted |
| 018 | [Publishing, sending and access are precise operations](018-precise-editorial-operations.md)                                                                    | accepted |
| 019 | [Supporter consistency, stable identity, effect recovery and retention](019-supporter-consistency-identity-and-retention.md)                                    | accepted |
| 020 | [Editing surfaces, stable block identity and revisioned operations](020-editing-surface-and-block-operations.md)                                                | accepted |
| 021 | [Assistance is a suggestion](021-assistance-is-a-suggestion.md)                                                                                                 | accepted |
| 022 | [Managed extensions and site integrations](022-managed-extensions-and-site-integrations.md)                                                                     | accepted |
| 023 | [Configurable forms, notifications and actions are baseline capabilities](023-configurable-forms-and-actions.md)                                                | accepted |
| 024 | [Managed integrations and explicit external ownership](024-managed-integrations-and-external-ownership.md)                                                      | accepted |
| 025 | [One document header above the blocks; legacy hero blocks stay valid](025-one-document-header.md)                                                               | accepted |
| 026 | [A save on an older revision merges; only a value both changed is a conflict](026-three-way-merge-on-save.md)                                                   | accepted |
| 027 | [A block operation on an older revision is rebased; authors and sections carry a base](027-block-operations-rebase-and-entity-base.md)                          | accepted |
| 028 | [Content bulk work uses immutable plans and per-item effects](028-durable-content-bulk-plans.md)                                                                | accepted |
| 029 | [Presence is a short-lived report per tab; a newer revision is a notice](029-presence-and-newer-revision.md)                                                    | accepted |
| 030 | [Deleting content moves it to a trash](030-content-deletion-is-a-trash.md)                                                                                      | accepted |
| 031 | [An author is a role of a person](031-people-register.md)                                                                                                       | accepted |
| 032 | [Erasure ends a lifecycle; explicit readmission starts another](032-erasure-and-explicit-readmission.md)                                                        | accepted |
| 033 | [A campaign is a participation entity with one landing page and referencing cards](033-campaign-identity-and-participation.md)                                  | accepted |
| 034 | [A person is erased by explicit id; a name beside an erased id is scrubbed everywhere](034-person-erasure.md)                                                   | accepted |
| 035 | [An operator account is erased by the installation; a stored actor carries an id, never an address](035-operator-erasure.md)                                    | accepted |
| 036 | [Site navigation is a revisioned aggregate of menus and placements, published per locale](036-site-navigation.md)                                               | accepted |
| 037 | [The launch checklist is advisory: steps in code, state per site](037-launch-checklist.md)                                                                      | accepted |
| 038 | [A campaign is presented one way in two structures: landing page and card](038-campaign-presentation.md)                                                        | accepted |
| 039 | [Managed video is reusable media published through content](039-managed-video.md)                                                                               | accepted |
| 040 | [Podcast audio and feeds follow episode publication](040-podcast-audio-and-feeds.md)                                                                            | accepted |
| 041 | [A wide article header preserves the whole opening image](041-wide-article-header.md)                                                                           | accepted |
| 042 | [A newsletter edition gathers pieces, has an entrance of its own and is measured per edition](042-newsletter-editions-entrance-and-measurement.md)              | accepted |
| 043 | [An edition shows the site's own content, lives under the newsletter's address and can be scheduled](043-newsletter-site-content-web-version-and-scheduling.md) | accepted |
| 044 | [Results come from Mycel's own data; an outside counter measures anonymous visits only](044-results-from-own-data-and-arrival.md)                               | accepted |
| 045 | [One announcement bar at a time, which ends with what it points at](045-announcement-bar.md)                                                                    | accepted |
| 046 | [A podcast is its own entity, and an episode is an article in it](046-podcasts-are-their-own-entity.md)                                                         | accepted |
| 047 | [A site can be closed: visitors get one fixed page, its team views it with a pass](047-closed-site.md)                                                          | accepted |
| 048 | [A supporter hears exclusive episodes through a personal feed address](048-a-podcast-feed-for-supporters.md)                                                    | accepted |

## Summary of the frozen decisions

One line per decision, for orientation before a change; the ADR itself wins wherever the two differ. `CLAUDE.md` repeats the five that hold in nearly every change.

- **`packages/core` is framework-free** and imports no I/O library; adapters implement its ports; fronts call its use-case registry. `scripts/gates/check-dependency-rules.mjs` enforces direction and licences (ADR 001, 006, 008).
- **One Postgres, `tenant_id` on every tenant-owned row, forced RLS**, tenant context from authentication via `set_config` per transaction, never from a payload (ADR 002).
- **Supporter = normalised e-mail + append-only event log + projection**; envelope `wings.supporter-event.v1` inherited from Dreamkit (ADR 003).
- **Pages are JSON block trees with Zod schemas; rendering is an adapter; ordinary client differences are validated data, and reviewed managed extensions have a versioned contract** (ADRs 004, 022).
- **Where Mycel owns charging, donations and subscriptions use its ledger and explicit state machines; Mollie is an adapter; an externally owned subscription cannot trigger a second Mycel charge** (ADRs 005, 024).
- **Every localisable string or field is localisable from the start**; copy in i18n catalogs only (ADR 007).
- **HTML first, JavaScript as enhancement, axe gate in CI; every use case is an MCP tool with the same authorization** (ADR 009).
- **Forms and mailing are available natively; ordinary forms include typed conditional fields, multiple per-form notifications and connector actions; delivery and spam defence follow the `formulieren-en-mail` checklist** (ADRs 010, 023, 024).
- **Background work crosses tenants only through a dedicated role and the outbox** (ADR 011).
- **Two content types, `page` and `article`, one block tree; authors and sections are entities; status plus revisions; a newsletter issue is an article with e-mail delivery and the profile `edition`, gathering pieces in a `stories` block (ADR 042); rich text is constrained ProseMirror JSON; published content has a cached read route** (ADR 012).
- **Title, lead and hero image are one document header above the blocks; the hero's alt is per locale; the `hero` block stays valid for existing content but is not offered for new content; moving one into the header is an explicit per-document conversion that never rewrites old revisions** (ADR 025; campaign landing pages: ADR 038).
- **Customisation ladder: validated theme values, block variants, patterns and composed blocks; platform-maintainer-installed packages may serve selected sites without compulsory upstream inclusion; no arbitrary tenant CSS/code uploads** (ADRs 013, 022).
- **Managed CMP, tags and embeds require route, consent, preview and fallback controls; selective loading does not isolate server code** (ADR 022).
- **External CRM, ESP and subscription ownership are supported tenant choices; connectors and one-off relays are inventoried and reconciled, with one owner per scope** (ADR 024).
- **Site navigation is one revisioned document per tenant of menus (two levels, closed targets `content | url | system`) and placements, published per locale with `content:publish`; a label is the node's own text, else the target's published featured title, else its title, in one locale; unavailable targets render nothing publicly; the ETag hashes the resolved navigation** (ADR 036).
- **A campaign renders from one presentation model in two structures: the bound landing page (header image first, `h1`, action column beside the body, form from `campaigns.formId`) and the card (same grid, title at the block's depth, text blocks of the same landing revision in `<details>`); heading levels come from the render depth; thank-you state on the landing page** (ADR 038).
- **A newsletter edition is an article with the profile `edition` whose pieces point to site items or external links; the newsletter is a second front with its own hostname on the same registry and data; an edition is measured as a whole (delivered, bounced, complained, unsubscribed, clicks per link), never per person, without a tracking pixel or a recipient in a link** (ADR 042).
- **An edition resolves the site's automatic lists when it is sent and its web version keeps those items; the web version lives at `<archive address>/<slug>` of its list, beside an archive page Mycel creates and the site owns; a scheduled edition sends its latest saved revision under the scheduler's `mailing:send`, checked at that moment; the preview line is `delivery.email.preheader`** (ADR 043).
- **Results come from Mycel's own records, one definition per figure in core; an outside counter receives anonymous pageviews and at most a class of arrival, never an act; a completed act can carry `arrival` (`{ class, editionId? }`), derived by the server, off until an administrator switches it on, and read only by the result use cases, the access export and the tenant export** (ADR 044).
- **An announcement bar is a row with one target (a content item or an address), words per locale and an end, its own or its target's; of the bars that are on, the one that began last shows, evaluated at read; switching on or off needs `content:publish`; a bar that is on holds its target out of the trash; the resolved bar is part of the ETag** (ADR 045).
- **A podcast is an entity with its own page and feed; an article joins at most one, as an episode (needs audio or video, gets the episode layout) or as news; an article has up to five sections, because only what decides the form is exclusive; one check decides for the feed and every file; an episode's own audio is stored outside the media library; public and exclusive episodes share one podcast** (ADR 046, ADR 012).
- **A site is open only when its own setting (`visibility`) and the hoster's right (`public_site`) both say so; a closed site answers every address with one fixed page that shows nothing of the site, except a short list of signed links in code; a member views it with a pass tied to the browser that began, which carries no right and falls outside the Invoker** (ADR 047).
- **A supporter's personal podcast feed is an address signed over a row, one per supporter and podcast; the database holds no secret, every request asks the grants again, the feed stands while the access does, a file has a key of its own that never opens the feed, and only the signed-in reader makes, renews or ends an address** (ADR 048).
- **Tenants resolve from the hostname; custom domains are tenant data with on-demand TLS; admin never runs on tenant domains** (ADR 014).
- **One edition; features and limits are an `entitlements` document per tenant, enforced in core; prices never in this repo.** A limit is hard unless the document names it in `soft_limits`, which only supporters and monthly mail can be, mail with a ceiling. Without the switch `single_step_login` an operator needs a second login step (ADR 015).
- **Readers are supporters with a magic-link session; content access is enforced server-side, teaser plus prompt for everyone else** (ADR 016).
- **A tenant is one site; an organisation with several sites has several tenants; nothing is shared across tenants by default** (ADR 017).
- **Scheduled publish pins a revision; saves carry `baseRevisionId`; a sent newsletter is an immutable edition; write, publish, send and export are separate capabilities; the teaser is explicit; access and caching apply to every representation; readiness is per locale** (ADR 018).
- **A save on an older base is a three-way merge per field, locale and block id; only a value both changed is a conflict; a block operation on an older base is rebased when its block and place are unchanged; author and section updates carry `baseUpdatedAt`; a merge or rebase is recorded in the revision's provenance** (ADRs 026, 027).
- **A campaign (petition, signup, later fundraiser) is a domain entity with one public landing `page` that owns all copy and publication; the campaign owns participation (open/closed, checked again at submit), a confirmed deduplicated participation per supporter and an aggregate counter; cards reference it live, never copy it** (ADR 033).
- **Supporters have a stable id; the projection is a fold in `occurred_at` order under a per-supporter lock; time-dependent state is evaluated at read time; external effects get an intent row, a provider idempotency key and reconciliation before retry; reader activity has a retention setting; erasure covers every copy** (ADR 019).

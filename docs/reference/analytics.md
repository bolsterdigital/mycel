# Measurement data contract

Measurement is optional and off for every site until an administrator switches it on. Mycel then counts pageviews of published public pages under the name [the host connected](#under-which-name-a-site-counts), and nothing else. Apart from that a site can keep, with an act a visitor completes, how they reached the page ([Arrivals](#arrivals)); that is off too until an administrator switches it on. There is no Mycel cookie, no visitor id and no event history of its own. The contract below is fixed in core (`packages/core/src/analytics/`).

**What people do is not measured here.** A signature, a signup, a gift or an accepted form is counted from Mycel's own records and is sent to no outside counter ([ADR 044](../adr/044-results-from-own-data-and-arrival.md) rules 1 and 3). Mycel sends Plausible nothing: a visit is counted by the pageview the visitor's browser posts. The one request Mycel makes itself reads the counts of a connected site back ([Reading visits back](#reading-visits-back)).

## The setting

| Use case                    | Capability     | Returns                                                                                                                           |
| --------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `analytics.settings.get`    | `tenant:admin` | The setting with its version, the name the host connected (`site`, null without one) and whether anything is counted (`counting`) |
| `analytics.settings.update` | `tenant:admin` | Switches `visits` and `arrivals` on or off, at a known version; audited like every command                                        |
| `analytics.tracker.get`     | `content:read` | `{ plausibleDomain, arrivals }` only, null and false when nothing is counted, for the public site; readable by anonymous visitors |
| `analytics.visit.get`       | `tenant:admin` | Visitors per day, page and class over the last `days` days, or why they are not available                                         |

`visits` says whether the site's pageviews are counted. Editors cannot change it: whether a third party counts the site's visitors is the administrator's decision, like retention. The setting holds no name and takes none.

The value lives in `site_settings.analytics` (migration 0080), on the tenant's own row under forced RLS, with its own version so a save never overwrites another setting. It is exported and imported with the site and deleted with the tenant. A stored value that no longer parses reads as off. A suspended site keeps its setting and its counting, but cannot change it.

Until 2026-12-31 the setting was the name itself, `plausibleDomain`, typed by the administrator. A stored value or an export of that form is still read: a name is on, null is off, and the name itself is not used. The next save writes the new form.

### Under which name a site counts

All sites count to one Plausible installation, so the name decides whose statistics a count lands in. The host sets it, with the [connection](#reading-visits-back) that also reads the counts back ([ADR 044](../adr/044-results-from-own-data-and-arrival.md) rule 9), so a site counts where its visits are read. It is a Plausible **site identifier** such as `example.org`: lower-case DNS labels joined by dots, at least two labels, at most 253 characters. A scheme, port, path, query, fragment, user info or whitespace inside is refused; surrounding whitespace and upper case are normalised. It is never a URL Mycel fetches, never a script and never a CSP source.

The name must be a hostname of the site: its platform hostname or a **verified** custom domain, primary or not. `www.` on either side counts as the same site. The rule is one function, `isOwnSite` (`analytics/own-site.ts`), applied at two moments:

- **On connecting.** Another name is refused with `invalid_input` and the issue `analytics.domain.not-own`.
- **On every count.** `measuredSite` reads the setting, the connection and the hostnames together; `analytics.tracker.get` uses it, never the setting itself. A domain that is removed or loses its verification stops counting from the next request on.

So a site with `visits` on counts nothing without a connection, or while the connected name is not its own. `counting` is then false, and the settings, the dashboard and the launch checklist say which of the two it is. Mycel changes neither the setting nor the connection: counting starts again once the domain is verified again or the host connects another name. An imported site arrives without a connection.

This closes the route through Mycel only. Plausible's collection endpoint takes no key, so anyone can post a count for a site name to it directly.

Switching `visits` off stops counting from the next request on. It does not erase what Plausible already holds: delete the site or its data in Plausible ([site deletion](https://plausible.io/docs/delete-site-data)). Plausible owns the retention of its statistics.

`arrivals` in the same value switches [arrivals](#arrivals) on. The two do not depend on each other, and a value stored before `arrivals` existed reads as off.

## Pageviews

`pageviewDecision` decides, before any script is on the page, whether a response counts and under which path. Only a successful `GET` of an HTML page that projects a published item with `public` access counts. Refused regardless of anything else:

- any path with a `confirm` segment, and any query with a key containing `token`, in any case or encoding;
- a query or path that does not decode;
- admin, reader, sign-in callback, preview, media, API, internal, form-action results, errors and redirects;
- a restricted item, also when an anonymous visitor sees only its teaser.

The reported path is rebuilt from the published item with `contentPath`, never taken from the request, so a query, fragment or alias host never reaches Plausible. A slug shaped like an identifier (a UUID, seven or more digits in a row, a long letters-and-digits token, anything outside the slug alphabet) is counted under its content type: `/-` for a page, `/articles/-` for an article.

## What the browser sends

Only the published content route asks for the decision, after the item has loaded; every other public route (confirmation, reader, giving, donation, search, people, media, feeds, errors) has no published item and gets nothing. An eligible page carries one tag, `<script defer src="/_site/pageview.js">`, with three data attributes: the fixed Plausible endpoint, the site identifier and the absolute URL of the decided path on the site's primary hostname. The script reads those attributes and nothing else of the page: not the browser's address, title, referrer, cookies or storage; where the site records arrivals it reads the address and the referrer as well, as described below. It posts one request:

```json
{ "n": "pageview", "u": "https://example.org/articles/over-ons", "d": "example.org", "r": null }
```

The request carries no referrer and no credentials.

**Where the site records [arrivals](#arrivals)** the tag has a fourth attribute, `data-arrival`: the address of core's `arrival-class.ts`, published by the web build under a name that changes with its content. The script then reads the browser's referrer and address, gives them to that module, and adds the class to the decided address: `"u": "https://example.org/articles/over-ons?utm_source=search"`. So the browser and the server use one function and one list. Nothing the class was derived from is sent, and an edition is sent as `edition`, never with its id. `direct`, a visitor from the site itself, and a module that does not load are sent as no source. The class is derived in the browser because the page is cached and shared: its HTML is the same for every visitor. One difference with the server remains: a browser cannot ask whether this site sent the edition in the address, so the id of any edition reads as `edition`.

Plausible's own script is not used: it reports the browser's address and referrer and would be a third-party script on the page. The identifier and the module's address are part of the page's ETag, so switching measurement or arrivals on or off is never hidden behind a cached `304`.

All sites count to one Plausible installation, `PLAUSIBLE_ORIGIN` in core (`https://analytics.dreamkit.eu`, EU-hosted). It is the only origin added to the Content-Security-Policy, as `connect-src`; `script-src` stays `'self'`. A tenant never chooses where its visitors' browsers send requests: an installation with its own Plausible changes the constant and the policy together, in review.

When the script runs, the visitor's browser contacts Plausible directly. Plausible then sees what any network request carries: the visitor's IP address and user agent, which it uses for its own daily visitor count without storing them. Whether a site needs consent for this depends on its deployment and is the operator's legal assessment; Mycel makes no claim that a banner is unnecessary. A site that adds a tag manager does so through the [managed integrations](integrations.md) (ADR 022, ADR 024), not through this setting; with one switched on, this page's promise of no cookies and no visitor profile no longer covers what the container's tags do.

## Reading visits back

`analytics.visit.get` answers how many people visited the site's public pages in the last `days` days (30 unless asked otherwise, at most 366): per day, per page (the fifty most visited) and per class of how they arrived. A day is a day in Europe/Amsterdam, for which the site in Plausible needs the same time zone.

**The hoster connects a site; the site cannot.** The connection is the name of the site in Plausible and a read-only key of its own, set over the [platform API](platform-api.md#the-visits-of-a-site) or with `mycel visits connect`, and kept in `visit_connections` (migration 0120). The application's own database role can read that row and not write it. The key is encrypted with `CONNECTION_CREDENTIAL_KEY` and bound to the tenant and the name; no use case returns it and no export holds it.

**A site reads only itself.** The use case takes no site name. At every read it compares the connected name with the hostnames of the authenticated tenant (`isOwnSite`), and asks Plausible nothing when it is not one of them.

**Not knowing is not zero.** Without an answer the result is `available: false` with a `reason` and no numbers: `not-connected`, `not-own-site`, or `no-answer` when Plausible refused, took longer than four seconds or answered something else. The log line `visits: no answer from the counter` says which, without the key or the address.

**The numbers are an estimate** ([ADR 044](../adr/044-results-from-own-data-and-arrival.md) rule 10). Anyone can post a count, blockers lower it, and a person who comes on two days counts on both. They feed no goal, milestone or public number.

**The classes** are those of [Arrivals](#arrivals), as Plausible kept them under `visit:utm_source`; its own dimension `visit:source` rewrites some of them. A visit that came directly or from which no class was given is under `none`, shown as "Direct or not given"; there is no row for `direct`, because no pageview reports it.

**In the admin** the numbers stand on the visits screen, `/admin/<site>/bezoek`, for a site administrator: the days newest first, the pages and, where the site keeps arrivals, the classes, over the last 7, 30 or 90 days. It says "estimate" under its title, shows no total, and says "not available" with the reason in place of the tables. The dashboard's widget links there and does not ask the counter itself, because the use case waits for it up to four seconds: a script fetches the screen once the dashboard stands and copies its one sentence, today and yesterday or the reason (`static/_admin/visits-brief.js`). Without JavaScript the link is the path.

**A fake counter** answers made-up, fixed counts with `VISIT_COUNTER=fake`, for the e2e runner and a development stack; production refuses it. The key of a connection steers it: one that contains `no-answer` is a counter that is down, one that contains `slow` answers late (`packages/api/src/visits/fake.ts`).

## Arrivals

With `arrivals` on, a counted pageview reports the class of its visit ([What the browser sends](#what-the-browser-sends)), and a submission of a form keeps how the visitor reached the page ([ADR 044](../adr/044-results-from-own-data-and-arrival.md) rules 4 to 7): `{ "class": ..., "editionId"?: ... }`, with one class of a closed list. The first line that fits decides (`arrivalClassOf`, `packages/core/src/analytics/arrival-class.ts`):

| Class     | When                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------ |
| `edition` | The address has `?edition=<id>` of an edition this site sent; the only class with an `editionId` |
| (none)    | The visitor came from another page of the same site: nothing is stored, so it counts as unknown  |
| `tagged`  | The address has a parameter that starts with `utm_`                                              |
| `direct`  | The browser gave no referring web address, which also happens when a site or an app withholds it |
| `search`  | The referring host is a known search engine                                                      |
| `social`  | The referring host is a known social network                                                     |
| `website` | Any other host                                                                                   |

No link in a mail carries `edition` yet, so that class stays empty until the mail does.

**What is never kept.** The server that renders the page derives the class and lets go of the rest: no referring address or host, search term, `utm_` value or click id reaches the database, a log line or another service. The visit counter gets the class of a pageview and nothing else of it. There is no cookie; the class travels in the form as the hidden field `_arrival` and comes back with the post, also after a refused one. A page with a form is served `no-store`, so no visitor gets the class of another. Mycel's request log has the route and not the address. A proxy or a load balancer in front can log the address and the referrer by itself; that is outside this contract ([self-hosting](../self-hosting.md#certificates-and-custom-domains)).

**It is not trusted.** `form.submit` takes `arrival` as an optional field; a class outside the list, or an edition this site did not send, is no arrival. That never refuses the submission. A visitor can claim another class, as they can send another referrer.

**Where it goes.** To the submission, the payment and the subscription it opens, and with the confirmation to the participation and the supporter's event (migration 0109). The outbox event does not carry it, so no automation or connector sees it. With the setting off nothing new is stored, also not for a form that was still open or a signature that was confirmed later; what was stored stays and counts.

**What it is for.** Numbers per campaign: `campaign.arrival.get` ([supporters](supporters.md)). It is in no list, timeline, segment or CSV of supporters, participants, submissions or gifts; it is in the file of [everything about one person](supporters.md#everything-about-one-person), because it is stored about them, and in the export of the whole site. An erasure clears it, also from the payments and subscriptions that stay for the books. `packages/db/src/supporters/arrival-boundary.test.ts` holds the list of files that may touch it.

Whether a site needs consent to keep this is the operator's own assessment, as for pageviews: Mycel does not say that none is needed. The launch checklist asks for the decision.

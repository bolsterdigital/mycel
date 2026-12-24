# Measurement data contract

Measurement is optional and off for every site until an administrator names a Plausible site. Mycel then counts pageviews of published public pages in that Plausible site, and nothing else. There is no Mycel cookie, no visitor id and no event history of its own. The contract below is fixed in core (`packages/core/src/analytics/`).

**What people do is not measured here.** A signature, a signup, a gift or an accepted form is counted from Mycel's own records and is sent to no outside counter ([ADR 044](../adr/044-results-from-own-data-and-arrival.md) rules 1 and 3). Mycel itself makes no request to Plausible: the only one is the pageview the visitor's browser posts.

## The setting

| Use case                    | Capability     | Returns                                                                                                                           |
| --------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `analytics.settings.get`    | `tenant:admin` | The setting with its version, whether anything is counted, the site's primary hostname and whether the configured site matches it |
| `analytics.settings.update` | `tenant:admin` | Sets `plausibleDomain` to a hostname of this site, or clears it, at a known version; audited like every command                   |
| `analytics.tracker.get`     | `content:read` | `{ plausibleDomain }` only, null when nothing is counted, for the public site; readable by anonymous visitors                     |

`plausibleDomain` is a Plausible **site identifier** such as `example.org`: lower-case DNS labels joined by dots, at least two labels, at most 253 characters. A scheme, port, path, query, fragment, user info or whitespace inside is refused; surrounding whitespace and upper case are normalised. It is never a URL Mycel fetches, never a script and never a CSP source. `null` is off, the default for every site. Editors cannot change it: which third party counts the site's visitors is the administrator's decision, like retention.

The value lives in `site_settings.analytics` (migration 0080), on the tenant's own row under forced RLS, with its own version so a save never overwrites another setting. It is exported and imported with the site and deleted with the tenant. A stored value that no longer parses reads as off. A suspended site keeps its setting and its counting, but cannot change it.

### Only a site of its own

All sites count to one Plausible installation, so the name decides whose statistics a count lands in. A site may therefore only name a hostname of its own: its platform hostname or a **verified** custom domain, primary or not. `www.` on either side counts as the same site. The rule is one function, `isOwnSite` (`analytics/own-site.ts`), applied at two moments:

- **On save.** `analytics.settings.update` refuses any other name with `invalid_input` and the issue `analytics.domain.not-own`. The refusal does not say whether another site holds the name. `null` is always accepted.
- **On every count.** `measuredSite` reads the setting and the hostnames together; `analytics.tracker.get` uses it, never the setting itself. A domain that is removed, loses its verification or arrives unverified with an import stops counting from the next request on.

Mycel never rewrites the setting. A name that is no longer the site's own stays stored with `counting: false`, which the admin, the dashboard and the launch checklist show; it counts again once the domain is verified again. An own hostname that is not the primary one does count, and the admin shows it as a mismatch the administrator can correct.

This closes the route through Mycel only. Plausible's collection endpoint takes no key, so anyone can post a count for a site name to it directly.

Clearing the setting stops counting from the next request on. It does not erase what Plausible already holds: delete the site or its data in Plausible ([site deletion](https://plausible.io/docs/delete-site-data)). Plausible owns the retention of its statistics.

## Pageviews

`pageviewDecision` decides, before any script is on the page, whether a response counts and under which path. Only a successful `GET` of an HTML page that projects a published item with `public` access counts. Refused regardless of anything else:

- any path with a `confirm` segment, and any query with a key containing `token`, in any case or encoding;
- a query or path that does not decode;
- admin, reader, sign-in callback, preview, media, API, internal, form-action results, errors and redirects;
- a restricted item, also when an anonymous visitor sees only its teaser.

The reported path is rebuilt from the published item with `contentPath`, never taken from the request, so a query, fragment or alias host never reaches Plausible. A slug shaped like an identifier (a UUID, seven or more digits in a row, a long letters-and-digits token, anything outside the slug alphabet) is counted under its content type: `/-` for a page, `/articles/-` for an article.

## What the browser sends

Only the published content route asks for the decision, after the item has loaded; every other public route (confirmation, reader, giving, donation, search, people, media, feeds, errors) has no published item and gets nothing. An eligible page carries one tag, `<script defer src="/_site/pageview.js">`, with three data attributes: the fixed Plausible endpoint, the site identifier and the absolute URL of the decided path on the site's primary hostname. The script reads those attributes and nothing else of the page: not the browser's address, title, referrer, cookies or storage. It posts one request:

```json
{ "n": "pageview", "u": "https://example.org/articles/over-ons", "d": "example.org", "r": null }
```

The request carries no referrer and no credentials. Plausible's own script is not used: it reports the browser's address and referrer and would be a third-party script on the page. The identifier is part of the page's ETag, so switching measurement on or off is never hidden behind a cached `304`.

All sites count to one Plausible installation, `PLAUSIBLE_ORIGIN` in core (`https://analytics.dreamkit.eu`, EU-hosted). It is the only origin added to the Content-Security-Policy, as `connect-src`; `script-src` stays `'self'`. A tenant never chooses where its visitors' browsers send requests: an installation with its own Plausible changes the constant and the policy together, in review.

When the script runs, the visitor's browser contacts Plausible directly. Plausible then sees what any network request carries: the visitor's IP address and user agent, which it uses for its own daily visitor count without storing them. Whether a site needs consent for this depends on its deployment and is the operator's legal assessment; Mycel makes no claim that a banner is unnecessary. A site that adds a tag manager does so through the [managed integrations](integrations.md) (ADR 022, ADR 024), not through this setting; with one switched on, this page's promise of no cookies and no visitor profile no longer covers what the container's tags do.

# ADR 044 - Results come from Mycel's own data; an outside counter measures anonymous visits only

- **Status**: accepted
- **Date**: 2026-12-23
- **Accepted**: 2026-12-24, with four clarifications from its review (rule 6: what does read an arrival; Consequences: the test of that boundary; rule 7: what switching off does to arrivals already stored; the amendment of ADR 010 rule 6, whose refinement of 2026-12-17 repeats "never per person").
- **Builds on**: [ADR 003](003-supporter-identity-and-event-log.md) and [ADR 019](019-supporter-consistency-identity-and-retention.md) (supporter log, retention, erasure), [ADR 005](005-money-ledger.md) (ledger), [ADR 033](033-campaign-identity-and-participation.md) rules 7 and 8 (participation, counter), [ADR 042](042-newsletter-editions-entrance-and-measurement.md) rule 5 (an edition is measured as a whole)
- **Amends**: ADR 042 rule 5, by letting the click route add the edition's id to an address on the tenant's own site and letting a completed act carry that id; [ADR 010](010-forms-and-mailing-built-in.md) rule 6 as refined on 2026-12-17, by the same exception to "never per person"; ADR 008, whose table gives "privacy without consent banners" as the reason for Plausible: that is not a claim Mycel makes (rule 7)

## Context

An organisation wants to know whether it reaches its goal and what brought people there. Mycel holds the first answer exactly: confirmed signatures and sign-ups, list membership, paid gifts, accepted submissions, editions sent. Yet an accepted sign-up is also sent to Plausible as a server event, where it is an estimate without a source. That gives two numbers for one fact. Nothing records what brought people: the pageview contract (`docs/reference/analytics.md`) drops the referrer and the query, so every visit looks direct.

On 2026-12-23 the maintainer decided: results come from Mycel's own data, Plausible counts anonymous visits only, and an act carries a class of arrival plus the edition it came from. Two boundaries move with that. An arrival is derived from the referrer and the query, which measurement has not touched until now. And an edition id on a signature links a known person to an edition, which ADR 042 rule 5 rules out as written.

## Decision

1. **A result is a question over the records that already exist, and each figure has one definition in core.** The public card, the landing page, the admin, a mail to an operator and an MCP tool call the same function, so they show the same number. There is no counter table, no results database and no goal to configure: what an editor makes determines what is counted.

   | Figure                 | Definition                                                                            | Source                      |
   | ---------------------- | ------------------------------------------------------------------------------------- | --------------------------- |
   | Petition, signup       | Confirmed, not withdrawn, plus the anonymous erased count and the starting count      | Participations (ADR 033)    |
   | Fundraiser             | Sum of the payments that name it and are `paid` now                                   | Payments (ADR 033, 005)     |
   | Money in a period      | Entries that reached `paid`, minus those refunded or charged back, each by its moment | Ledger entries (ADR 005)    |
   | Recurring gift, member | Started, active now, stopped                                                          | Subscriptions (ADR 005)     |
   | List                   | Confirmed members now; joined and left in a period, one person once                   | Supporter log (ADR 003)     |
   | Form without the above | Accepted submissions that are still kept                                              | Submissions                 |
   | Edition                | Its delivery counts and clicks, plus the confirmed acts that carry it (rule 4)        | ADR 042 rule 5, and the log |

   A total and a period are different questions and are labelled so: the erased and starting counts have no date, so they are in a campaign's total and never in a period. An erased person stays in a campaign's count and in money received, anonymously, and leaves the list figures, past periods included, because an erased person is no member. A form's figure reaches back no further than the site's retention term for submissions.

2. **A result is read under the capability that guards its source.** A campaign's total stays readable with `content:read`, as now; its course over time and its arrivals, and everything about lists, need `supporters:read`, money `donations:read`, an edition `mailing:read`. An answer that spans two sources leaves out the part the caller may not read. Each is a use case in its own domain and an MCP tool (ADR 009), returns numbers only, and never joins the use cases open to anonymous visitors and readers. The public projection of a campaign stays what ADR 033 rule 8 allows.

3. **No act is sent to an outside counter.** The server event `form.submitted`, its outbox intent, subscriber and transport are removed, and `donation.paid` is no longer reserved. The outside counter receives pageviews and nothing else. The supporter event `form.submitted` of ADR 033 rule 7 is a different thing and stays.

4. **An act carries its arrival: how the visitor reached the page the act was done on.** The field is `arrival`, an object `{ class, editionId? }`. The class is one of a closed list:

   | Class     | When, first match wins                                                     |
   | --------- | -------------------------------------------------------------------------- |
   | `edition` | The address carries the id of an edition this tenant has sent              |
   | `unknown` | The visitor came from another page of the same site                        |
   | `tagged`  | The address has a `utm_` parameter; only that it has one, never its value  |
   | `search`  | The referring host is on the list of search engines kept in core           |
   | `social`  | The referring host is on the list of social networks kept in core          |
   | `website` | There is another referring host                                            |
   | `direct`  | There is no referrer; shown as "direct or not given", since apps send none |

   `unknown` is not stored: an act without an arrival reads as unknown. That covers older acts, imports, API calls and erased people, so the parts always add up to the total.

   - **Mechanism.** The server derives the arrival when it renders a page with a form, and the form carries it as a hidden field. It works without JavaScript. Such a page is already `no-store` (ADR 033 rule 6); a response that may be cached never contains an arrival. The value returns from the browser and is therefore not trusted: `form.submit` accepts a class from the list and an edition this tenant has sent, and treats anything else as unknown. An arrival never refuses or delays an act.
   - **Storage.** It is kept with the submission. On confirmation it is written to the supporter event of that act, and the participation takes it from that event. A gift or membership has it on its first payment and on its subscription; a later automatic charge has none, because nobody arrived for it.
   - **The edition.** The click route of ADR 042 rule 5 adds the edition's id to the stored address when that address is on the tenant's own site, and to no other. The mail itself still names no recipient in a link. A forwarded link counts for the same edition.

5. **What is never recorded.** Not the referring address or host, a search term, a `utm_` value or an advertising click id, in the database, a log or a message to the counter. Mycel sets no cookie and uses no browser storage for this, so an arrival does not travel from one page to the next; those acts are unknown, and the result says how many. There is no visitor id and no path through the site.

6. **An arrival is used in aggregate only.** An edition on a signature does say that this supporter came through that edition. The maintainer accepted that for an act a person completes, not for a click: clicks stay without a person. So an arrival is read by the result use cases of rule 1, by the person's own access export and by the tenant export, and by nothing else; the two exports hold it because it is stored about the person. It is therefore absent from the supporter's profile and timeline, from lists and CSV files, from segments, automations and connectors, and from any surface built later. Erasure removes it from the event, the submission, the participation, the payment and the subscription; the act then counts as unknown.

7. **Recording arrivals is off until an administrator switches it on, and Mycel does not say that no consent is needed.** It is one setting per site beside the one for visits, and the launch checklist asks about it. Off means that no arrival is derived, sent or stored; a form that was already open is stored without one. Switching off does not reach back: arrivals already stored stay and still count, until erasure removes them (rule 6), and acts from then on count as unknown. Whether a site needs consent is the operator's assessment, as for pageviews. That nothing is placed on the device does not settle it: the EDPB's [Guidelines 2/2023](https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-22023-technical-scope-art-53-eprivacy-directive_en) say that collecting information through HTTP headers can fall under Article 5(3) of the ePrivacy Directive (paragraph 43), and that it applies to links with an added identifier, also when used to see where visitors came from (paragraphs 49 to 51), and to results a script computes locally and sends (paragraph 53). They leave open whether consent is then needed or an exemption applies (paragraph 56). There is no "only after consent" mode: the arrival is known on the first page, before anyone has answered a banner.

8. **The outside counter may receive the class of a visit, never the edition.** With the setting on, the pageview script derives the class from the browser's referrer and query with the same function and list as the server, and reports it as the `utm_source` of the page address the server decided. It has to happen in the browser, because pages without a form are cached and shared. The script sends the class and nothing it was derived from. `direct` and `unknown` are sent as no source.

9. **Mycel reads visits back through a managed connection in which a site can read only its own.** The platform, not the site, creates the site in the counter, with an account and team of its own and a read-only key. No team holds two sites, because a key reads everything in its team.
   - The key is encrypted at rest like a connection credential, is never shown or exported, and cannot be set by the site's administrator. Mycel holds no credential that can manage the counter.
   - The use case takes no site name. It reads the authenticated tenant's connection, and checks at every read that the connected name is still a hostname of that tenant (`isOwnSite`).
   - The typed name in the settings then disappears; what remains is on or off.
   - The port answers three questions: visitors per day, per page and per class. Another counter is another adapter.
   - No connection or no answer shows as "not available", never as zero. Everything in rules 1 to 7 works without a counter.

10. **Visits are an estimate and are named so.** Anyone can post a count to the counter under any site's name, and blockers and bot filters lower it. A visit figure therefore never feeds a goal, a milestone or a public number. A conversion rate divides an exact count by an estimate over the same period and is shown as approximate.

## Not decided here

- **The legal assessment** of rule 7. Mycel supplies the facts of rules 4, 5 and 8 for it; the setting stays off until a site has made it.
- **Video, podcast and the app.** ADR 039 and 040 define no counting, a reader's or restricted page is not a pageview, and this ADR adds neither. Counting plays or downloads needs its own decision.
- **A warning that a form receives nothing while its page is visited.** The maintainer has not chosen it.

## Rejected alternatives

- **Goals and conversions in Plausible**: a second, lower number for the same signature. A server event joins a visit only when it carries the visitor's own address and user agent ([Events API](https://plausible.io/docs/events-api)), which Mycel does not forward.
- **An own visit counter in Mycel**: visitors, bots and storage to build, and Mycel would process IP addresses for it. The port of rule 9 keeps this possible.
- **A table of counts per campaign, class and edition**: no link to a person at all, but it cannot follow a withdrawal or an erasure and drifts from the log.
- **A cookie or browser storage to carry the arrival across pages**: fewer unknowns, for exactly the storage this design avoids.
- **Storing the referring host or the `utm_` values**: more detail, and free text from outside that can hold a name, an address or a search term.
- **Signing the hidden field**: the visitor chooses the referrer and the address anyway, so a signature would prove nothing.
- **Arrivals on by default**: figures from the first day, at the price of an assessment nobody made. Visits are off by default for the same reason.
- **One use case for all results**: it would need every capability at once.
- **One shared read key, with the site as a parameter**: a mistake in Mycel would show one site another's visits.

## Consequences

- Rule 3 removes `countForAnalytics`, the `analytics.delivery` subscriber, the event transport, `ANALYTICS_PROVIDER` and its metric. `docs/reference/analytics.md` is rewritten with that build and describes the present behaviour until then. The trial of a sign-up arriving at the counter lapses; the trial of pageviews stands.
- Rule 4 needs a migration (submissions, participations, payments, subscriptions), an addition to the supporter event props, and a place in the storage catalogue, the export and the erasure role. Edition arrivals wait for the click route.
- Tests that belong to the builds: one count through every surface of rule 1, with a withdrawn, an erased and a starting count in it; a search of every table, log and outgoing request for a planted referrer, `utm_` value and cookie; a cached page without an arrival; a forged class and another tenant's edition stored as unknown; an act with an arrival that shows none in the timeline, the supporter list and its CSV, a segment, an automation or a connector payload, has it in the access export, and counts as unknown after erasure; one tenant's connection refused another's site.
- Facts checked on 2026-12-23: the platform's Plausible runs the Community Edition, which has no [Sites API](https://github.com/plausible/analytics), so creating a site is an operation of the installation. [Keys belong to a team, and the source of a visit is that of its first pageview](https://plausible.io/docs/stats-api), so a later page without a source does not overwrite it. That `utm_source` yields the class as source on this version is documented and not yet tried; the build of rule 8 proves it first.

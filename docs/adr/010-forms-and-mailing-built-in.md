# ADR 010 - Forms and mailing are built in; delivery and spam defence are bought or standardised

- **Status**: accepted
- **Date**: 2026-10-21
- **Rules 1, 2, 4 and 5 refined**: 2026-10-24 by [ADR 023](023-configurable-forms-and-actions.md). Conditional fields, multiple per-form notifications and connector actions are baseline; the original small-v1 exclusion of conditional logic is superseded.
- **Rule 10 refined**: 2026-11-19 (MY-258). The first automation is a welcome series: one per list, one to five steps, each a published public page or article sent so many days (0 to 60) after a person's subscription to the list is confirmed, at most once per person and series. The trigger is joining the list while the series is on; the action is sending a site item, rendered when the step is due. The "add tag" action waits until tags exist. Contract: [mail.md](../reference/mail.md#welcome-series).
- **Rule 10 refined**: 2026-12-10 (MY-318). The second automation is following a section: a section names a signup form, and while it is on, the confirmed members of that form's list get one short mail (section, title, image, lead, a link) for each article first published in the section after it was switched on. Once per article: a correction, a republication or a later translation sends nothing. Restricted articles are not announced (ADR 016). The announcement is stored and delivered as an edition (ADR 018 rule 4). Switching it on needs `mailing:send`; publishing in the section then sends under that decision (ADR 018 rule 5). Contract: [mail.md](../reference/mail.md#follow-a-section-or-a-podcast).
- **Rule 10 refined**: 2026-12-30. A podcast (ADR 046) can be followed in the same way, by a signup form of its own. Its followers hear of each new episode; news about the podcast, a restricted episode and an episode that appears while the podcast is off send nothing. An episode that also stands in a followed section is announced to both lists at the same moment, and nobody gets two mails: the section's edition leaves out the confirmed members of the podcast's list. It stays one moment per article, so a later translation or a move to another section or podcast announces nothing. Rejected: announcing an episode to the podcast's followers alone, because switching that on would silence the section's followers; and a choice per podcast to announce its news too, because the signup form then has to say per podcast what a follower gets. Contract: [mail.md](../reference/mail.md#follow-a-section-or-a-podcast).
- **Rules 7 and 8 refined**: 2026-12-26. Bounces and complaints are read from the provider's listing by an hourly job instead of received by webhook: no public endpoint, no signing chain, and the read key exists already (ADR 005 rule 4). A bounce or complaint stops bulk mail to the address and leaves consent as it is. TEM's terms exclude newsletters, so bulk mail needs another adapter behind the same port before a production site sends one. Contract: [mail.md](../reference/mail.md#bounces-and-complaints).
- **Rules 7 and 8 refined**: 2026-12-26, a second time. Bulk mail gets a second adapter behind the same port: Lettermint, an EU provider whose terms allow newsletters, chosen on condition of its written confirmation that one account may send for several organisations. TEM keeps transactional mail. A site's sending domain is registered at the provider that sends its bulk mail, verified when that provider can send for it, DMARC is published and no required record is missing, and checked daily; three misses withdraw it. An installation chooses whether a site without a verified domain sends from the installation's address or not at all (`MAIL_SENDING_DOMAIN`). A new domain starts at 500 newsletters per 24 hours and doubles daily for ten days. Contract: [mail.md](../reference/mail.md#sending-domain).
- **Rules 7 and 8 refined**: 2026-12-30. `MAIL_SENDING_DOMAIN` has a third value, `none`: the installation sends no bulk mail, whatever domain a site has. It is for an installation whose only mailer may not carry newsletters, until it has the second adapter. The screens that prepare such mail say so from the start, and transactional mail is unaffected. Contract: [mail.md](../reference/mail.md#sending-domain).
- **Rule 6 refined**: 2026-12-17 by [ADR 042](042-newsletter-editions-entrance-and-measurement.md). A campaign is measured per edition (delivered, bounced, complained, unsubscribed, clicks per link), never per person: no tracking pixel and no recipient in a link. The newsletter has its own entrance on the same core.
- **Rule 6 refined**: 2026-12-24 by [ADR 044](044-results-from-own-data-and-arrival.md) rules 4 and 6. "Never per person" in the line above keeps one exception: an act a person completes on the tenant's own site can carry the edition it came from, if the site records arrivals. It is read in aggregate only, and a click still belongs to no person.
- **Rule 6 partly superseded**: 2026-10-24 by [ADR 024](024-managed-integrations-and-external-ownership.md). The native suite remains available, but an external CRM or mail platform may permanently own a tenant's corresponding domain or consent scope.

## Context

Dreamkit chose WordPress largely for Gravity Forms and, later, Listmonk for lists. Both are good products; both own the domain they implement (field types, entries, subscribers, consent) in their own schema, outside the platform. With cheap code, a focused form system and a mailing system are weeks of work and remove two external systems from every tenant. What stays expensive is the undifferentiated, liability-heavy part: actually delivering mail to inboxes and keeping bots out.

## Decision

### Forms

1. **A form is a definition (fields, validation, consent texts, actions) stored as data and referenced from a block** (ADR 004). Submissions are stored per form with the validated payload and provenance (IP hash, user agent class, locale, page).
2. **A deliberately small field vocabulary**: short text, long text, e-mail, phone, number, single choice, multiple choice, checkbox (incl. consent), amount, date, hidden. No file uploads in v1; no conditional logic in v1. New field types are a registry entry with schema, renderer and tests.
3. **Four form kinds ship first, each a template over the same engine**: contact, signup (newsletter / petition / "keep me posted"), donation (one-off and recurring, ADR 005), event RSVP.
4. **Actions on submission are domain events** (`form.submitted`, `petition.signed`, `newsletter.subscribed`, ...). The supporter, mailing and donation modules subscribe (ADR 003). Notifications to the organisation are one more subscriber, not special-cased.
5. **Spam defence is built in and not optional**: honeypot, minimum fill time, ALTCHA proof-of-work, rate limits per IP and per e-mail address, double opt-in for anything that adds to a list. The house `formulieren-en-mail` checklist is the acceptance test.

### Mailing

6. **Lists, consent, segments, templates, campaigns and automations are Mycel's.** A list is a consent scope; membership is derived from consent events (ADR 003). Segments are stored filters over the supporter projection. Templates are the same block model as pages, rendered by an e-mail renderer to table-based HTML plus a text part.
7. **Sending is a port.** First adapter: Scaleway TEM (API plus webhooks for delivered/bounced/complained); second: generic SMTP. The sender adapter never decides _whether_ to send; the mailing domain does.
8. **Deliverability mechanics are non-negotiable and built once**: per-tenant sending domain or subdomain with SPF, DKIM and DMARC verified before the first send; `List-Unsubscribe` and `List-Unsubscribe-Post` (RFC 8058) on every bulk message; bounce and complaint events suppress the address; throughput limits per tenant; a warm-up schedule for new domains.
9. **Transactional mail (confirmations, donor links, operator notifications) and bulk mail share the renderer and the port but have separate queues and limits**, so a campaign can never delay a payment confirmation.
10. **Automations are small and explicit**: trigger (event type plus filter), optional delay, action (send template, add tag). No visual workflow builder in v1.

## Rejected alternatives

- **Keep Gravity Forms / Listmonk as services behind an API**: the sync problem the supporter registry was invented to work around; two more systems per tenant to run and upgrade.
- **Run a mail server ourselves (Postfix, Haraka)**: owning IP reputation is a full-time job and the thing most likely to take every tenant down at once. Delivery is the commodity we buy.
- **Full-featured form builder with conditional logic, file uploads, multi-page**: each feature is cheap to add and expensive to make accessible and secure; we add them one at a time when a tenant needs them.

## Consequences

- Form and e-mail renderers are two implementations of the block renderer interface; a11y gates (ADR 009) apply to both.
- The first vertical probe is a signup form posting to a page, emitting an event, and sending one confirmation through TEM test mode: it exercises every rule above.
- The Dreamkit `dreamkit-supporter-registry` consent service and TEM webhook handling are the reference implementation to port, not to call.

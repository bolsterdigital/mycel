# ADR 042 - A newsletter edition gathers pieces, has an entrance of its own and is measured per edition

- **Status**: accepted
- **Date**: 2026-12-17
- **Builds on**: ADR 010 rules 6 to 8 (mailing, sending port, deliverability), [ADR 012](012-content-types-and-publishing.md) rule 5 (a newsletter issue is an article with `delivery.email`), ADR 014 (hostnames), ADR 018 rules 4 and 5 (immutable sent editions, send capability), ADR 022 rule 3 (type profiles)
- **Amends**: ADR 012 rule 5, by giving the newsletter issue a type profile and pieces; ADR 010 rule 6, by fixing what is measured about a campaign
- **Rules 1 and 2 amended**: 2026-12-17 by [ADR 043](043-newsletter-site-content-web-version-and-scheduling.md). An edition can carry the site's automatic lists and campaign cards, rendered in the mail and resolved when it is sent, instead of a link to the web version (rule 2); its web version lives at the list's archive address, to which the read route redirects, while the site's ordinary feeds keep leaving editions out (rule 1). The original wording is retained below.
- **Rule 2 amended**: 2026-12-23. What a mail cannot show itself, such as a chart, may be drawn by Mycel as an image: once per revision, locale, block and drawing, before the mail is sent, served from the tenant's own site at `/_mail/<id>.png`. The image is never replaced, so a sent mail keeps the drawing it was sent with (ADR 018 rule 4). It can be withdrawn: the address answers 404 while the item is in the trash or restricted. Taking the item offline does not withdraw it, because an edition sent only as mail is never online. The address names no recipient and no item, and nothing counts its requests (rule 5).

## Context

An edition is now exactly one article: the newsletter is that article's text, sent. An ordinary newsletter is something else: a short introduction, a few pieces from the site or from elsewhere, a button. Written as one article, its pieces become links in prose without their titles and images, and a piece published on another site has no place at all.

On 2026-12-17 the maintainer decided to give the newsletter an entrance of its own on the same core instead of a separate application, to stop offering Listmonk, to measure per edition without recording who opened or clicked, and to send the first real edition as a personal newsletter whose pieces are published on another site.

## Decision

1. **An edition is an article with the built-in type profile `edition`.** It is the first profile over `article` (ADR 022 rule 3) and, like a page profile, fixed when the item is created. Title, lead (the introduction), blocks, revisions, three-way merge, preview, export, erasure and the read route are the article's. Publishing a locale needs `delivery.email` with a list and a subject. Sending is unchanged: rendered once per locale, stored and immutable (ADR 018 rule 4), under `mailing:send` (ADR 018 rule 5). An edition is left out of the site's ordinary article overviews, section archives and feeds; an overview can list editions, so a site can have an archive page.
2. **A piece is a block entry that points, not a copy.** The block `stories` holds one to twelve entries. An entry is either a published page or article of the same tenant, whose title, lead and featured image are read from its published revision when the block is rendered and checked at every save and publish like other references, or an external piece: a localised title, an optional localised sentence, an `http(s)` link and an optional image from the tenant's own media library. An external piece never names an image elsewhere: a mail that loads an image from a third party tells that party who opened it. The block is available on pages and articles too. Buttons are the existing `cta` block. In mail every block that the e-mail renderer cannot show gives a link to the web version, as now, and the editor of an edition says which blocks those are.
3. **Duplicating an edition starts the next one.** It creates a new draft edition from the latest revision: blocks, list and subject, a new slug, no publication and no editions sent.
4. **The newsletter is a second front on the same core.** It has its own hostname on the platform, beside the admin and never on a tenant domain (ADR 014), and its own navigation: lists and subscribers, editions with their state and result. It calls the same use-case registry with the same operators, memberships, capabilities and audit. It has no database, service or copy of the supporters of its own. The site admin keeps signup forms, sending an article and following a section (ADR 010 rule 10), and an item shows the editions it went out in.
5. **An edition is measured as a whole, never per person.** Its result counts the recipients handed to the provider, delivered, bounced and complained (provider events, ADR 010 rule 8), unsubscribed through that edition, and clicks per link. There is no tracking pixel and no open rate. A link in a sent edition points to a public route that names the edition and the link's position in it, never the recipient; the route redirects only to the address stored in that edition, so it is not an open redirect, and it counts without storing an IP address, user agent or cookie. Mail systems that follow links to scan them are counted too; the result says so. The unsubscribe link stays personal (ADR 010 rule 8) and may name the edition, which is kept only as a number.

## Rejected alternatives

- **A third stored type `newsletter`**: ADR 012 rejected it and the reason holds. It needs a second editor, revision history, read route, export and erasure path for a document with the article's shape; what differs is presentation and delivery, which a profile carries.
- **Only the single article**: a newsletter of several pieces written as one text loses the pieces' titles and images, and gives a piece from elsewhere no form.
- **Copying the pieces into the edition while writing it**: a correction to a piece would not reach the draft. The edition is frozen when it is sent anyway.
- **Counting opens and clicks per recipient**: more data about readers for figures that mail clients make unreliable by fetching every image. The maintainer chose not to.
- **A separate newsletter application with its own database**: whether someone supports or is a member becomes a synchronisation problem, and export and erasure happen in two places.
- **Listmonk as the sending engine behind Mycel screens**: a second register of members per client and an editor that does not know the site's articles.

## Consequences

- `profileOf` and the content profiles accept a profile on an article; the overviews, feeds and section archives filter on it.
- The `stories` block is a new block type with web and e-mail renderers, conformance examples and the reference checks of ADR 004 rule 6.
- The click route is a new public route without authentication: it needs a rate limit and logs without personal data. The newsletter hostname is a new front for operators and follows the admin's session and CSRF rules.
- Choosing recipients among predefined groups (everyone, supporters, non-supporters, members), a label per person and a list import with consent dates stay within ADR 010 rule 6 and need no new decision when built. Free HTML, A/B tests and composed filters are not part of the first version.
- Bounces and complaints suppress addresses before the first real send of a production site (ADR 010 rule 8); the per-edition counts read the same provider events.

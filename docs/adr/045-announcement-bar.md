# ADR 045 - One announcement bar at a time, which ends with what it points at

- **Status**: accepted
- **Date**: 2026-12-28
- **Builds on**: [ADR 036](036-site-navigation.md) (targets, visibility, the resolved answer in the ETag), [ADR 030](030-content-deletion-is-a-trash.md) rule 4 (a reference holds an item), [ADR 033](033-campaign-identity-and-participation.md) rules 2 and 8 (campaign phase, public count), [ADR 018](018-precise-editorial-operations.md) rule 5 (writing and publishing are separate), [ADR 016](016-readers-access-and-paywall.md) rule 3 (the teaser), [ADR 019](019-supporter-consistency-identity-and-retention.md) rule 4 (time is evaluated at read), [ADR 007](007-i18n-from-day-one.md)
- **Supersedes**: nothing. ADR 036 left an announcement bar as a later decision; this is that decision.
- **Rule 3 refined**: 2026-12-28, with the bar on the site. The label of an event is the word for an event, like the label of every other kind, and the date it starts stands beside the words, on the site's clock. The design the maintainer approved shows that date as three calendar blocks; a date in the label as well would say it twice. The date also stands there while people can sign up for the event, instead of the count of rule 11: a bar has one object beside its words, and when an event is tells a visitor more than how many come. The original wording is retained below.
- **Rule 11 refined**: 2026-12-28, with the bar on the site. "More than" is said only when the real count is higher than the rounded one, so 3,200 signatures are "3,200 signatures". A count of zero is not shown. Money counts in whole units of the currency; cents above it are "more than". A count that cannot be read leaves the bar without one for the same fifteen seconds and is reported once, so a page never fails over a number beside it. The original wording is retained below.
- **Rules 3 and 12 refined**: 2026-12-30, with the bar in the admin. Where a bar stands also says when visitors will see it: its turns, each from when, until when and after which other bar, and what it ends with. The function of rule 5 works them out, run at every begin and end to come, so a screen that foresees cannot disagree with the site. `site.announcement.check` answers the same for a bar that is not stored, or not stored like this, with what an empty field gives and what becomes of the bar that shows now. A campaign without a planned opening has no moment to foresee: its bar is planned, without a turn. While a bar waits for its campaign to open it already has the words it will have then, so a preview made before the opening is right; no visitor sees a bar that waits. The original wording is retained below.
- **Rule 13 added, rules 7 and 11 refined**: 2027-01-01, with a count that moves while the page is open. The memory of rule 11 keeps, beside the total, how many seconds ago the latest acts in it were and what a gift was worth. It is still nothing about a person. The bar has a button beside its link then, in the same landmark.

## Context

A campaign shows on its own page, on the cards an editor places and as a button in the header. Nothing says on every page, for a limited time, what is going on now. On 2026-12-27 the maintainer chose the experience: one thin bar above the site header that scrolls away with the page, for a petition, signup, fundraiser, event, article, page or address; absent where it would be in the way; several bars kept side by side and each switched on or off; gone by itself when its time is over; and a public count in it that is never made up. This ADR fixes the data, the choice between bars, the rights, the references and the cache contract. The look of the bar and its admin screen are not decided here.

## Decision

1. **A bar is a row of its own.** A tenant has any number of announcements. Each has one target, words per locale, a begin, an end and whether it is on; it is a draft until it is switched on, and again after it is switched off. A save names the version it was made on, and a save on an older version is refused. There are no colours, icons, positions or priorities to choose: the system decides those.

2. **A target is a content item or an address.** `content(itemId)` or `url(href)`, validated as in ADR 036 rule 3, without its anchors and system pages. A campaign is reached through its landing page (ADR 033 rule 2) and has no target kind of its own. A zone has no address, so it is no target.

3. **Words follow one chain per locale.** The text is the bar's own, else the published featured title, else the published title of the target in that locale. Label and action words are the bar's own, else the front's words for the kind of thing it points at: petition, signup, fundraiser, event, article, page or address. A campaign nobody can take part in now has the words of the page it is, so no bar asks for a signature that is refused. The label of an event is the date it starts, on the site's clock. An address has nothing to inherit, so in a locale without text of its own there is no bar. No locale stands in for another. Own words have a limit (label and action words 24 characters, text 80); an inherited title is never cut.

4. **Every bar ends, at a moment or with its target.** A bar that follows a campaign shows exactly while participation is open (`phaseOf`, ADR 033 rule 2), so closing by hand ends it as well as the closing date does. One that follows an event shows until the event starts; a page that is both ends with whichever comes first. Anything else has no end to follow and needs a moment; a new bar without one gets fourteen days after its begin, or after now when it has no begin of its own. The begin is a moment, or the moment the bar was switched on. An end of its own replaces the one of the target, so a festival can stay announced while it runs. All of this is evaluated when a page is read: nothing switches a bar on or off in the background.

5. **One bar shows at a time: the one that began last.** Of the bars that are on, inside their period and with a target that is visible in the locale, the latest begin wins; at the same begin, the one made last. A short event therefore goes before a long petition, and the petition returns when the event has started, without an order to manage. A bar whose target is not visible takes no part, so it never holds another one back.

6. **A target is visible as in ADR 036 rule 8.** Not published in the locale, in the trash or a zone: no bar, no fallback. A restricted item may be announced, since its address serves the teaser and its title is part of that. When and where a restricted event takes place is not part of the teaser, so its bar shows no date; it does end when the event starts. Targets and words come from the published revisions in one batched read, never from a draft.

7. **Where it does not show.** Only on routes with a locale in their address, so never on confirmation, unsubscribe, account, payment and preference pages. Beyond that not on its own target, not on the landing page of any campaign, not on a thank-you view, and not on a page or article whose document says `announcement: false`, the same shape as `prefooter: false`.

8. **Rights follow the public effect.** Making and changing a draft needs `content:write`. Switching a bar on or off, and changing or deleting one that is on, needs `content:publish`, as moving a campaign's window does (ADR 033 rule 10). Reading the list needs `content:read`; a visitor reaches only the resolved bar.

9. **A bar that is on holds its target.** An item cannot move to the trash while a bar that is on and not over points at it; the refusal names the bar (ADR 030 rule 4). A draft or a bar that is over holds nothing. Switching a bar on takes the lock of its target, so it cannot pass a deletion of the same item.

10. **The resolved bar is part of the page's validator.** The bar of the locale, or its absence, goes into the ETag digest of every route that shows it, as the resolved navigation does (ADR 036 rule 11). A shared cache may serve a page for eleven minutes (one fresh, ten while it revalidates), so a begin or an end can show that much later; that is accepted. The bar is read once per request and is not kept between requests.

11. **A public count is rounded down and read through a short memory.** A bar for a campaign whose counter is visible may show the count of ADR 044 rule 1, rounded down to two digits and said as "more than". The web process may keep that one number for fifteen seconds per tenant and campaign, with one read at a time. It is the first tenant data kept for a time in that process, and the exception is this narrow: a public total only, keyed by tenant, never anything about a person. The digest of rule 10 takes the rounded number, so a signature does not move the validator of every page. A count that moves while the page is open, and names or amounts of people, are later decisions.

12. **Every operation is a use case.** `site.announcement.list`, `get`, `create`, `update`, `publish` (on), `unpublish` (off), `delete` and `resolve`, each over HTTP and MCP with the same capability, and every command with an audit row (ADR 009). `list` and `get` say per bar where it stands in a locale (a draft, planned, showing, waiting behind another, hidden with its target, or over) from the function that decides what visitors see, so a screen or an agent cannot disagree with the site. The tenant export and its import carry the bars.

13. **A count may move while the page is open, and only for a real act.** `campaign.live.get` answers a visitor with the public count of an open campaign with a published page and a visible counter, its goal, and the latest signatures, sign-ups or gifts of the past fifteen minutes: how many seconds ago each was and what a gift was worth. No name, no id, no moment. The site reads it through the memory of rule 11 at an address of its own that a cache may keep as long as that memory does, so a hundred visitors cost one count. A script rolls the rounded count to the real one and says what comes in, in one line: "Someone just signed". The figure is never above the server's and never goes down. An act shows a minute after it happened, so acts show at their own pace; whoever arrives from elsewhere sees the latest one again, once. A line is said only when the acts in it are together exactly what the count rose by, and only where the bar keeps its height with it. The bar stands still under a pointer or focus, in a hidden tab, once paused with its button (WCAG 2.2.2; the choice is kept in the browser) and after ten minutes. With reduced motion only the figure changes. Without a script the rounded count stands there. Names of people are a later decision.

## Examples

- **Petition and event.** A petition bar is on from 1 January and follows its campaign. An event bar begins on 10 January and follows an event on 14 January at 20:00. Visitors see the petition, from the 10th the event, and from the 14th at 20:00 the petition again.
- **Closed early.** The petition is handed over and the editor closes the campaign on 20 January, before its closing date. The next page that is read has no bar.
- **One language.** An article is published in Dutch only. Its bar shows on the Dutch pages; the English pages show the next bar that has something to say there, or none.

## Rejected alternatives

- **A placement in the navigation document** (ADR 036 rule 4): switching a bar on would publish a half-finished menu with it.
- **A zone of blocks, like the pre-footer**: too free for one line, and a form in it would make every page of the site `no-store`.
- **A field in the site settings**: no plan ahead and no second bar.
- **A sticky bar**: with the header it takes a fifth of a phone screen, and it needs a close button that remembers the choice in the visitor's browser.
- **A priority per bar**: one more thing to manage, and wrong as soon as someone forgets it. The begin already says what is newest.
- **A job that switches bars on and off**: a late worker would show a closed petition, and the state would be stored twice.
- **An open connection per visitor for the live count**: thousands of them on a busy day and all of them again after an update, for seconds of freshness that rule 13 gives away on purpose.
- **Counting up from zero**: a movement that stands for nothing.
- **Remembering in the browser what a visitor has seen**: the referrer says whether someone arrives, without storage.

## Consequences

- Migration 0113 adds one table, `site_announcements`, with forced RLS. The target is a column with a foreign key and the period is columns, so the database refuses an address without an end and an end before its begin.
- `publishedTargets` (ADR 036) also returns when an event starts, and campaigns can be read by several landing pages at once, so resolving takes a fixed number of queries.
- The bar on the site, with rules 7, 10 and 11, came in a change of its own; the admin screen and the switch per page in the editor follow.
- Migration 0130 adds two indexes, on participations by confirmation and on paid payments by payment, so the latest few of a campaign cost no sort. ADR 038 rule 7 still holds on landing pages and cards: only the bar rolls.

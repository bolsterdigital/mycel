# ADR 047 - A site can be closed: visitors get one fixed page, its team views it with a pass

- **Status**: accepted
- **Date**: 2026-12-28
- **Builds on**: [ADR 002](002-single-postgres-rls-tenancy.md) (tenant context, RLS), [ADR 009](009-accessibility-standards-and-mcp-first.md) (HTML first, every operation for agents), [ADR 010](010-forms-and-mailing-built-in.md) rule 8 (unsubscribing always works), [ADR 011](011-background-roles-and-outbox.md) rule 1 (what may be read before a tenant context), [ADR 014](014-tenant-hostnames-and-routing.md) rule 4 (operator cookies stay on the platform origin), [ADR 015](015-entitlements-as-data.md) (the hoster's rights), [ADR 035](035-operator-erasure.md) (an erased operator reaches nothing), [ADR 037](037-launch-checklist.md) (the checklist advises)
- **Supersedes**: nothing. It amends ADR 015 rules 2 and 7 and the wording of ADR 037 rule 6; both files say so.
- **Rule 5 refined**: 2027-01-02, with the bar of rule 11. A pass begins on an open site too, by the same steps and behind the same locks. There it turns no reader away: whoever the admin does not know as a signed-in member goes back to the page they asked for, without a pass and without meeting a login, and a code that does not work ends on that page as well. A member whose login lacks the second step the site asks for (ADR 015 rule 10) is told so, as on any screen of the admin. The admin's own links to the site begin a pass, and a member may send such a link to anyone. On a closed site nothing changes. The original wording is retained below.
- **Rule 6 refined**: 2027-01-02. On an open site only a page asks for the pass, and only when the browser sends its cookie. Markdown, feeds and files are the same for everybody there and keep their time in a cache. A pass that ended, or a cookie that never was one, gets what a visitor gets. The original wording is retained below.
- **Rule 11 added**: 2027-01-02. On an open site a member saw a mistake on a page and had to find that page again in the admin. The pass is what tells a member from a visitor on the site's address, so it now carries the way back.

## Context

A site in Mycel is reachable by everyone from the moment it has a hostname. An organisation that builds its site over weeks has no way to keep it to itself, and a hoster who gives someone a site to try has no way to keep it from being a public site on the hoster's domain. The admin's preview shows one item, not the site: no menus to click through, no form to try.

The hard part is not hiding pages. It is that a site has many addresses besides its pages (Markdown, feeds, a site map, share cards, form posts, the read API), that some of them have to keep working for people outside the team, and that a team member has to see the site on an address where they have no session.

## Decision

1. **Two layers decide, and both have to say yes.** The site has a setting, `visibility`: `public` or `closed`, changed by an administrator (`tenant:admin`) with `tenant.visibility.update`. The hoster has a right, the entitlement `public_site`, on by default. A site is open when the setting is `public` and the right is on. Closing always works. Going public without the right is refused as every switched-off feature is: ask your host.

2. **Whoever creates a site chooses.** The platform API and the CLI take the first visibility with the tenant, `public` unless said otherwise, so a site can be closed from its first second. A site that never chose is public; no existing site changes.

3. **A closed site is closed unless a route is named.** One gate stands before every route on a site's address, before anything of the site is read, for every representation and every method, a form post and an address that does not exist included. It answers with one fixed page: status 403, `no-store`, `noindex`, in the visitor's language among those of the product. The page holds nothing the site filled in: no name, logo, colour, language, or whether the address exists. The read API answers a visitor with the 404 of an unknown site; a key of the site reads as before. A hostname that is not the primary still redirects to the primary (ADR 014), which shows that both names belong together and nothing else.

4. **What stays open is a short list in code, each with its reason.** The signed links of mail that was already sent (confirming, unsubscribing, the provider's own unsubscribe button, a giver's own gifts), because they are somebody's right and not the site's content; the images in that mail; the two addresses of the pass; and the installation's `security.txt`. The pages among them drop the site's name, menu, logo and theme, and none of them answers as Markdown: that is read by address, so a page of the site with the same address would come out. Media stays reachable by its unguessable id, as it is for a mail; closing a site does not make a file secret whose address someone has. A test compares the list with the routes on disk, so a new route is closed until somebody names it.

5. **A member views the site with a pass that the browser that began it alone can get.** The fixed page has one button. The site puts a random secret in a cookie of that browser and sends its hash to the admin. There the ordinary login and membership decide, whatever the member's role. The admin answers with a code that works once, for one minute, and only next to that secret. The site then sets the pass: a random token in a cookie of the site's own host, `HttpOnly`, with the `__Host-` prefix so a neighbouring site under the same domain cannot plant one, stored hashed, for twelve hours. A forwarded link with a code is worth nothing in another browser, and neither is a start someone else sent. One operator has at most five passes per site; a newer one ends the oldest. The path to come back to stays in the browser's cookie and never travels to the admin.

6. **A pass shows the site and is nothing else.** It is no operator session and carries no capability: its holder is an anonymous visitor to every use case, signs a petition as a visitor would and sees restricted content as a visitor does. It ends after its time, with the membership (a foreign key), and with the operator's erasure. Every answer to its holder is `private, no-store`.

7. **Issuing and using a pass falls outside the Invoker, like a session.** It is authentication, not an operation on the site: it has no use case, no MCP tool and no audit row. That is also why a suspended site that is closed stays viewable for its team, as its admin and its export do, while it stays closed to everyone else.

8. **Closed is closed within thirty seconds.** The setting and the right are read with the hostname, from an entry each web process keeps for at most thirty seconds. The process that handled the change forgets it at once; another process and a change by the hoster follow within that time. A page a browser or a shared cache took while the site was open may live there for the time its own headers gave it, at most eleven minutes for a page and longer for a file with a hashed name. Closing is for a site that is not ready, not a way to call back what was public.

9. **Switching the right off closes an open site.** That is an exception to ADR 015 rule 7, which keeps published content readable when a limit is passed. The right to be public is what the rule would otherwise protect, so it cannot be taken without closing the site. Nothing is deleted, the team keeps viewing and exporting, and the site's own setting stays what it was: with the right back on, a site that was public is public again.

10. **The admin says so on every screen.** While a site is not open, one standing line says that only the team sees it, with the button that arranges the pass. The Domains screen holds the switch; closing asks first. The launch checklist has a step for it that reads the state. The checklist still advises only: going public does not consult it (ADR 037 rule 6).

11. **Under every page its holder has the team's bar.** It leads to the edit screen of this page, where the page has one, and to the admin; it says that nobody else sees it; and it can be put away. It edits nothing and grants nothing: the site names the page to the admin by its public address, and the admin looks up what that is and decides again who may open it. Every link to the site in the admin begins a pass, so the bar is there on the first page a member opens from it, and a bar that was put away is back then; otherwise it stays away in that browser for as long as the pass lasts. It works without JavaScript, speaks the language of the page and has the same colours on every site. Only the answer to a pass holder has it: a visitor's page is to the byte what it would be without the bar, with the same validator and the same time in a cache.

## Rejected alternatives

- **A password in the reverse proxy**: one password for everyone that nobody can end for one person, set by whoever runs the server, and it closes the unsubscribe links with the rest.
- **Reusing the reader's sign-in link**: a reader is somebody the site has a relation with, with access of their own; a team member who looks is not one, and would show up among the readers.
- **Only the admin's preview**: it shows one item at a time, not a site.
- **The operator's session cookie on the site's address**: ADR 014 rule 4. Sites render other people's content on their own domains.
- **A signed code alone, without the browser's secret**: whoever receives the address within its minute is in.
- **A list of what to close**: the route nobody thought of would be the open one.
- **A 404 or a 200 for the fixed page**: the first hides from the team's own monitoring that the site is there and closed; the second can be indexed.
- **A bar in every page that a script uncovers for the team** (rule 11): the way to the admin would be in every visitor's page, and a member without JavaScript would have no bar.
- **Asking the admin from the page whether somebody is logged in** (rule 11): a cookie of the admin would have to travel with a request from a site, which ADR 014 rule 4 rules out and browsers increasingly block.
- **The login for whoever opens the admin's link to an open site** (rule 5): the page is public, and its reader has no account. The site cannot tell them from a member beforehand, since the admin sends no referrer.

## Consequences

- Migration 0117 adds `site_visibility` (a row only where someone chose) and `site_passes`, both with forced RLS. The authentication role reads the first with the hostname; the janitor removes passes that ended. The export carries the setting and not the passes.
- Every request to a closed site with a pass cookie costs one read by index; an open site costs nothing extra.
- A monitor that expects 200 or 404 from a closed site has to expect 403.
- Mail from a closed site still goes out: a member who tries a form gets the real confirmation, and its link works.
- Migration 0137 keeps on the pass whether its holder put the bar away (rule 11). A page of an open site costs one read more for a browser that sends the cookie of a pass, and nothing for any other.
- A page this browser took as a visitor could come back from its own cache without the bar, so entering empties what it kept of the site. A shared cache in front of a site may still hand a member the copy it kept for visitors, without the bar; it never keeps a page that has one.

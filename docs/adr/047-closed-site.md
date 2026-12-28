# ADR 047 - A site can be closed: visitors get one fixed page, its team views it with a pass

- **Status**: accepted
- **Date**: 2026-12-28
- **Builds on**: [ADR 002](002-single-postgres-rls-tenancy.md) (tenant context, RLS), [ADR 009](009-accessibility-standards-and-mcp-first.md) (HTML first, every operation for agents), [ADR 010](010-forms-and-mailing-built-in.md) rule 8 (unsubscribing always works), [ADR 011](011-background-roles-and-outbox.md) rule 1 (what may be read before a tenant context), [ADR 014](014-tenant-hostnames-and-routing.md) rule 4 (operator cookies stay on the platform origin), [ADR 015](015-entitlements-as-data.md) (the hoster's rights), [ADR 035](035-operator-erasure.md) (an erased operator reaches nothing), [ADR 037](037-launch-checklist.md) (the checklist advises)
- **Supersedes**: nothing. It amends ADR 015 rules 2 and 7 and the wording of ADR 037 rule 6; both files say so.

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

## Rejected alternatives

- **A password in the reverse proxy**: one password for everyone that nobody can end for one person, set by whoever runs the server, and it closes the unsubscribe links with the rest.
- **Reusing the reader's sign-in link**: a reader is somebody the site has a relation with, with access of their own; a team member who looks is not one, and would show up among the readers.
- **Only the admin's preview**: it shows one item at a time, not a site.
- **The operator's session cookie on the site's address**: ADR 014 rule 4. Sites render other people's content on their own domains.
- **A signed code alone, without the browser's secret**: whoever receives the address within its minute is in.
- **A list of what to close**: the route nobody thought of would be the open one.
- **A 404 or a 200 for the fixed page**: the first hides from the team's own monitoring that the site is there and closed; the second can be indexed.

## Consequences

- Migration 0117 adds `site_visibility` (a row only where someone chose) and `site_passes`, both with forced RLS. The authentication role reads the first with the hostname; the janitor removes passes that ended. The export carries the setting and not the passes.
- Every request to a closed site with a pass cookie costs one read by index; an open site costs nothing extra.
- A monitor that expects 200 or 404 from a closed site has to expect 403.
- Mail from a closed site still goes out: a member who tries a form gets the real confirmation, and its link works.

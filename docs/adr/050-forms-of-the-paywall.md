# ADR 050 - The form of a paywall is a message; only an article's access closes its text

- **Status**: accepted
- **Date**: 2027-01-01
- **Builds on**: [ADR 016](016-readers-access-and-paywall.md) (readers, access per item, no paywall made of styling), [ADR 018](018-precise-editorial-operations.md) rules 5 to 8 (capabilities, explicit teaser, every representation, caches), [ADR 028](028-durable-content-bulk-plans.md) (bulk plans), [ADR 045](045-announcement-bar.md) rule 7 (an item that keeps the bar off)
- **Supersedes**: the part of ADR 016 rule 4 that counts metered articles in "a first-party functional cookie plus the reader session". Counting is in the browser only (rule 6). The rest of that rule stands.

## Context

A newsroom wants to choose how it asks readers to sign up or pay: not at all, with a message they can close, with a message after a number of free articles, or with a wall. Today an article is open or hard closed, and the prompt stands where the text was cut.

The danger is in the word "paywall". A message that darkens an open article and a wall that keeps text back can look the same and are not the same. If one setting of the site decided both, changing how the message looks could open every paid article, or a newsroom could believe that text is safe while it is in the page. ADR 016 rejects a paywall that only styles text away, and that stands.

## Decision

1. **Two questions, two places.** Who may read an article is its `access` (ADR 016 rule 3), on the published revision. How the site asks is the site's setting `paywall`. No access decision reads the setting, and the setting changes no published article. So going from hard to soft opens nothing, and going from soft to hard closes nothing by itself.

2. **The setting has one of four forms.**

   | Form       | On an open article                                                                                    | New articles start as                  |
   | ---------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------- |
   | `none`     | Nothing                                                                                               | open                                   |
   | `closable` | The message appears after some reading, and "Read on" closes it                                       | open                                   |
   | `metered`  | The same place, without "Read on", once this browser has read the free articles of the calendar month | open                                   |
   | `hard`     | Nothing                                                                                               | closed, with the access the site chose |

   A closed article always shows the hard wall, whatever the form. `closable` and `metered` are soft: an invitation on an article that is public everywhere.

3. **Hard is written on the article.** With the form `hard` the setting also holds an access level (`members`, or `tier` with its tiers) and a teaser. `content.item.create` copies them onto a new article whose input names no access; from then on they belong to that article. An editor or a key that names `public` gets an open article. Existing articles keep what they have. The admin says how many are open and how many closed, and closing or opening them is a bulk plan that lists them and is carried out by someone with `content:publish`.

   While building it (2027-01-02): a newsletter edition is an article in the model and starts open, because a closed one cannot be mailed (ADR 042). The teaser never puts a whole new article in front of the wall: one of a number of blocks leaves the last block behind it, and an article that arrives with a `paywall` block closes there.

4. **An article can stay out of it.** `paywall: false` on an open article shows no message there and does not count as one of the free articles. The model refuses it on a closed article, so nobody can read it as "this one is open".

5. **The soft message is HTML on the page, the same for everyone.** It is a `section` with a heading, in the page after the article's text. Without JavaScript it stays there as an ordinary block and the whole article is readable. With it, a script moves the section to the paragraph boundary about a third into the text, and when the reader gets there:
   - a `closable` message comes up from the bottom edge while the article behind it darkens. Focus does not move and the page keeps scrolling. In the order of the page the message comes at that paragraph, so a keyboard and a screen reader meet it where they are. "Read on", Escape, a press on the article, and moving past the message with Tab close it. Someone who only scrolled has no place for the keyboard yet: their first Tab goes into the message, since it would otherwise start at the top of the page and close it;
   - at the limit of `metered` the script hides the text after the boundary and the message stands there, in the flow of the article, as the hard wall does. What the eye cannot read is not there for a screen reader either. The header, the navigation and the footer stay reachable, so nothing traps anyone;
   - in those two cases the last readable lines darken only as the message scrolls up past them. They are at full contrast when a reader first reaches them, and again after scrolling back;
   - with reduced motion nothing slides or fades: a `closable` message and its dark are there or not, and the other two have no dark;
   - a `closable` message that would take more than three quarters of the window (a small screen, large text) stands in the flow too and covers nothing.

   It waits until an open consent banner is answered. It never appears on load, and never on an article too short to have a boundary with text after it.

6. **Counting happens in the browser and stays there.** One entry in `localStorage` per site holds the month, the ids of the articles read past the boundary this month (never more than the limit, 1 to 20), when the message was last closed, and two separate marks: this browser signed up for the newsletter or signed in, and it signed in as a reader who holds a paid tier. Reading an article twice counts once. Nothing of it is sent, logged or measured, and no server code reads it. Closing a `closable` message keeps it away for 30 days. Signing up or signing in keeps it away for a year.
   - **What opens a `metered` article is the site's choice** (the maintainer, 2027-01-01), `opensWith` in the setting. With `newsletter`, where every site starts, the first mark is enough: signing up or signing in opens the article at once, and for a year. With `subscription` only the second mark opens it. Signing up still works there and the message says that it does not open the article; the subscription stands first and the newsletter last, as on the hard wall. Signing in with an account that holds no paid tier opens nothing either, since anyone can make one.
   - **The second mark** is set by the reader's own page after signing in, which is personal and already knows the grants; a tier given as `comp` or `gift` counts. The article page learns nothing about the reader. The mark holds for a year and is not withdrawn when the membership ends, until that reader's own page is opened again in this browser. That is accepted, because the text is public.
   - **Changing the choice** works from the next page view, in both directions, because the marks are kept apart.
   - **`subscription` stays soft.** It changes what the message asks, not who can read the text. Who wants the text itself to be paid for closes the article.
   - **Cleared storage, a private window, another browser**: the count starts again. That is accepted, because the text is public. We take no fingerprint and no address to prevent it.
   - **Storage refused**: every article is the first one; `metered` shows nothing.
   - **Consent**: remembering a closed message and a free sample that the visitor asked to read is treated as functional, so no banner. The French regulator names the sample of a paying site as exempt; we found no such sentence from the Dutch one. The admin therefore names what is kept in the browser, so a site can put it in its privacy statement.

7. **Caches, search engines and other outputs.**

   | Output                                   | Open article, soft form                                                     | Closed article                                |
   | ---------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------- |
   | HTML                                     | Whole text and the message; shared cache as now, the message is in the ETag | Teaser and the wall; ADR 018 rule 8 unchanged |
   | JSON, Markdown                           | Whole text, no message                                                      | Teaser                                        |
   | RSS, Atom, cards, newsletter, `llms.txt` | As now                                                                      | As now: title and summary, or left out        |
   | Structured data                          | `isAccessibleForFree: true`, which is what every crawler gets               | `false`, naming the wall                      |

   The page does not depend on who asks, so it reads no cookie and does not vary. A crawler gets what a visitor gets.

8. **What the message offers comes from what the site can do.** Up to three things, each only when it works:
   - **the newsletter**: a signup form the site chose. A form with only an address and its consent stands in the message itself. The page carries no timing token for it, which would make every article uncacheable; the script asks for one when the message opens. Without JavaScript, or for a longer form, it is a link to a page with the form;
   - **the subscription**: a link to the page of a tier that sells (ADR 016, 2026-11-18). It says "Become a member" only while the site can take a payment. Otherwise it says "See the subscription";
   - **signing in**, for who already has an account, when the site has closed articles.

   While building it (2027-01-02): signing in is also offered when the site has a subscription to sell and no closed article, because whoever holds it has no other way to end the message in a new browser. The form in the message has a page of its own, `/_forms/<id>`, which exists only for the form the site chose: a link there works on a site that has no page with the form. A newsletter edition shows no message; it has its own signup and mostly readers who have one. On a page with a tag manager the message links to that page too, since a tag manager and a field for an address never share a page (ADR 022).

   On a message one can close (2027-01-02), signing in stands under the line with the other offers instead of on top, and "Read on" shares the row of the logo: with everything a site can offer the message is then still a sheet on a phone (rule 5). At the limit and on the hard wall signing in stays on top.

   Title and text are the site's own per locale, with a proposal from the catalogue. The hard wall has words of its own, puts the subscription first and the newsletter last, since that does not open the article, and never has "Read on". Without anything to offer a soft form cannot be switched on, and `opensWith: subscription` cannot be chosen without a subscription to offer. While the site cannot take a payment that choice is allowed and the admin says what it means: after the free articles a new reader waits for the next month.

9. **A site that cannot take a payment says so before anyone fills in a form.** `form.get` reports for a membership form whether a payment can start now: the site may take money, and it has an active payment connection. While it cannot, the page still shows the tier and its prices, says that subscribing is not possible yet, and shows no field or button to pay. An installation with the fake provider keeps its trial checkout, which says it is one.

10. **A key for one site can set all of this.** `site.paywall.get` asks for `content:read` and `site.paywall.update` for `content:publish`, because it changes the public site at once. A key the hoster issued for one site holds both. Tiers, a membership form and the page with it ask for nothing more than that key has. Connecting a payment account stays with `connections:configure` and `connections:credentials`, which it does not have.

11. **The admin says what a visitor can read, in plain words.** Beside each form stands who can read the text, including that a soft form leaves it readable for search engines, for other software and for anyone without JavaScript. Only `hard` uses the word "closed".

## Examples

- **From hard to closable.** A site with 40 closed articles changes its form. They stay closed and still show the wall. The next new article starts open.
- **Metered, three a month.** Noor reads three articles past the boundary. On the fourth the text stops there and she is offered the newsletter. She opens the third again and reads it whole. She signs up and the fourth opens. On a site that chose `subscription` she would get the newsletter and the fourth would stay shut until she is a member or the month ends.
- **The same article in a feed reader.** It shows the title and summary, as it does for every article, and its link opens the page.
- **A demo site without a payment account.** The message offers the newsletter and "See the subscription". That page shows € 5 per month and "You cannot subscribe here yet".

## Rejected alternatives

- **One setting that decides both**, with `hard` closing everything that is not marked open: one change of form would open or close the whole archive, and the safety of each article would hang on a row outside its revision.
- **Counting on the server**, by cookie, address or session: every open article becomes a personal response outside the shared cache, and we would hold who read what.
- **The newsletter always enough, or never**: the first takes a choice from a newsroom that lives on subscriptions, the second loses the addresses of the people who read most. Each is right for some site.
- **Any sign-in enough with `subscription`**: an account is free, so the choice would mean nothing.
- **A cookie for the count**: sent with every request while nobody at the other end needs it.
- **Keeping the text back after the free articles**: that is a hard wall with a counter a visitor can reset, and it needs the server to count. A site that wants the text closed closes it.
- **Marking metered articles as not free in structured data**: every crawler and visitor gets the whole text, so it would not be true.
- **A modal `dialog`**: it takes the focus of someone who was only reading, and at the limit it could not be closed. Dimming without hiding was rejected for that case too: a screen reader would read on where others cannot.
- **Locking the scroll**: it breaks zoom and large text.
- **A `paywall` block to place the message in an open article**: the block means "closed from here" (ADR 018 rule 6), and it must keep meaning only that.
- **The form with its token in every article**: no article could be cached.
- **The word "subscribe" on a site that cannot take a payment**: the visitor finds out after filling in the form, which is what happens today.

## Consequences

- A migration adds `paywall` and its version to `site_settings`; every site starts at `none`. It travels with export and import like the other settings. `paywall: false` is an optional field of a document and needs no migration.
- Nothing in `hasAccess`, `accessProjection` or the session changes. The conformance test that no closed text appears in any output runs for every form of the setting.
- The newsletter form gets a small public route that gives a fresh token for a form the site's message names. It gives no more than a page with the form gives today, and the limits on sending a form stay as they are.
- Browser tests walk each form at 320 and 1280 px, by keyboard alone, with reduced motion and without JavaScript, under the same axe and layout gates as every public page. The Lighthouse contract holds with the message on.
- A reader who knows how to read the page source reads a soft article. That is the meaning of soft, and rule 11 makes the newsroom read it before choosing.
- How often the message showed or worked is not measured. That would be a decision of its own, without a record per person.

# The examples of a new site

A new site can start as a small, finished campaign instead of an empty one: pages, a menu, a petition, news, a signup, colours and photos for its topic, all of it ordinary content the organisation then makes its own. This page is for whoever asks for that (a hoster) and for whoever adds a topic or a language.

The code is `packages/core/src/starter/`; the photos are `packages/api/starter/`; the job is `starter.place` ([jobs.md](jobs.md)).

## Asking

```sh
mycel tenants create wilg 'Vrienden van het Wilgenpark' nl --closed
mycel tenants starter wilg --file start.json
```

The command puts the site in the queue, waits until the worker is done and says how it went; its exit code is 0 only when the examples are there. In the production stack the file comes in through standard input:

```sh
docker compose run --rm -T worker mycel tenants starter wilg --file /dev/stdin < start.json
```

A hoster's own software asks over the platform API: `POST /platform/tenants/:id/starter` answers at once, and `GET /platform/tenants/:id` says how far it is and where to send people ([platform-api.md](platform-api.md#filling-a-new-site)).

The file, or the body of that request, is a JSON object (`StarterInput` in `model.ts`). `name` and `locale` default to the site's own.

| Field          | Value                                                                                        | What it does                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `name`         | up to 200 characters                                                                         | the title of the home page and of the footer                                                 |
| `locale`       | one of the site's languages                                                                  | the language of the examples; there must be examples in it                                   |
| `topic`        | `nature_climate`, `housing_neighbourhood`, `care_welfare`, `equal_rights`, `other` (default) | the words, the photos and the colours                                                        |
| `organisation` | `association`, `residents`, `union_party`, `newsroom`, `company`                             | who the about page introduces: a board, a newsroom or a team                                 |
| `goals`        | any of `petition`, `news`, `newsletter`, `donations_later`                                   | which parts the site gets; all three when none is named. `donations_later` makes nothing yet |
| `website_plan` | `first`, `replace`, `beside`                                                                 | `replace` adds a paragraph about old addresses                                               |
| `texts`        | a filling (below)                                                                            | the site's own words instead of the topic's                                                  |
| `pack`         | `campaign` (default)                                                                         | the set of pages; one exists                                                                 |

A request is refused when the site already has a page, an article or a form of its own (`conflict`), when it is suspended, and when there are no examples in that language (`invalid_input`, which names the field). Today there are examples in Dutch, about every topic.

## What a site gets

| Page                               | When       | Contents                                                                                                      |
| ---------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------- |
| Home (`index`)                     | always     | with a petition: its button and its counter; without: what the organisation is. Then the news, and the signup |
| Petition                           | `petition` | the text, the demands and an open campaign with a goal of 250 signatures                                      |
| News, with two articles            | `news`     | an overview of every article                                                                                  |
| About                              | always     | what the organisation is, and its board, newsroom or team                                                     |
| "Make this site yours", an article | always     | what to change first; it stands among the news, or by itself on the home page                                 |

The main menu and the button in the header hold only what the site has. No example speaks of a part that is not there. Four photos go into the library with their maker, source and licence. With their renditions they take 2 to 7 MB of the site's storage, depending on the topic. The pack fits a small plan: it uses no donations, no domain and no right to be public. The site keeps the visibility it had: a closed site stays closed ([entitlements.md](entitlements.md)).

## How far it is

One row per site, `site_starter` (migration 0119), read with `ctx.starter.get()`:

| State    | Means                              | Asking again                                                         |
| -------- | ---------------------------------- | -------------------------------------------------------------------- |
| no row   | never asked                        | puts it in the queue, on an empty site                               |
| `queued` | the worker has it, or will         | changes nothing                                                      |
| `placed` | everything is there                | changes nothing, whatever the site did with it since                 |
| `failed` | three runs in a row did not finish | puts it back in the queue; what is there stays and the rest is added |

The row says which pack, language and topic, when it was asked and settled, and when each of the [first steps](#first-steps) was first found done. It holds no answers and nobody's name. Whoever asked, a request that puts the site in the queue leaves one row in the site's audit log, `platform.starter.request`; a request that changes nothing, or is refused, leaves none. What was asked travels in the payload of the job, which is deleted with it: thirty days after it finished (`JOBS_RETENTION_DAYS`). The row goes along in an export and with the removal of a site.

A site that [a hoster's own software filled](#a-site-a-hosters-software-filled) reads as `placed` with the pack `hoster`, and asking is refused (`conflict`).

## How it is placed

The worker runs `runStarter`, one site at a time per worker, in a pool of its own, so that a new site does not wait behind an export. On a shared server that takes one to two minutes (64 seconds with four cores for the worker, 108 with two), nearly all of it scaling the photos. Of two sites asked for at the same moment the second waits for the first, so it takes almost twice as long from the request (57 seconds against 32, on two cores faster than a server's). A worker held to 384 MB of memory needs `MALLOC_ARENA_MAX=2` in its environment: with it, it held 300 to 350 MB after four and five sites in a row, and without it, it was killed for its memory at the first or the second. It sends the same use cases an editor's work goes through, so every check applies and the audit log has a row for each command. Their sender is `{ "kind": "system", "job": "starter" }`; the latest revision of an example nobody touched has that actor, and that is how an example is told from the site's own work.

Every command is its own transaction. A run that breaks off leaves what it made, and the next one finishes it: it finds pages by their address, forms and photos by their name, and fills only a draft that the starter itself left behind. A page a person changed in between stays as that person left it. After three runs the row says `failed`, the error goes to the error tracker, and the job ends, so that a new request gets a new job.

## Label and clearing

A page or article stays an example while the starter, or a key of the hoster, sent every revision of it. Nothing marks it: one save by a person, by a key the site made or by an agent with one, and it is the site's own. In the lists of the admin an example carries the label "Example", the home page too. The page with the archive of the newsletter has none, because it came with the signup form and belongs to that. The launch checklist warns while there is an example left; it does no more than that ([ADR 037](../adr/037-launch-checklist.md)).

`content.example.list` names the examples, each with what clearing does to it. `content.example.delete` does exactly that, in one transaction, to the ones the caller names. When something changed in between it answers `conflict` (`content.example.changed`) and nothing has happened. The screen "Clear the examples" shows the first and posts the second. The Domains screen asks about the examples before a closed site goes public and leaves the answer to the administrator.

| What                                        | What clearing does                                                                                                                                                                                                                                                                      |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An example that nothing else needs          | Goes to the trash ([ADR 030](../adr/030-content-deletion-is-a-trash.md)), from where it can come back                                                                                                                                                                                   |
| Lines in a menu that lead there             | Go too, in the menu that is live and in the draft                                                                                                                                                                                                                                       |
| The home page                               | Always stays. While it is an example itself, whatever would lead nowhere goes: the button in its header, the card of the petition, the news, and in any other block the button or the link, while its words stay. The starter sends that revision, so the home page still is an example |
| The zone above the footer                   | Goes like any other example, and is no longer placed                                                                                                                                                                                                                                    |
| The petition                                | Closes and is archived, which cannot be undone. Its form stays, since no use case deletes a form, and so does everyone who signed                                                                                                                                                       |
| An example that something of the site needs | Stays, with the reason: `linked` (a page or article of their own, or an example that stays, leads to it, named in `by`), `campaign` (someone changed the petition itself), `menu` (other lines hang under it), `announcement` (a bar that is on leads to it)                            |

## A site a hoster's software filled

A hoster can fill a site with software of its own instead of asking for these examples, with [a key for that one site](platform-api.md#a-key-for-one-site). Until somebody saves it, what such a key placed is an example like ours: the same label, the same clearing, the same warning in the launch checklist. That goes for every key the hoster issued, also after it ended, over the API and as an agent.

When the first page of the site came from such a key, the site came filled, and has [first steps](#first-steps) too. Nobody has to say that the software is done. The row in `site_starter` (pack `hoster`, no topic, migration 0129) is made when the first step gets its moment; until then the same answer follows from the content. A key that places a page on a site with work of its own makes that page an example and gives the site no steps.

| Different from our examples | How                                                                                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `branding`                  | Done as soon as there is a logo. The software chose the colours for this organisation, so there is no colour of ours to replace                            |
| `petition` and `signature`  | About the first petition from before the last key ended                                                                                                    |
| A petition somebody set     | A campaign does not say who changed it, so the audit log does. Does that no longer reach back far enough (`AUDIT_RETENTION_DAYS`), then the petition stays |

Keys do not go along in an export. On the installation that imports the site, what the software placed and nobody saved is the site's own; the moments of the first steps do go along.

## First steps

The dashboard of a site that came filled opens with what a team does first to make it its own (`steps.ts`). Nobody ticks a step off; each follows from the site itself.

| Step        | Done when                                                               | Shown to                  |
| ----------- | ----------------------------------------------------------------------- | ------------------------- |
| `view`      | a member of the team saw the closed site; an open site has no such step | everyone                  |
| `branding`  | there is a logo, and the main colour is no longer that of the topic     | who writes content        |
| `petition`  | somebody saved the example petition                                     | who writes content        |
| `signature` | somebody signed it, and confirmed                                       | everyone                  |
| `team`      | there is a second member, or an open invitation                         | the site's administrators |
| `examples`  | nothing is left that clearing would take away                           | who writes and publishes  |

A site without a petition has neither `petition` nor `signature`, and neither has one that cleared it away unused.

**What was done stays done.** The view of a closed site, a signature, a colleague and a logo can go again, so the moment a step was first found done is kept on the row, in `steps`. Whoever looks keeps it: the dashboard, and the hoster who reads the site ([platform-api.md](platform-api.md#filling-a-new-site)). It is therefore at most one look later than what it is about. Only `view` is kept at the moment itself, since nothing of it is left a day later.

**When it goes.** The block is gone once every step is done. A member can hide it before that, for themselves alone (`tenant_memberships.first_steps_hidden`, which is not in an export). The use cases are `tenant.first_step.list`, `tenant.first_step.complete`, which keeps the moments, and `tenant.first_step.update`, which hides the steps or brings them back.

**A manual beside them.** With `ADMIN_MANUAL_URL` every step links to the hoster's own manual, in a new tab. The setting is one address: `{topic}` becomes the word of the step in the table above, and `{locale}`, for a manual in more than one language, the language of the admin (`nl` or `en`), as in `https://docs.example.org/{locale}/{topic}`. The manual needs a page for each of the six words. Without the setting there are no such links.

## Adding a topic or a language

A topic has two halves. **The look** (`topics/<topic>.ts`, named in `TOPIC_LOOKS`) is its palette, its photos with maker, source and the point that stays in view when a frame has another shape than the photo, and which page opens with which photo. The type and the chrome are the same for every topic (`coloured` in `topics/look.ts`). **The words** (`<language>/<topic>.ts`, named in that language's `topics`) are a `StarterFilling` and a file name and alt text per photo. What a language says about joining in, whatever the topic, stands once in `<language>/shared.ts`. A topic without a look, or without words in a language, does not compile. `StarterFilling` is the one shape for ours and for a site's own `texts`: it holds each text to the length its place was designed for and refuses a link, a mail address and a phone number.

Begin with the photos: they decide the colours. Every text pair of the palette reads at Lc 75 (APCA) and at 4.5:1 (WCAG); a theme below the second is refused, the first is yours to measure. The words name no place and no person and give no number that may not be true, because a site may publish them as they are.

A photo is CC0 or your own work, 1600 pixels wide and at most 200,000 bytes, as `packages/api/starter/<topic>/<photo>.avif`, with a row in [`packages/api/starter/README.md`](../../packages/api/starter/README.md). A new language is a new `StarterCopy` in `<language>/index.ts`: a language is there whole or it is refused, never half in another one.

`pack.test.ts` places every topic with every combination of parts and checks each text; `packages/api/src/tenants/starter.test.ts` checks every photo. The browser suite walks every page of a filled site (`apps/web/e2e/lib/starter/new-site.ts`), and `scripts/compose-proof.sh` has the worker of the image fill one. Neither does so for every topic, since the pages are the same: look at a new one yourself, wide, narrow and dark.

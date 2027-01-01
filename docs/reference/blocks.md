# Blocks

<!-- Generated from the block registry by apps/web/src/lib/editor/block-docs.ts. Do not edit: run `npm run docs:blocks`. -->

Every block type a page or article can hold (ADR 004, ADR 013 rule 2, ADR 020), as `packages/core/src/content/block-types.ts` defines it: its props as the admin edits them, its enumerated values and its examples. A block is stored as `{ id, type, version, props }`; agents and the API write the same props through the block operations (`content.block.insert`, `move`, `remove`, `update`, `split_insert`). The JSON Schema of every type is in `/openapi.json` and the MCP tool list.

The **label** is the English admin copy. **Presence** says whether a published block needs the field. A localised field holds one value per locale of the document. Publishing a locale needs a value for every required field and for optional fields that require a translation once filled. Social conversation links may stay empty in any locale.

## `heading` (Heading)

Version 1.

| Prop   | Label | Kind           | Presence |
| ------ | ----- | -------------- | -------- |
| `text` | Text  | localised text | required |

Examples: `heading`.

## `signup-form` (Signup form (old))

Version 1.

| Prop     | Label   | Kind                | Presence |
| -------- | ------- | ------------------- | -------- |
| `formId` | Form id | form reference (id) | required |

Examples: `signup-form`.

## `rich-text` (Text)

Version 1.

| Prop      | Label | Kind                                                    | Presence |
| --------- | ----- | ------------------------------------------------------- | -------- |
| `content` | Text  | localised rich text (Markdown subset in the no-JS form) | required |

Examples: `rich-text`.

## `paywall` (Paywall)

Version 1.

No props.

Examples: `paywall`.

## `image` (Image)

Version 1.

| Prop                          | Label                       | Kind                                                          | Presence                   |
| ----------------------------- | --------------------------- | ------------------------------------------------------------- | -------------------------- |
| `mediaId`                     | Image                       | image (media id)                                              | required                   |
| `decorative`                  | Decorative (no description) | yes or no                                                     | required                   |
| `alt`                         | Description (alt text)      | localised text                                                | optional (null when empty) |
| `caption`                     | Caption                     | localised caption: the file’s, none, or its own per locale    | optional                   |
| `credit`                      | Own credit for this use     | group                                                         | optional                   |
| `credit.work`                 | Work                        | group                                                         | optional (null when empty) |
| `credit.work.title`           | Title                       | text                                                          | required                   |
| `credit.work.maker`           | Maker                       | text                                                          | required                   |
| `credit.photographer`         | Image by                    | text                                                          | optional (null when empty) |
| `credit.photographerPersonId` | Image maker from people     | person reference (id)                                         | optional                   |
| `credit.kind`                 | Kind of image               | one of `photo`, `illustration`, `other`                       | optional                   |
| `layout`                      | Layout                      | one of `content`, `wide`, `full`, `float-left`, `float-right` | required                   |

Examples: `image-content`, `image-wide-caption-credit` (Caption and credit override the asset for this use), `image-full-decorative` (Decorative: no alt text, the renderer writes alt=""), `image-float-left`, `image-float-right`.

## `hero` (Hero)

Version 1.

| Prop                                | Label                       | Kind                                                       | Presence                   |
| ----------------------------------- | --------------------------- | ---------------------------------------------------------- | -------------------------- |
| `variant`                           | Variant                     | one of `minimal`, `cover`, `split`                         | required                   |
| `title`                             | Title                       | localised text                                             | required                   |
| `body`                              | Body text                   | localised multi-line text                                  | optional                   |
| `image`                             | Image                       | group                                                      | optional                   |
| `image.mediaId`                     | Image                       | image (media id)                                           | required                   |
| `image.decorative`                  | Decorative (no description) | yes or no                                                  | required                   |
| `image.alt`                         | Description (alt text)      | localised text                                             | optional (null when empty) |
| `image.caption`                     | Caption                     | localised caption: the file’s, none, or its own per locale | optional                   |
| `image.credit`                      | Own credit for this use     | group                                                      | optional                   |
| `image.credit.work`                 | Work                        | group                                                      | optional (null when empty) |
| `image.credit.work.title`           | Title                       | text                                                       | required                   |
| `image.credit.work.maker`           | Maker                       | text                                                       | required                   |
| `image.credit.photographer`         | Image by                    | text                                                       | optional (null when empty) |
| `image.credit.photographerPersonId` | Image maker from people     | person reference (id)                                      | optional                   |
| `image.credit.kind`                 | Kind of image               | one of `photo`, `illustration`, `other`                    | optional                   |
| `image.layout`                      | Layout                      | one of `content`                                           | required                   |
| `actions`                           | Buttons                     | 0–2 buttons: a localised label and an item or a URL        | required                   |
| `width`                             | Width                       | one of `content`, `wide`, `full`                           | required                   |
| `align`                             | Alignment                   | one of `start`, `center`, `end`                            | required                   |

Examples: `hero-minimal`, `hero-cover`, `hero-split-long-label`, `hero-minimal-content`.

## `cta` (Call to action)

Version 4.

| Prop              | Label                                             | Kind                                                | Presence |
| ----------------- | ------------------------------------------------- | --------------------------------------------------- | -------- |
| `variant`         | Variant                                           | one of `band`, `card`, `highlight`                  | required |
| `title`           | Title                                             | localised text                                      | required |
| `body`            | Body text                                         | localised multi-line text                           | optional |
| `actions`         | Buttons                                           | 1–2 buttons: a localised label and an item or a URL | required |
| `continueReading` | Offer “Continue reading” (enter one other button) | yes or no                                           | optional |
| `width`           | Width                                             | one of `content`, `wide`, `full`                    | required |
| `align`           | Alignment                                         | one of `start`, `center`, `end`                     | required |

Examples: `cta-band`, `cta-card-two-actions`, `cta-highlight-wide`, `cta-continue-reading`, `cta-full-end`.

## `people-grid` (People grid)

Version 1.

| Prop                | Label                | Kind                        | Presence                   |
| ------------------- | -------------------- | --------------------------- | -------------------------- |
| `source`            | Source               | one of `selection`, `group` | required                   |
| `groupId`           | Group                | person_group reference (id) | optional (null when empty) |
| `people`            | Selected people      | list of 0–100               | required                   |
| `people[].personId` | Person               | person reference (id)       | required                   |
| `columns`           | Columns              | one of `2`, `3`, `4`        | required                   |
| `showRole`          | Show role            | yes or no                   | required                   |
| `showBio`           | Show biography       | yes or no                   | required                   |
| `showContact`       | Show contact details | yes or no                   | required                   |

Examples: `people-grid-selection`, `people-grid-group`, `people-grid-compact`.

## `cards` (Action row)

Version 1.

| Prop              | Label     | Kind                                                | Presence |
| ----------------- | --------- | --------------------------------------------------- | -------- |
| `cards`           | Card      | list of 2–4                                         | required |
| `cards[].title`   | Title     | localised text                                      | required |
| `cards[].body`    | Body text | localised multi-line text                           | optional |
| `cards[].actions` | Buttons   | 0–1 buttons: a localised label and an item or a URL | required |
| `accent`          | Accent    | one of `none`, `bar`, `filled`                      | required |
| `width`           | Width     | one of `content`, `wide`, `full`                    | required |

Examples: `cards-three-links`, `cards-bar-content`, `cards-filled-full`.

## `file-download` (File download)

Version 1.

| Prop             | Label     | Kind                      | Presence |
| ---------------- | --------- | ------------------------- | -------- |
| `title`          | Title     | localised text            | optional |
| `body`           | Body text | localised multi-line text | optional |
| `files`          | File      | list of 1–12              | required |
| `files[].fileId` | File      | document (media id)       | required |
| `files[].name`   | Name      | localised text            | required |

Examples: `file-download-one`, `file-download-titled`.

## `gallery` (Gallery)

Version 2.

| Prop                                   | Label                       | Kind                                                       | Presence                   |
| -------------------------------------- | --------------------------- | ---------------------------------------------------------- | -------------------------- |
| `images`                               | Image                       | list of 2–24                                               | required                   |
| `images[].mediaId`                     | Image                       | image (media id)                                           | required                   |
| `images[].decorative`                  | Decorative (no description) | yes or no                                                  | required                   |
| `images[].alt`                         | Description (alt text)      | localised text                                             | optional (null when empty) |
| `images[].caption`                     | Caption                     | localised caption: the file’s, none, or its own per locale | optional                   |
| `images[].credit`                      | Own credit for this use     | group                                                      | optional                   |
| `images[].credit.work`                 | Work                        | group                                                      | optional (null when empty) |
| `images[].credit.work.title`           | Title                       | text                                                       | required                   |
| `images[].credit.work.maker`           | Maker                       | text                                                       | required                   |
| `images[].credit.photographer`         | Image by                    | text                                                       | optional (null when empty) |
| `images[].credit.photographerPersonId` | Image maker from people     | person reference (id)                                      | optional                   |
| `images[].credit.kind`                 | Kind of image               | one of `photo`, `illustration`, `other`                    | optional                   |
| `variant`                              | Variant                     | one of `grid`, `carousel`                                  | required                   |
| `width`                                | Width                       | one of `content`, `wide`, `full`                           | required                   |

Examples: `gallery-grid`, `gallery-carousel-content`, `gallery-carousel-wide`, `gallery-carousel-full`, `gallery-grid-full`.

## `audio` (Audio)

Version 1.

| Prop         | Label      | Kind                      | Presence |
| ------------ | ---------- | ------------------------- | -------- |
| `title`      | Title      | localised text            | required |
| `fileId`     | File       | audio (media id)          | required |
| `transcript` | Transcript | localised multi-line text | optional |

Examples: `audio-plain`, `audio-transcript`.

## `timeline` (Timeline)

Version 1.

| Prop               | Label     | Kind                                                | Presence |
| ------------------ | --------- | --------------------------------------------------- | -------- |
| `title`            | Title     | localised text                                      | optional |
| `events`           | Event     | list of 2–24                                        | required |
| `events[].date`    | Date      | date (YYYY-MM-DD)                                   | required |
| `events[].title`   | Title     | localised text                                      | required |
| `events[].body`    | Body text | localised multi-line text                           | optional |
| `events[].actions` | Buttons   | 0–1 buttons: a localised label and an item or a URL | required |
| `order`            | Order     | one of `newest`, `oldest`                           | required |

Examples: `timeline-newest`, `timeline-oldest-titled`.

## `callout` (Callout)

Version 1.

| Prop      | Label     | Kind                                                    | Presence |
| --------- | --------- | ------------------------------------------------------- | -------- |
| `variant` | Variant   | one of `info`, `note`, `warning`                        | required |
| `title`   | Title     | localised text                                          | optional |
| `body`    | Body text | localised rich text (Markdown subset in the no-JS form) | required |

Examples: `callout-info`, `callout-note`, `callout-warning`.

## `faq` (Questions and answers)

Version 2.

| Prop                 | Label    | Kind                                                    | Presence |
| -------------------- | -------- | ------------------------------------------------------- | -------- |
| `variant`            | Variant  | one of `list`, `accordion`                              | required |
| `title`              | Title    | localised text                                          | optional |
| `entries`            | Question | list of 1–30                                            | required |
| `entries[].question` | Question | localised text                                          | required |
| `entries[].answer`   | Answer   | localised rich text (Markdown subset in the no-JS form) | required |
| `width`              | Width    | one of `content`, `wide`, `full`                        | required |

Examples: `faq-list`, `faq-accordion`, `faq-list-wide`, `faq-list-full`, `faq-accordion-wide`, `faq-accordion-full`.

## `quote` (Quote)

Version 1.

| Prop                 | Label         | Kind                             | Presence |
| -------------------- | ------------- | -------------------------------- | -------- |
| `text`               | Text          | localised multi-line text        | required |
| `attribution`        | Attribution   | group                            | required |
| `attribution.name`   | Name          | text                             | required |
| `attribution.role`   | Role          | localised text                   | optional |
| `attribution.source` | Source        | localised text                   | optional |
| `attribution.url`    | Address (URL) | text                             | optional |
| `variant`            | Variant       | one of `blockquote`, `pullquote` | required |
| `width`              | Width         | one of `content`, `wide`, `full` | required |

Examples: `quote-blockquote`, `quote-pullquote-wide`, `quote-full`.

## `video-embed` (Video)

Version 1.

| Prop                | Label                            | Kind                                      | Presence                   |
| ------------------- | -------------------------------- | ----------------------------------------- | -------------------------- |
| `provider`          | Service                          | one of `youtube`, `vimeo`, `bunny-stream` | required                   |
| `videoId`           | Video id                         | text                                      | required                   |
| `title`             | Title                            | localised text                            | required                   |
| `caption`           | Caption                          | localised multi-line text                 | optional                   |
| `poster`            | Poster image                     | group                                     | optional                   |
| `poster.mediaId`    | Image                            | image (media id)                          | required                   |
| `poster.decorative` | Decorative (no description)      | yes or no                                 | required                   |
| `poster.alt`        | Description (alt text)           | localised text                            | optional (null when empty) |
| `durationSeconds`   | Duration in seconds              | text                                      | optional                   |
| `maker`             | Maker                            | text                                      | optional                   |
| `makerUrl`          | Maker link                       | text                                      | optional                   |
| `licenceLabel`      | Licence                          | text                                      | optional                   |
| `licenceUrl`        | Licence link                     | text                                      | optional                   |
| `youtubeWatchId`    | YouTube ID of the same recording | text                                      | optional                   |
| `videoPageId`       | Video page on this site          | item reference (id)                       | optional                   |
| `width`             | Width                            | one of `content`, `wide`, `full`          | required                   |

Examples: `video-youtube`, `video-vimeo-wide`, `video-bunny-stream`, `video-full`.

## `form` (Form)

Version 1.

| Prop      | Label     | Kind                             | Presence |
| --------- | --------- | -------------------------------- | -------- |
| `formId`  | Form id   | form reference (id)              | required |
| `title`   | Title     | localised text                   | optional |
| `body`    | Body text | localised multi-line text        | optional |
| `variant` | Variant   | one of `default`, `card`         | required |
| `width`   | Width     | one of `content`, `wide`, `full` | required |

Examples: `form-default`, `form-card-wide` (With a title and a text, which stand beside the form where the block is wide), `form-full`.

## `chart` (Chart)

Version 1.

| Prop                | Label                                         | Kind                                                                                                                                                          | Presence                     |
| ------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `chart`             | Type of chart                                 | one of `key-figures`, `bars`, `balance`, `line`, `ranking`, `waffle`                                                                                          | required                     |
| `title`             | Title                                         | localised text                                                                                                                                                | required                     |
| `table`             | Table                                         | chart table: `columns` (a localised heading each) and `rows` (per cell a number, or a localised text); pasted from a spreadsheet per locale in the no-JS form | required                     |
| `colours`           | Colour per series                             | colour slot per series, in table order: `series-1`, `series-2`, `series-3`, `rest` or `accent` (default: series 1 to 3, then `rest`)                          | optional                     |
| `show`              | Places in the drawing                         | number of places                                                                                                                                              | optional, for `ranking` only |
| `reference`         | Comparison row                                | row of the table (index from 0)                                                                                                                               | optional, for `balance` only |
| `share`             | Draw each period's share instead of the count | yes or no                                                                                                                                                     | required, for `line` only    |
| `annotation`        | Annotation                                    | group                                                                                                                                                         | optional, for `line` only    |
| `annotation.series` | Series                                        | series column of the table (index from 1)                                                                                                                     | required                     |
| `annotation.period` | Period                                        | row of the table (index from 0)                                                                                                                               | required                     |
| `annotation.text`   | Text                                          | localised text                                                                                                                                                | required                     |
| `note`              | Note                                          | localised multi-line text                                                                                                                                     | optional                     |
| `source`            | Source                                        | localised text                                                                                                                                                | required                     |

Examples: `chart-key-figures`, `chart-bars` (The sentence of the research as a chart, with the seats in parliament hatched beside it), `chart-balance`, `chart-line`, `chart-ranking`, `chart-waffle`.

## `row` (Text beside image)

Version 1.

| Prop                                | Label                       | Kind                                                       | Presence                   |
| ----------------------------------- | --------------------------- | ---------------------------------------------------------- | -------------------------- |
| `title`                             | Title                       | localised text                                             | required                   |
| `body`                              | Body text                   | localised rich text (Markdown subset in the no-JS form)    | required                   |
| `actions`                           | Buttons                     | 0–1 buttons: a localised label and an item or a URL        | required                   |
| `image`                             | Image                       | group                                                      | optional                   |
| `image.mediaId`                     | Image                       | image (media id)                                           | required                   |
| `image.decorative`                  | Decorative (no description) | yes or no                                                  | required                   |
| `image.alt`                         | Description (alt text)      | localised text                                             | optional (null when empty) |
| `image.caption`                     | Caption                     | localised caption: the file’s, none, or its own per locale | optional                   |
| `image.credit`                      | Own credit for this use     | group                                                      | optional                   |
| `image.credit.work`                 | Work                        | group                                                      | optional (null when empty) |
| `image.credit.work.title`           | Title                       | text                                                       | required                   |
| `image.credit.work.maker`           | Maker                       | text                                                       | required                   |
| `image.credit.photographer`         | Image by                    | text                                                       | optional (null when empty) |
| `image.credit.photographerPersonId` | Image maker from people     | person reference (id)                                      | optional                   |
| `image.credit.kind`                 | Kind of image               | one of `photo`, `illustration`, `other`                    | optional                   |

Examples: `row-landscape`, `row-portrait-short` (One sentence beside a portrait image: the image keeps its shape), `row-landscape-long` (About 160 words beside an image: the text runs on below it), `row-without-image` (Without an image the title stands beside its text).

## `campaign-card` (Campaign card)

Version 1.

| Prop         | Label    | Kind                             | Presence |
| ------------ | -------- | -------------------------------- | -------- |
| `campaignId` | Campaign | campaign reference (id)          | required |
| `variant`    | Variant  | one of `compact`, `full`         | required |
| `width`      | Width    | one of `content`, `wide`, `full` | required |

Examples: `campaign-card-compact`, `campaign-card-full-wide`, `campaign-card-compact-full`.

## `social-conversation` (Social conversation)

Version 1.

| Prop           | Label         | Kind           | Presence |
| -------------- | ------------- | -------------- | -------- |
| `blueskyPost`  | Bluesky post  | localised text | optional |
| `mastodonPost` | Mastodon post | localised text | optional |

Examples: `social-conversation-links` (Public HTTPS permalinks using `bsky.app/profile/<account>/post/<id>` and `<instance>/@<account>/<id>`).

## `overview` (Overview)

Version 1.

| Prop              | Label                              | Kind                                                                                                                                         | Presence                     |
| ----------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `source`          | Source                             | one of `article`, `page`, `event`, `vacancy`, `dossier`, `selection`, `campaign`, `edition`                                                  | required                     |
| `sectionId`       | Section                            | section reference (id)                                                                                                                       | optional (null when empty)   |
| `dossierId`       | Dossier                            | item reference (id)                                                                                                                          | optional (null when empty)   |
| `tags`            | Tags (all)                         | list of 0–5                                                                                                                                  | required                     |
| `tags[].tag`      | Tag                                | text                                                                                                                                         | required                     |
| `filters`         | Show visitor filters for vacancies | yes or no                                                                                                                                    | required                     |
| `vacancyState`    | Which vacancies                    | one of `open`, `closed`                                                                                                                      | required                     |
| `when`            | Which events                       | one of `upcoming`, `past`                                                                                                                    | required                     |
| `campaignKind`    | Which campaigns                    | one of `petition`, `signup`, `fundraiser`                                                                                                    | required                     |
| `listId`          | Newsletter list                    | text                                                                                                                                         | optional, for `edition` only |
| `order`           | Order                              | one of `newest`, `oldest`                                                                                                                    | required                     |
| `limit`           | Number                             | one of `1`, `2`, `3`, `4`, `5`, `6`, `7`, `8`, `9`, `10`, `11`, `12`, `13`, `14`, `15`, `16`, `17`, `18`, `19`, `20`, `21`, `22`, `23`, `24` | required                     |
| `pinned`          | Pinned on top                      | list of 0–24                                                                                                                                 | required                     |
| `pinned[].itemId` | Item                               | item reference (id)                                                                                                                          | required                     |
| `resolved`        | Resolved selection                 | server-computed, read-only                                                                                                                   | optional                     |
| `layout`          | Layout                             | one of `cards`, `list`, `opening`                                                                                                            | required                     |
| `archive`         | Show a link to older items         | yes or no                                                                                                                                    | required                     |
| `width`           | Width                              | one of `content`, `wide`, `full`                                                                                                             | required                     |

Examples: `overview-articles-cards` (The newest articles of one section, one pinned on top, with an older link), `overview-articles-list`, `overview-editorial-opening` (One lead story and four recent articles), `overview-open-vacancies`, `overview-closed-vacancies`, `overview-pages-full`, `overview-events-upcoming` (An agenda: the next events, soonest first, with when and where on each card), `overview-events-past-list`, `overview-dossier-members` (The articles of one dossier, on the dossier page itself), `overview-dossiers`, `overview-campaigns` (Every published petition, newest first, each with where it stands and its count), `overview-signups-list` (Every signup campaign as a list under one pinned item: a title, and the phase when it is not open), `overview-fundraisers` (Every fundraiser, oldest first, under one pinned item), `overview-editions` (The newsletter archive: the editions sent, newest first, as a list), `overview-selection` (A fixed selection: these items in this order, never filled up).

## `video` (Video from library)

Version 1.

| Prop      | Label    | Kind                      | Presence |
| --------- | -------- | ------------------------- | -------- |
| `videoId` | Video id | video reference (id)      | required |
| `caption` | Caption  | localised multi-line text | optional |

Examples: `video-shared`.

## `stories` (Pieces)

Version 1.

| Prop                         | Label                       | Kind                             | Presence                   |
| ---------------------------- | --------------------------- | -------------------------------- | -------------------------- |
| `stories`                    | Piece                       | list of 1–12                     | required                   |
| `stories[].itemId`           | Item                        | item reference (id)              | optional                   |
| `stories[].title`            | Title                       | localised text                   | optional                   |
| `stories[].text`             | Text                        | localised multi-line text        | optional                   |
| `stories[].url`              | Address (URL)               | text                             | optional                   |
| `stories[].image`            | Image                       | group                            | optional                   |
| `stories[].image.mediaId`    | Image                       | image (media id)                 | required                   |
| `stories[].image.decorative` | Decorative (no description) | yes or no                        | required                   |
| `stories[].image.alt`        | Description (alt text)      | localised text                   | optional (null when empty) |
| `width`                      | Width                       | one of `content`, `wide`, `full` | required                   |

Examples: `stories-mixed` (A piece from elsewhere with an image, one of the site and one more from elsewhere), `stories-content`, `stories-full`.

## `podcast` (Featured podcast)

Version 1.

| Prop              | Label                               | Kind                     | Presence |
| ----------------- | ----------------------------------- | ------------------------ | -------- |
| `podcastId`       | Podcast                             | podcast reference (id)   | required |
| `width`           | Width                               | one of `content`, `wide` | required |
| `showDescription` | Show the description of the podcast | yes or no                | required |

Examples: `podcast-wide` (A cover, the description and the newest episode with its number, date and length), `podcast-content` (In the reading column, without the description; the newest episode is for members), `podcast-long` (A long name and a long episode title, without a cover), `podcast-empty` (A podcast without a published episode).

## Rich text in the no-JavaScript form

A rich-text field is a `textarea` with a Markdown subset that reads back into exactly the stored document (`apps/web/src/lib/editor/markdown.ts`):

| Write                                                                         | For                                                                                         |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `## `, `### `, `#### ` at the start of a line                                 | a heading at relative level 1, 2 or 3 (h2 to h4 at the top of a page)                       |
| `**bold**`, `_italic_`, `` `code` ``                                          | marks; they switch on and off, so they may start or end inside a word                       |
| `- ` or `1. ` at the start of a line, indented by the marker’s width to nest  | a bullet or numbered list, three levels deep at most                                        |
| a blank line                                                                  | a new paragraph                                                                             |
| `\` at the end of a line, or `<br>`                                           | a line break inside a paragraph                                                             |
| `[text](https://…)`, `[text](/path)`, `[text](mailto:…)`, `[text](item:<id>)` | a link; `item:` links to a page or article of the site by id                                |
| `[text][^1]` and a line `[^1]: note` at the end                               | a footnote on that text                                                                     |
| `[text]{lang=fr}`                                                             | a passage in another language than the page (a language code such as `en`, `de` or `pt-BR`) |
| `\` before `*`, `_`, `` ` ``, `[` or `]`; `&#n;` with a character code        | the character itself                                                                        |

A single newline inside a paragraph is a space, as in Markdown. Text that is unchanged in the form keeps its stored JSON exactly.

# ADR 025 - One document header above the blocks; legacy hero blocks stay valid

- **Status**: accepted
- **Date**: 2026-11-01
- **Rules 1 and 3 partly superseded**: 2026-11-22 by [ADR 038](038-campaign-presentation.md), for landing pages bound to a campaign (header image first; a second, fixed page header layout chosen by the binding).
- **Rule 3 amended**: 2026-11-23, pages get `cover` and `split` (MY-287), see [Amendment](#amendment-2026-11-23-page-headers).
- **Amended**: 2026-11-27, a third article profile Video/audio whose recording opens the header (MY-305), see [Amendment](#amendment-2026-11-27-the-media-profile).
- **Rule 3 partly superseded**: 2026-12-12 by [ADR 041](041-wide-article-header.md), which adds the Wide image choice to article profiles.
- **Rule 3 amended**: 2026-12-24, a page also chooses its layout, `reading` or `frame`, see [Amendment](#amendment-2026-12-24-the-page-layout).
- **Amended**: 2026-12-25, a page in the `frame` layout has two starting lines: the lead stands beside the title and a call to action is a band, see [Amendment](#amendment-2026-12-25-two-lines-on-a-wide-page).
- **Refines**: ADR 004 rules 1 and 5 (document metadata, versioned block schemas), ADR 012 rule 1 (page and article fields), ADR 020 rules 1 and 6 (stable ids, revisioned operations)
- **Builds on**: ADR 007 (localisation), ADR 009 (one registry, HTML first), ADR 018 (revisions, baseRevisionId, separate publish capability)

## Context

Since #86 every page and article has a title, a lead and a hero image as document fields, rendered between the site header and the blocks. The block set also has a `hero` type (title, body, image, up to two actions), and the demo pages and one pattern open with one. A page that has both shows two headers, and editors cannot tell which one is "the" title. Editors asked for one header and an image block without a call-to-action overlay (MY-110, 2026-10-31). The hero type cannot simply be dropped: stored revisions contain it, and ADR 004 and 020 promise that valid blocks, ids, locales and props survive.

## Decision

1. **The document header is metadata, not a block.** It is the document's `title`, `lead`, `heroImageId` and `heroAlt`, rendered once, above the block tree, in that reading order; the title is the page's only `h1` (ADR 004 rule 3). Saving, the API, MCP, preview, export and readiness all use these fields of the one canonical document; no editor keeps a header of its own.
2. **The hero image's alt belongs to the document, per locale.** `heroAlt` is optional; absent means decorative, as before. Present, it is a non-empty localised map, only next to a `heroImageId`, and readiness requires it in every published locale like any visible field. The featured and share image still carry no alt of their own (#86).
3. **How the header looks is a closed choice.** Pages have one header layout. Articles may carry `presentation.header` (`standard` or `cover`, absent reads as `standard`); a page refuses the field. Further layouts are registry data under ADR 013, never free composition.
4. **The `hero` block stays a registered, versioned type.** Existing documents keep reading, editing, rendering and exporting their hero blocks unchanged. New content does not get one: the hero leaves the insertion choices and the shipped patterns, which is presentation of the registry, not a schema change. Removing the type would need a superseding ADR and a lossless conversion of every stored revision.
5. **Moving a hero into the header is an explicit, per-document conversion.** An editor (or an agent through the same use case) is shown the source block and the target fields, and only a deliberate save writes a new draft revision with `baseRevisionId`; publishing stays a separate act and capability (ADR 018). The conversion applies only when the header fields are empty or equal to the hero's values. Anything else (different title, lead or image, more than one hero, a hero after other blocks) is a conflict: nothing is written and the block stays fully editable. Hero actions are never attached to an image or dropped; they become a separate `cta` block at the hero's position. The result reports the retired hero id and every created id, and keeps every locale, reference, caption and credit.
6. **No revision is rewritten.** Published, scheduled and older revisions and sent editions keep their hero blocks. There is no tenant-wide or SQL migration; a document converts when someone edits it.

## Rejected alternatives

- **Removing `hero` from the registry**: old revisions stop parsing, which ADR 004 rule 5 and ADR 020 rule 1 forbid.
- **Converting on read or on any save**: a silent change to content the editor did not touch, and a heuristic choice whenever the header and the hero disagree.
- **The header as a mandatory first block**: two places for the title (block and document), heading rules per position, and a block that cannot be moved or removed like the others.
- **A batch migration per tenant**: rewrites history and cannot ask about conflicts.

## Consequences

- #99 (hero alt), #105 (article header layouts) and MY-110 B (header group, picker, conversion) build against this ADR; each keeps its own acceptance evidence.
- The conversion changes stored content and is reviewed as a data-loss risk (`flagship-review`); the alt, the layouts and the picker change are ordinary changes.
- A future change of the header fields is a document schema change and follows ADR 004 rule 5: forward conversion, never defaults written into old revisions.

## Amendment 2026-11-23: page headers

Rebuilding two Dreamkit sites in Mycel (MY-268) showed that a page needs more than one header: Frisse Wind opens its home page with a full-screen photo, BIJ1 Rotterdam with a header of two halves, a dark panel with title, lead and a "join" button beside a portrait. The owner chose `cover` for pages too and named the split header as a missing difference (2026-11-22). Rule 3 now reads:

3. **How the header looks is a closed choice.** Articles may carry `presentation.header` (`standard` or `cover`); pages may carry `presentation.header` (`standard`, `cover` or `split`). Absent reads as `standard` for both, so no stored revision changes. `split` puts the title, the lead (and an event's when and where) and at most one button in a panel on the theme's validated `accent` pair, the hero image beside it; in a narrow container the image stands under the panel. The button is `presentation.action`, the same shape as a hero block's action (a label per locale, required in every published locale, and a target that is an item of the tenant or a safe URL); it exists only beside `split`. An item target is checked on every save and publish like a block's; it gets no `content_block_refs` row, because that row belongs to a block, so a target that is unpublished or deleted later renders no button, as a navigation target does (ADR 036). Without a hero image `cover` and `split` render as `standard`. A campaign landing page keeps the layout its binding chooses (ADR 038). Further layouts are registry data under ADR 013, never free composition.

Rejected: `split` for articles (an article's meta line and byline have no place in the panel), a panel colour per page (free styling outside the theme, ADR 013), and keeping the BIJ1 header as a `hero` block (rule 4: new content gets the document header).

## Amendment 2026-11-24: article profiles

New articles start with an explicit Post presentation. An article revision may select Post or Longread and keep independent header, author, reading-time and initial overrides for each profile. Each setting and the active profile merge separately under ADR 026. Changing profile preserves the other profile's settings. Clearing an override restores its profile default. Reading, saving, scheduling and restoring an existing revision without a profile preserve its header and site initial behaviour until an editor selects a profile and publishes that revision.

Post uses a compact image, inline author names, reading time and an ordinary initial. Longread uses a cover when an image is available, author portraits where available, reading time and a measured initial when the site permits it. A compact opening uses a centred 3:2 image on desktop bounded by 45vh and 45rem, and 16:9 on mobile. Compute reading time from the lead and visible editorial text in the served locale at 200 words per minute, rounded up, with no estimate for zero words. Both previews follow the same projection as the public article.

## Amendment 2026-11-27: the media profile

An episode of a programme is an article like any other, but its subject is a recording: the reader comes to watch or listen, and the text is context. The owner chose a third article form next to Post and Longread (MY-305, plan session 2026-11-27).

1. **`media` is a third article profile**, labelled Video/audio, with the same independent overrides as the other two (`presentation.overrides.media`), merged per setting under ADR 026. No stored revision changes: an article without the profile reads as before.
2. **The recording on top is the article's first `video` block in the served projection.** It is not a header field: the header renders that block (title, lead, the player at the stage's width, then the meta line), and the body leaves it out. The block keeps its id, its place in the block tree, its anchor and its playback route; the placement check, the grant and the track route are unchanged, so a recording plays on top exactly when it would play in the body. The Markdown and other text representations keep the block where the editor put it. The recording's poster is the header's image; the hero image is not shown in this header. A media article whose served projection has no recording, or whose recording renders nothing, reads as Post, hero and reading time included.
3. **The meta line shows the recording's duration** in whole minutes (rounded, at least one) instead of the reading time; the profile's `readingTime: hide` override hides it.
4. **The transcript reads along.** Beside or under the player the published transcript of the served locale is a list with a visible start time per line and the speaker of a voice span, readable without a script and not behind a disclosure. A script adds seeking per line, following the playback, search, a link to a moment (`?t=`) and the caption mode; it carries no copy and sets no style attribute. Other profiles keep the transcript in its disclosure.

Rejected: a header field of its own for the recording (a schema change and a second placement to grant; it may follow later without changing stored content), moving the block out of the body on save (a silent change of content the editor did not touch, rule 6), and a second player component for the header (its markup would drift from the block's). Starting the player at `?t=` without a script needs the playback route to carry the moment; that is a separate change of that route.

## Amendment 2026-12-24: the page layout

A front page or an archive is a page of headings and card rows, and centring each part on its own width gave it two starting lines: headings on the reading column, cards on the wide rail. Header, footer and "Read more" stand on a frame of 82.5rem since the same work. The owner chose a second page layout for overviews on 2026-12-24. Rule 3 gains:

- **A page may carry `presentation.layout`, a closed choice beside `presentation.header`: `reading` or `frame`.** Absent reads as `reading`, so no stored revision changes. `reading` centres every part on its own rail, as before. `frame` starts every part on the start edge of the frame: title, lead, headings, text and ordinary blocks keep the reading column at most and begin on that line, a `wide` block is the frame, a `full` block stays the width of the page.
- **An article refuses the field.** Its text is what the reading layout is for. The archive of a section and the site search are overviews by their route and stand on the frame without a choice. A campaign landing page keeps the layout its binding chooses (ADR 038), whatever the page stores.
- **On the site's front page the `frame` layout hides the title visually.** Under a standard header the `h1` and the rule below it are not shown, because the logo above them says the same; the `h1` stays in the HTML for screen readers and search. A cover or split header shows its title.
- The layout is read by the page's stylesheet and by the `sizes` of its images. Blocks, their order and every text representation are the same in both.

Rejected: deriving the layout from the blocks (it would flip when an editor adds a paragraph), a fourth block width for the frame (every block would have to say what the page already says), and a choice to show the title on the front page (one more setting for a title the logo repeats).

## Amendment 2026-12-25: two lines on a wide page

The amendment of 2026-12-24 starts every part of a page in the `frame` layout on the frame's line. Beside text, about half the frame then stays empty, and the title is as large as on an article although it has twice the room. The `row` block brought a second line, the start of the frame's right half. The owner chose on 2026-12-25 to hold the whole page to it. For the `frame` layout this replaces "`frame` starts every part on the start edge of the frame":

- **Every part starts on one of two lines: the frame (A) or the start of its right half (B).** The title stands on A and the lead on B, their capitals at one height; an event's when and where follow the lead. A lead without a visible title beside it (a front page, a cover) starts on A: beside an empty half it would look misplaced. Under 60rem of page width everything starts on A, under each other.
- **A call to action is a band over the screen**, its title on A, its text and buttons on B. Its variant still chooses the colours; its width and alignment have no effect here and stay stored for the reading layout. As the page's last part it meets the footer.
- **A pull quote starts on A** like everything else, no longer in the middle of its band.
- **Titles are sized to the frame, and there are two distances**: one between groups of parts and a clearly smaller one inside a group. A heading belongs to what follows it, and a text to the part it introduces or closes.
- The section archive and the site search follow the same rules. The reading layout, articles and campaign landing pages do not change, and neither does the HTML order: title, lead, when and where, image.

The numbers live in `apps/web/src/lib/theme/layout/wide-page.css`; the rules in words are in `docs/architecture/content-layout.md` § Page layouts.

Rejected: one equal distance between all parts (a "read all" link then stands as far from its own cards as from the next subject), a choice per page for where the lead stands, and refusing a call to action's width or alignment on a wide page, which would break stored revisions when a page changes layout.

# ADR 041 - A wide article header preserves the whole opening image

- **Status**: accepted
- **Date**: 2026-12-12
- **Partly supersedes**: [ADR 025](025-one-document-header.md) rule 3 and its article profile amendment, by extending the closed set of article header choices.

## Context

An opening illustration can carry information across its whole surface. A walking map, for example, needs landmarks near both edges. A compact header crops the image into a fixed frame. A cover also crops it and overlays its title. Editorial articles need room for the whole image and a clear way to show the section, the series and the image maker.

## Decision

1. **Wide image is an opt-in header choice within the existing article profiles.** It uses the same revisioned presentation setting and merge rules as the other choices ([ADR 026](026-three-way-merge-on-save.md)). Existing revisions keep their layout by default. When the media profile lifts a playable recording into the header, that recording retains precedence.
2. **The text and the image each use their own measure.** The title and lead use the text column. The image follows the lead in the wide column at its natural aspect ratio. A tall image uses a narrower centred placement to limit its height. An article without an opening image can still use the text layout. The figure's caption and credit stay with the image, and the byline identifies the article's authors separately.
3. **The header uses the article's section and optional series.** Its section appears above the sole `h1`, linked through the existing locale-aware public section route when available. It appears once in the header. The series is optional localised plain text in the article revision and appears below the title when present. Its absence creates no empty row. It is metadata of the article and follows the normal save, preview and publication rules.
4. **The wide title uses the site's validated link colour on the body background.** This uses an existing theme value checked for that background in both colour modes ([ADR 013](013-customisation-ladder.md)). The section link has its own visible link and focus styling. The heading and link wrap, including at a 320 CSS pixel viewport with text enlarged to 200%.

## Rejected alternatives

- Fit the complete image into the compact frame. Its height still limits how large a reader can see the illustration.
- Store a free colour or an arbitrary width per article. The theme already controls contrast and the shared layout can use the image's dimensions.
- Build a series taxonomy. The requested series line needs a name in the article's language. Cross-article browsing can have its own decision when needed.

## Consequences

- Both previews and the public article use the same header projection. The image uses the existing alt, credit, responsive sources and dimensions.
- Series translations merge per locale with the other revision fields. The new choice and the optional metadata require no rewrite of stored revisions.

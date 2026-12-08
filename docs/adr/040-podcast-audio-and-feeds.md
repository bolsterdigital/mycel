# ADR 040 - Podcast audio and feeds follow episode publication

- **Status**: accepted
- **Date**: 2026-12-08
- **Builds on**: [ADR 012](012-content-types-and-publishing.md), [ADR 018](018-precise-editorial-operations.md), [ADR 039](039-managed-video.md)

## Context

A section can represent a programme. Podcast clients need a durable feed and downloadable, seekable audio over HTTP. The existing audio upload has a size limit. Managed video has a retained source and a placement-based delivery policy with short-lived grants. An enclosure is a public distribution decision and can be copied by listeners.

## Decision

1. **The section owns podcast configuration.** A section can opt into a separate RSS podcast feed alongside its article RSS and Atom feeds. Podcast activation is a publication operation. The registered configuration and URLs are scoped to one site. Feed discovery, titles, summaries and eligible episodes follow the feed URL's locale. Keep the feed URL stable by using the section's stable slug and the site's canonical origin. Every episode has one primary recording, the first managed video in the published media-profile article as selected by the watch page. Episode identity is a persistent, non-permalink GUID for the article and locale. Revision, title, article slug, enclosure and section changes preserve that identity.
2. **The video owns a generated audio rendition.** An installation worker derives one MP3 per retained source version and encoding profile, through a processing port. It reads the private original retained by Mycel and stores the rendition privately in the site's blob store. Record readiness, byte length, checksum and duration. Retry and reconciliation converge on one completed rendition, without exposing partial output. Account for the rendition under the site's media storage budget. A complete archive can regenerate it from the required original after restore. A rendition is removed when its video is finally purged.
3. **Podcast publication governs every enclosure and companion file.** The feed lists eligible public, indexable episodes from the section's current publication in that locale with a ready rendition. Use stable same-site URLs scoped to the article and locale. Resolve the current published episode, section activation and recording before serving bytes or honoring a conditional request. Removal, restricted access, or disabling the podcast stops delivery at the origin. Require revalidation for these URLs, and keep refusals out of caches. The private key, the original and expiring grants stay out of public representations. Copies already downloaded can survive withdrawal.
4. **Serve audio as byte streams.** Support HTTP HEAD and a single byte range using blob metadata and ranged reads, with no full-file buffering for a range or a full GET. The podcast route serves MP3 as the primary enclosure with MIME type and exact byte length. It can expose credited makers and an explicitly configured support link. The published transcript and chapters keep ADR 039's placement and site playback eligibility in the episode locale, in addition to the podcast publication check. Serving these documents issues no provider grant. The ordinary episode link leads to the watch page. A video alternate enclosure requires its own approved stable delivery policy covering direct access and consent. The provider playback contract in ADR 039 remains in force.

## Rejected alternatives

- **A programme content type and copied episodes.** A separate publication model duplicates the article, its locale, and its editorial state.
- **The ordinary audio upload as a public copy of each recording.** It duplicates ownership and puts episodes behind the upload limit or outside the episode publication check.
- **A signed Bunny URL or a public bucket URL in the feed.** A signature expires in subscribers' libraries. A public bucket cannot enforce episode withdrawal.
- **Adding enclosures to the article RSS feed.** A separate opt-in feed lets an editor test podcast ingestion alongside existing subscriptions.

## Consequences

- Keep the regular audio block and existing article feeds compatible. Podcast clients get files through the new publication check even if they saved the link before a change.
- Public distribution tests need both XML validation and real HEAD and range requests, including after withdrawal. The Podcast Namespace is progressive metadata, with client support verified independently.
- Archive migration and imported legacy GUIDs need an explicit cutover plan per section. This ADR introduces no redirects from existing feeds.

References: [Apple podcast RSS requirements](https://podcasters.apple.com/support/823-podcast-requirements), [Podcast Namespace](https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md), [HTTP Semantics, range requests](https://www.rfc-editor.org/rfc/rfc9110.html#name-range-requests).

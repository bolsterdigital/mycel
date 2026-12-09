# ADR 040 - Podcast audio and feeds follow episode publication

- **Status**: accepted
- **Date**: 2026-12-08
- **Builds on**: [ADR 012](012-content-types-and-publishing.md), [ADR 018](018-precise-editorial-operations.md), [ADR 039](039-managed-video.md)
- **Amended**: 2026-12-09, the rendition is also the listening mode of the article's player and the audio version the app plays (MY-310), see [Amendment](#amendment-2026-12-09-watch-or-listen-in-one-player).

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

## Amendment 2026-12-09: watch or listen in one player

A recording of a programme usually exists as video and as audio. On the site the two played in separate players with separate positions, and the app assumed that an article's first `audio` block was the audio of its video. The owner chose one player with a mode, as in the app (MY-310, decision of 2026-11-28).

1. **The audio version of a video is its rendition under rule 2, and nothing else.** It is in step with the picture by construction, because it is derived from the same retained source version; nobody declares that it is. An `audio` block in an article stays independent content: it is never read as the version of a video, and an article with a video and an audio block shows both as before. A podcast with its own intro or adverts is such a block, not a version.
2. **Listening is granted where watching is.** The placement grant of ADR 039 rule 4 also yields the rendition, under the same check: the published document in the requested locale, its access decision and the site's delivery policy, in the same request. The rendition gets a same-site URL scoped to the placement (article, locale, block), served by the ranged byte path of rule 4, `private, no-store`, and only while the rendition of the current source version is ready. It is never addressable as an ordinary media file; a restricted placement grants neither mode.
3. **The player offers the mode only when both exist.** In an article with the Video/audio profile (ADR 025) whose recording on top has a ready rendition, the player is a choice of two, watching and listening. Switching continues at the current moment; listening detaches the video source, so no further video segments are requested. Chapters, the read-along transcript and `?t=` address one timeline and work in both modes. Without JavaScript both stay playable: the video as now, the rendition as a native audio element behind the same deliberate play action. No choice appears for a video without a ready rendition, nor for audio alone (step 4 of MY-306).
4. **The app gets the version from the playback route.** The grant answers with the rendition's URL and duration next to the video's, so a client never infers a version from the block tree.

Rejected: an uploaded audio file the editor declares to be in step with the video (a second source for the same recording; the claim cannot be checked and silently breaks when the podcast cut differs), the first audio block as the version (the app's interim assumption; it pairs by position, not by origin), and hiding the picture while the video stream keeps playing (no saving in data or battery, which is the reason to listen on a phone).

Consequences: the player change builds on the rendition (MY-306 step 2 A) and ranged delivery (step 2 B); the rendition record needs its source version, readiness and duration readable from the grant. The `Ook als podcast` audio blocks in existing demo content stay until an editor removes them.

References: [Apple podcast RSS requirements](https://podcasters.apple.com/support/823-podcast-requirements), [Podcast Namespace](https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md), [HTTP Semantics, range requests](https://www.rfc-editor.org/rfc/rfc9110.html#name-range-requests).

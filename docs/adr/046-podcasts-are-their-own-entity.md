# ADR 046 - A podcast is its own entity, and an episode is an article in it

- **Status**: accepted
- **Date**: 2026-12-28
- **Builds on**: [ADR 012](012-content-types-and-publishing.md) (articles, the revision), [ADR 016](016-readers-access-and-paywall.md) (access per item), [ADR 018](018-precise-editorial-operations.md) rule 5 (writing and publishing are separate), [ADR 025](025-one-document-header.md) (article profiles), [ADR 027](027-block-operations-rebase-and-entity-base.md) rule 5 (the base of an entity update), [ADR 039](039-managed-video.md) (video placement and playback)
- **Amended**: 2026-12-30, the metadata of a public episode names the feed's address of its audio, see [Amendment](#amendment-2026-12-30-the-metadata-names-the-feeds-file); and a small player of a public episode may be framed by any site, see [Second amendment](#second-amendment-2026-12-30-an-episode-plays-on-other-sites).
- **Extended**: 2026-12-31 by [ADR 048](048-a-podcast-feed-for-supporters.md), the feed for supporters that rule 9 announces. Its rule 12 lets a reader with access play a restricted episode on the site, where rule 7 gives no grant.
- **Supersedes in part**: [ADR 040](040-podcast-audio-and-feeds.md) rule 1 (the section owns the podcast) and, in its rule 3 and its amendment of 2026-12-09, every check on a section, the rule that a video's rendition is the only audio beside it, and the scope of the play grant where an episode has a file of its own (rule 7). Its other rules stand. Also the sentence in ADR 012's amendment of 2026-12-08 that lets a programme use a section.

## Context

ADR 040 made a podcast a switch on a section. The maintainer tried it on 2026-12-28 and it did not hold. The page of the podcast is the section's archive, so it lists articles that are no episode. An article has one place, so an episode cannot also stand under a subject. Whether an article is an episode follows from where it is filed, so a loose recording in that section goes out to listeners unasked. And a show recorded as sound only cannot exist, because only a managed video counts as a recording.

The maintainer chose the model below: several podcasts per site, ordinary articles that are joined to one, and later one podcast with a public and a supporters' variant.

## Decision

1. **A podcast is a tenant-owned entity.** A site has none, one or more. A podcast has a slug, a localised title and description, a square cover, a maker, a category, the explicit mark, whether it is episodic or a serial, subscription links and a support link. Switching it on or off, and changing one that is on, needs `content:publish`; a draft needs `content:write`. While it is off it has no page, feed or files, and its articles stay online. A podcast that an article still names cannot be deleted.

2. **An article belongs to at most one podcast, as an episode or as news.** The link is part of the article's revision: the podcast, the kind, and for an episode an optional season and number. The editor says which kind it is; it is never derived from whether there is a recording. Both kinds remain ordinary articles in overviews, search, sections, dossiers and the article feeds. A newsletter edition belongs to no podcast.

3. **An episode has a recording, and publishing one without is refused.** Its video is the first managed video in the document, as in ADR 039 and 040. Its own audio is a field of the episode that names a file uploaded for it, not an audio block: a block stays independent content, wherever it stands. That file is an episode file and not an item of the media library: it has no media id, no `access` of its own and no place in the picker, and the field takes no media id. Either is enough. News needs neither and never enters the podcast feed.

4. **An episode's own audio goes before the audio of its video.** With an uploaded file the feed and the listening mode use that file; without one they use the rendition of ADR 040 rule 2. When a chosen file is missing or not ready the episode waits; it does not fall back to the other version. Only the rendition shares the video's timeline, so only there does the player switch between watching and listening at the same second, and do chapters and transcript follow in both modes. With an uploaded file each version keeps its own position.

5. **The kind decides the layout.** An episode is drawn with the podcast's name and cover linking to its page, the title, the player, the subscription links, the show notes, chapters and transcript where they exist, and the previous and next episode of the same podcast. It is not a choice of profile beside the kind. News keeps the profile the editor chose. An article with a recording and no podcast keeps the Video/audio profile.

6. **Addresses.** `/podcasts` lists the podcasts that are on, `/podcasts/<slug>` is the page of one and `/podcasts/<slug>/feed.xml` its feed, each under the locale's prefix. The page shows the cover at a modest size beside title, description and subscription links, then the episodes, newest first, then the news as a separate row. An episode's address is `/articles/<slug>`. The slug of a podcast is fixed once it has been switched on, because subscribers keep the feed's address. `podcasts` becomes a reserved page slug.

7. **One check decides for the feed and for every file.** The check of ADR 040 rule 3 stays in one place and asks, on current state, whether the published article in that locale is public, indexable and an episode, with ready audio, of a podcast that is on. It runs before a conditional request is honoured or a byte is read. An episode file is stored outside the media register, as the rendition is, so the media route has no address for it. A visitor reaches it only through this check or through a play grant, and an operator who may read the draft through the admin's own session. Unpublishing or restricting the article therefore closes both ways at the next request, and a replaced file is no longer served. Switching the podcast off closes the feed's addresses, while the article stays online and playable. The same recording uploaded to the library is another file, public or restricted by its own `access`, and nothing here governs it.

   The play grant for an episode file is that of ADR 040's amendment, point 2, with another scope: the site, the article, the locale and the file, instead of a block and a rendition. Every request resolves the published episode again and refuses when it no longer names that file. The site's video delivery policy does not apply, because no video is played. A restricted article gets no grant, so until the supporters' feed of rule 9 or a later decision a restricted episode cannot be played anywhere, on the site included.

8. **Identity survives a move.** The GUID remains article and locale. Moving an episode to another podcast, replacing its recording or renaming anything keeps it.

9. **Public and exclusive are access, not two podcasts.** An episode carries the access of ADR 016 like any article. The podcast's page shows a restricted episode as its teaser card. The public feed lists public episodes only, and neither the page, the structured data nor the share tags of a restricted one name a file. A feed for supporters is a second representation of the same podcast, personal and revocable, with public and restricted episodes together; its credentials and delivery need an ADR of their own before it is built. An episode with two cuts, one public and one for supporters, is a later decision.

10. **The podcast of a section goes away.** Its settings are dropped without conversion: the feed has only run on trial sites, and linking episodes is an editor's choice per article. A section keeps its archive, cover, links, article feeds and following by mail.

## Examples

- **Sound only.** An editor joins an article to "Onder water" as an episode, uploads its MP3 there and files it under Background and Opinion. It stands in both sections, on the podcast's page and in the feed.
- **Forgotten file.** The same article without a recording cannot be published as an episode; the editor adds the file or makes it news.
- **A loose video.** An article with a video under Background and without a podcast is in no feed.

## Rejected alternatives

- **The podcast as a switch on a section** (ADR 040 rule 1): see Context.
- **A page with a podcast profile**, as a dossier is: the feed and its files need a switch, a fixed slug and settings that must not wait in a draft revision of a page.
- **A third content type for episodes**: it duplicates the article's revisions, locales, access and search, and leaves episodes out of every list of articles.
- **Deriving the kind from the recording**: an episode whose file was forgotten would appear as news without a word.
- **An MP3 from the media library as the episode's audio**: a public library file answers at `/media/<id>/<file>` on its own `access`, cached for a year as `immutable`, whatever happens to the episode. Making that route ask about episodes would give a file two authorities, and the year in caches would still outlive a withdrawal.
- **The first audio block as the episode's audio**: moving a block would change what subscribers download.
- **Episodes at `/podcasts/<podcast>/<episode>`**: joining, leaving or moving would change the address of an article.
- **Two podcasts for public and supporters**: two pages, two covers and two sets of links for one show.

## Consequences

- A migration adds the podcast's table with forced RLS and drops `sections.podcast`. Tenant export and import carry podcasts and the link.
- Episode files get an upload of their own, sent in parts, with a limit well above the library's 25 MiB and with size and duration measured on the server. The library's limit does not change.
- An episode file counts towards the site's media storage and is kept while a retained revision names it; after that the orphan sweep removes it. Unlike a rendition it cannot be made again, so tenant export and import carry its bytes.
- The previous and next episode, the cover job, the feed and the file check move from the section to the podcast. The audio worker and ranged delivery do not change.
- The read route names an article's podcast and its kind, so apps need no guess. MCP gets the same operations as the admin (ADR 009).
- Until each step is built, the code on main still follows the section; `docs/reference/content-model.md` describes what runs.

## Amendment 2026-12-30: the metadata names the feed's file

Rule 9 keeps a file out of the metadata of a restricted episode and leaves open what a public one may name. An `AudioObject` and `og:audio` need an address that others can fetch.

1. **The address is the enclosure's, `/_podcast/<article>/<locale>/episode.mp3`, and it stands in the page only while the feed names it.** The check of rule 7 decides both, so the page makes nothing public that the podcast has not. A page kept in a cache can still name it after a withdrawal; the address itself then refuses, as for a subscriber who kept it.
2. **The player does not use it.** The visitor's press gives a play grant as before, and the grant's address stands in no page. An episode that the feed leaves out, because it is unindexed or its podcast is off, stays playable and names no file.
3. **A video is not touched.** Its `VideoObject` follows ADR 039, whose amendment decides when it names a file.

Rejected: an `AudioObject` without an address (it says there is audio and not where, although the feed does), and an address of its own for metadata (a second way to the same file, with a second moment at which it closes).

## Second amendment 2026-12-30: an episode plays on other sites

A share preview can hold a player, and somebody who writes about an episode wants to place it. Both need a page of ours in a frame of theirs, and until now every page refused that.

1. **One address may be framed by any site: `/_podcast/<article>/<locale>/embed`.** It is a page of its own with the podcast's name and cover, the title as a link to the article, and the browser's audio player. It answers `frame-ancestors *`. Every other page of a site keeps `'self'`, the player pages of a play action keep `'none'`, and the admin does not change.
2. **It has nothing a page around it could abuse.** No script, no form, no cookie read, and nothing that differs per visitor. A visitor who is tricked into a press starts a sound or opens the article.
3. **It plays the feed's file and gets no grant.** The check of rule 7 decides whether there is a player, and again for every request of the sound. The play grant stays with the article. An episode with a video plays its audio here: ADR 039 keeps the video on the site's own page, and its delivery policy is not asked.
4. **An episode the feed does not name has no player.** Withdrawn, restricted, unindexed, turned into news, or of a podcast that is off: the address answers 404 with one sentence, without the title or a reason, and the same sentence for an episode that never was. That answer may be framed too, because the frame is already on somebody's page.
5. **`og:video` and X's player card name this address on the same condition**, so a page names it only while it plays.

Rejected: a list of platforms that may frame it (it is never complete, and the file is already public to all of them), a play grant in the frame (it would let an episode outside the feed play elsewhere), the article itself in a frame (it has forms and a reader's session), and the video in the frame (the site's playback policy and the provider's grant are for its own pages).

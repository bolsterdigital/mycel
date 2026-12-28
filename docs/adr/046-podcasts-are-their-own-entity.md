# ADR 046 - A podcast is its own entity, and an episode is an article in it

- **Status**: accepted
- **Date**: 2026-12-28
- **Builds on**: [ADR 012](012-content-types-and-publishing.md) (articles, the revision), [ADR 016](016-readers-access-and-paywall.md) (access per item), [ADR 018](018-precise-editorial-operations.md) rule 5 (writing and publishing are separate), [ADR 025](025-one-document-header.md) (article profiles), [ADR 027](027-block-operations-rebase-and-entity-base.md) rule 5 (the base of an entity update), [ADR 039](039-managed-video.md) (video placement and playback)
- **Supersedes in part**: [ADR 040](040-podcast-audio-and-feeds.md) rule 1 (the section owns the podcast) and, in its rule 3 and its amendment of 2026-12-09, every check on a section and the rule that a video's rendition is the only audio beside it. Its other rules stand. Also the sentence in ADR 012's amendment of 2026-12-08 that lets a programme use a section.

## Context

ADR 040 made a podcast a switch on a section. The maintainer tried it on 2026-12-28 and it did not hold. The page of the podcast is the section's archive, so it lists articles that are no episode. An article has one place, so an episode cannot also stand under a subject. Whether an article is an episode follows from where it is filed, so a loose recording in that section goes out to listeners unasked. And a show recorded as sound only cannot exist, because only a managed video counts as a recording.

The maintainer chose the model below: several podcasts per site, ordinary articles that are joined to one, and later one podcast with a public and a supporters' variant.

## Decision

1. **A podcast is a tenant-owned entity.** A site has none, one or more. A podcast has a slug, a localised title and description, a square cover, a maker, a category, the explicit mark, whether it is episodic or a serial, subscription links and a support link. Switching it on or off, and changing one that is on, needs `content:publish`; a draft needs `content:write`. While it is off it has no page, feed or files, and its articles stay online. A podcast that an article still names cannot be deleted.

2. **An article belongs to at most one podcast, as an episode or as news.** The link is part of the article's revision: the podcast, the kind, and for an episode an optional season and number. The editor says which kind it is; it is never derived from whether there is a recording. Both kinds remain ordinary articles in overviews, search, sections, dossiers and the article feeds. A newsletter edition belongs to no podcast.

3. **An episode has a recording, and publishing one without is refused.** Its video is the first managed video in the document, as in ADR 039 and 040. Its own audio is a field of the episode that names an uploaded file, not an audio block: a block stays independent content, wherever it stands. Either is enough. News needs neither and never enters the podcast feed.

4. **An episode's own audio goes before the audio of its video.** With an uploaded file the feed and the listening mode use that file; without one they use the rendition of ADR 040 rule 2. When a chosen file is missing or not ready the episode waits; it does not fall back to the other version. Only the rendition shares the video's timeline, so only there does the player switch between watching and listening at the same second, and do chapters and transcript follow in both modes. With an uploaded file each version keeps its own position.

5. **The kind decides the layout.** An episode is drawn with the podcast's name and cover linking to its page, the title, the player, the subscription links, the show notes, chapters and transcript where they exist, and the previous and next episode of the same podcast. It is not a choice of profile beside the kind. News keeps the profile the editor chose. An article with a recording and no podcast keeps the Video/audio profile.

6. **Addresses.** `/podcasts` lists the podcasts that are on, `/podcasts/<slug>` is the page of one and `/podcasts/<slug>/feed.xml` its feed, each under the locale's prefix. The page shows the cover at a modest size beside title, description and subscription links, then the episodes, newest first, then the news as a separate row. An episode's address is `/articles/<slug>`. The slug of a podcast is fixed once it has been switched on, because subscribers keep the feed's address. `podcasts` becomes a reserved page slug.

7. **One check decides for the feed and for every file.** The check of ADR 040 rule 3 stays in one place and asks, on current state, whether the published article in that locale is an episode of a podcast that is on, public and indexable, with ready audio. It runs before a conditional request is honoured or a byte is read. An uploaded episode file is private in the blob store and reached only through this check or through the play grant of ADR 040's amendment, which covers it on the same terms. A file that somebody also places in a public block is public through that placement.

8. **Identity survives a move.** The GUID remains article and locale. Moving an episode to another podcast, replacing its recording or renaming anything keeps it.

9. **Public and exclusive are access, not two podcasts.** An episode carries the access of ADR 016 like any article. The podcast's page shows a restricted episode as its teaser card. The public feed lists public episodes only, and neither the page, the structured data nor the share tags of a restricted one name a file. A feed for supporters is a second representation of the same podcast, personal and revocable, with public and restricted episodes together; its credentials and delivery need an ADR of their own before it is built. An episode with two cuts, one public and one for supporters, is a later decision.

10. **The podcast of a section goes away.** Its settings are dropped without conversion: the feed has only run on trial sites, and linking episodes is an editor's choice per article. A section keeps its archive, cover, links, article feeds and following by mail.

## Examples

- **Sound only.** An editor uploads an MP3, joins the article to "Onder water" as an episode and files it under Background and Opinion. It stands in both sections, on the podcast's page and in the feed.
- **Forgotten file.** The same article without a recording cannot be published as an episode; the editor adds the file or makes it news.
- **A loose video.** An article with a video under Background and without a podcast is in no feed.

## Rejected alternatives

- **The podcast as a switch on a section** (ADR 040 rule 1): see Context.
- **A page with a podcast profile**, as a dossier is: the feed and its files need a switch, a fixed slug and settings that must not wait in a draft revision of a page.
- **A third content type for episodes**: it duplicates the article's revisions, locales, access and search, and leaves episodes out of every list of articles.
- **Deriving the kind from the recording**: an episode whose file was forgotten would appear as news without a word.
- **The first audio block as the episode's audio**: moving a block would change what subscribers download.
- **Episodes at `/podcasts/<podcast>/<episode>`**: joining, leaving or moving would change the address of an article.
- **Two podcasts for public and supporters**: two pages, two covers and two sets of links for one show.

## Consequences

- A migration adds the podcast's table with forced RLS and drops `sections.podcast`. Tenant export and import carry podcasts and the link.
- Audio uploads need a limit well above today's 25 MiB, sent in parts, with size and duration measured on the server.
- The previous and next episode, the cover job, the feed and the file check move from the section to the podcast. The audio worker and ranged delivery do not change.
- The read route names an article's podcast and its kind, so apps need no guess. MCP gets the same operations as the admin (ADR 009).
- Until each step is built, the code on main still follows the section; `docs/reference/content-model.md` describes what runs.

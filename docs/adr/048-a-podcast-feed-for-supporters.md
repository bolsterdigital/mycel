# ADR 048 - A supporter hears exclusive episodes through a personal feed address

- **Status**: accepted
- **Date**: 2026-12-31
- **Builds on**: [ADR 016](016-readers-access-and-paywall.md) (readers, access per item; its rule 5 announces signed feed addresses per reader), [ADR 019](019-supporter-consistency-identity-and-retention.md) rules 4 and 5 (access is computed at each read), [ADR 040](040-podcast-audio-and-feeds.md) (audio in ranges, no file without a check), [ADR 046](046-podcasts-are-their-own-entity.md) rules 7, 8 and 9 (one check, a lasting GUID, public and exclusive in one podcast), [ADR 047](047-closed-site.md) rule 3 (a closed site)
- **Supersedes**: nothing. It is the ADR that ADR 046 rule 9 asks for.

## Context

An episode can be for supporters only, and then it can be heard nowhere: the public feed leaves it out and the article grants no sound. The maintainer decided on 2026-12-28 that a supporter gets one feed with every episode, public and exclusive, and that it ends with the support.

A podcast app knows no sign-in. It keeps an address, asks for it from its own servers or from a phone, every hour, for years, and keeps the address of every file it saw. So the address is the credential, it lives in places we do not control, and closing it has to work at our end.

## Decision

1. **One address per supporter per podcast.** A row names the supporter and the podcast and holds nothing else but its moment. A signed-in reader makes it on their own page. It is offered while the podcast is on and has an episode with ready audio that is not public and that this reader may hear.

2. **The address holds a signed name of that row, and the database holds no secret.** The text in the address is the row's id and the locale with the installation's signature, as in a sign-in link (ADR 016, 2026-11-17). A copy of the database or of a backup opens no feed, because the signing secret is not in it; there is therefore no token to hash. It also lets the reader's page show the same address again, for a second phone. Changing the installation's signing secret ends every address.

3. **Renewing makes another row, ending deletes it.** The old address and every file address that came from it stop at the next request. Nobody can bring a deleted row back, so there is no state "revoked" to forget to ask about.

4. **Every request decides again**, a HEAD, a range and a conditional one alike, before a validator is compared or a byte is read: the signature, the row, a supporter who is not erased or registered for erasure, the podcast that is on, and then `hasAccess` for each episode with the grants of that moment. Nothing about access stands in the address or is stored with the row.

5. **The feed stands while the access does.** It answers while the supporter has a standing grant on any tier, or while it lists an episode for members, which every reader may hear. After that it is a 404. Support that starts again opens the same address again. The feed does not shrink to the public episodes when support ends: an app would show a feed that works, with episodes missing and no word why. It also does not close when an editor makes the last exclusive episode public, because the grant still stands.

6. **It lists what the public feed lists, and the exclusive episodes this supporter may hear.** Same show, order, cover and rules: an episode marked `noindex` or without ready audio is in neither. The GUID is that of ADR 046 rule 8, so an episode that goes from exclusive to public, or back, is not a new one in the app. Exclusive episodes of a tier the supporter does not have are left out without a trace.

7. **A file has an address of its own that gives away nothing more.** A public episode keeps its public address. An exclusive one gets a signed name of the row, the article and the locale. Apps let people share the address of a sound; whoever gets that hears one episode and cannot derive the feed from it. It has no expiry, because an app keeps it for years (ADR 040 rejects a signature that expires), and it closes by rule 4. When the episode becomes public it keeps working.

8. **It is not for directories.** The feed carries `itunes:block`, names its own address nowhere, and every answer says `noindex` and sends no referrer. The public page and the public feed never mention that a personal one exists for somebody.

9. **Caches and logs do not keep it.** An answer is `private, no-cache`: the app may keep its copy and has to ask before it uses it, and no shared cache keeps one. A refusal is `private, no-store` and says the same for every reason. The application logs the route's name and never the path. Caddy keeps no access log, and its error log, which holds the address of a request that failed, masks this part of it. An installation behind another proxy has to do the same there.

10. **A shared address is limited by what it opens, not by watching who uses it.** It gives what its supporter may hear and ends with their access; the supporter can renew it, and an operator ends the access. We do not count devices, keep client addresses or note when it was last used: that is a listening record of a person, and a phone, a watch and an app's server already look like three listeners.

11. **Making, renewing and ending an address are use cases of the signed-in reader alone.** They stand beside the reader's account, take no supporter in their input, and no key, agent or operator reaches them, so nobody in the team can read somebody's address. Reading the feed is not a use case: like a session it is authentication by the address, with no MCP tool. The record of a supporter (ADR 003 rule 5) says which podcasts and since when, without the address. An erasure deletes the rows. An export leaves them out, since the address hangs on this installation's hostname and secret.

12. **On the site the reader's session opens the sound.** A supporter whose app takes no address of its own, Spotify for one, listens on the article. The play grant of ADR 046 rule 7 is then given to a reader with access, and every request to the granted address asks for the session and the access again, so a copied address plays for nobody else. This changes the sentence in that rule that gives a restricted article no grant.

## Rejected alternatives

- **A random token of which the database keeps a hash**: as safe, and the address can be shown only once. A second phone would then need a new address, which silences the first.
- **A user name and password in the feed** (HTTP Basic): several apps and directories do not support it, and those that do keep the password in the same place as the address.
- **One address for the whole site**: renewing it for one app would silence every podcast of the site.
- **The feed's own secret in the file addresses**: sharing one episode from an app would hand over the feed.
- **Files that need no check because they are hard to guess**: they stay open after the support ends.
- **The supporter's address or name in the feed's title**, as a deterrent: it shows up on screens and in screenshots, and in the servers of the app.
- **A limit on the number of devices**: see rule 10.
- **A podcast of its own for supporters**: ADR 046 rejects it.

## Consequences

- Migration 0127 adds `podcast_feeds` with forced RLS. The application role may insert, read and delete; a row is never changed.
- Copies that an app already downloaded stay on the phone.
- A restored backup can bring back a row that was renewed or ended since. The address then works again for a supporter who still has access; an erasure is applied again after a restore as for every table.
- A site that moves to another installation, or gets another primary hostname, keeps no personal addresses: the first loses the rows, the second redirects, which most apps follow.
- An app's own server sees the address and the sound. That holds for every private feed and belongs in the explanation the supporter reads.
- The feed is built per supporter at each request, at most `PODCAST_FEED_MAX` episodes. No measurement asks for a cache yet, and one would have to be keyed by the grants.
- Built in three steps: the address, the feed and its files; then the reader's page with the explanation; then playing on the article (rule 12).

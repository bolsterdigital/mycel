// Playing an episode's own MP3 on its article (ADR 046 rule 7): the play grant of ADR 040's
// amendment, point 2, over the site, the article, the locale and the file. The page carries only
// a same-site play action; that action mints an address which the audio element keeps asking
// ranges of, so a listen with ordinary pauses runs to the end with the screen off and without
// script. Every request to it, a HEAD, a range and a conditional one alike, checks the signature
// and the expiry and then reads the published article again: it must still be public and still
// name that file as its episode's audio. So unpublishing, restricting, making it news or replacing
// the file closes a kept address at the next request, and the expiry bounds how long a copied one
// works while the episode stays as it is.
//
// Whether the podcast is on is not asked: switching it off closes the feed, and the article stays
// online and playable. Neither is `noindex`, which keeps an episode out of the feed and not off the
// site. A restricted article gets no grant, also for a reader who may read it, until the
// supporters' feed has an ADR of its own (rule 9).
//
// Rejected: the feed's address as what the player plays (it closes with the podcast, while the
// article stays playable; the head may name it for others, ADR 046 amendment), a grant over the revision (an unrelated edit would cut
// a listener off) and the fifteen minutes of a track grant (the first range after a quarter hour
// would stop the listen).
import type { TransactionContext } from '../../ports.js';
import type { PublishedItem } from '../public.js';
import type { ContentDocument } from '../model.js';
import { episodeAudioVersion, type EpisodeAudio } from './episode-audio.js';
import { publishedArticle, type PodcastFile } from './episodes.js';

const HOUR = 3600;

/** A grant lasts twice the length of the file, an hour at least and a day at most. */
const lifetime = (durationMs: number) =>
  Math.min(Math.max(Math.ceil((2 * durationMs) / 1000), HOUR), 24 * HOUR);

export interface EpisodePlacement {
  itemId: string;
  locale: string;
}

const token = (tenant: string, { itemId, locale }: EpisodePlacement, file: string, exp: number) =>
  `episode-audio:${tenant}:${itemId}:${locale}:${file}:${exp}`;

/** The ready file a public document plays as its episode's own audio, or null. */
async function ownAudio(
  ctx: TransactionContext,
  doc: ContentDocument
): Promise<EpisodeAudio | null> {
  if (doc.type !== 'article' || doc.access.level !== 'public') return null;
  if (doc.podcast?.kind !== 'episode' || !doc.podcast.audioId) return null;
  const file = await ctx.episodeAudio.get(doc.podcast.audioId);
  return file && file.durationMs !== null ? file : null;
}

/** What a published item says about its own audio: that a play action will be granted. */
export async function playableEpisodeAudio(
  ctx: TransactionContext,
  doc: ContentDocument
): Promise<NonNullable<PublishedItem['episodeAudio']> | null> {
  const file = await ownAudio(ctx, doc);
  return file && { seconds: Math.round(file.durationMs! / 1000) };
}

export interface EpisodeAudioGrant {
  /** The file the grant is for; part of the address. */
  file: string;
  issued: number;
  expires: number;
  signature: string;
  seconds: number;
  title: string;
}

/** The visitor's play action: a grant for the file the published episode names now, or null. */
export async function grantEpisodeAudio(
  ctx: TransactionContext,
  target: EpisodePlacement
): Promise<EpisodeAudioGrant | null> {
  const doc = await publishedArticle(ctx, target.itemId, target.locale);
  const file = doc && (await ownAudio(ctx, doc));
  if (!doc || !file) return null;
  const issued = Math.floor(ctx.clock.now().getTime() / 1000);
  const expires = issued + lifetime(file.durationMs!);
  return {
    file: file.id,
    issued,
    expires,
    signature: await ctx.signer.sign(token(ctx.principal.tenantId, target, file.id, expires)),
    seconds: Math.round(file.durationMs! / 1000),
    title: doc.title[target.locale] ?? '',
  };
}

/** The bytes behind a grant, or null once it expired or the episode no longer names the file. */
export async function grantedEpisodeAudio(
  ctx: TransactionContext,
  target: EpisodePlacement,
  grant: { file: string; exp: number; signature: string }
): Promise<Extract<PodcastFile, { kind: 'parts' }> | null> {
  const { file: id, exp, signature } = grant;
  if (!Number.isSafeInteger(exp) || exp * 1000 <= ctx.clock.now().getTime()) return null;
  if ((await ctx.signer.verify(signature)) !== token(ctx.principal.tenantId, target, id, exp))
    return null;
  const doc = await publishedArticle(ctx, target.itemId, target.locale);
  const file = doc && (await ownAudio(ctx, doc));
  if (!file || file.id !== id) return null;
  return { kind: 'parts', file, version: await episodeAudioVersion(file) };
}

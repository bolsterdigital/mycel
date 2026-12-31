// Playing an episode's own MP3 on its article (ADR 046 rule 7): the play grant of ADR 040's
// amendment, point 2, over the site, the article, the locale and the file. The page carries only
// a same-site play action; that action mints an address which the audio element keeps asking
// ranges of, so a listen with ordinary pauses runs to the end with the screen off and without
// script. Every request to it, a HEAD, a range and a conditional one alike, checks the signature
// and the expiry and then reads the published article again: it must still name that file as its
// episode's audio, and be open to whoever asks. So unpublishing, restricting, making it news or
// replacing the file closes a kept address at the next request, and the expiry bounds how long a
// copied one works while the episode stays as it is.
//
// An episode that is not public plays for a reader with access (ADR 048 rule 12), decided by the
// same `hasAccess` as its text. The signature then also covers the reader's session, and every
// request asks for that session and the grants again. So a copied address plays for nobody else,
// and signing out, the end of the support and an erasure close it at the next request.
//
// Whether the podcast is on is not asked: switching it off closes the feed, and the article stays
// online and playable. Neither is `noindex`, which keeps an episode out of the feed and not off the
// site.
//
// Rejected: the feed's address as what the player plays (it closes with the podcast, while the
// article stays playable; the head may name it for others, ADR 046 amendment), a grant over the revision (an unrelated edit would cut
// a listener off) and the fifteen minutes of a track grant (the first range after a quarter hour
// would stop the listen). For a restricted episode also a grant that carries the access itself, as
// a signed media path does: it would play on after the support ended.
import type { TransactionContext } from '../../ports.js';
import { hasAccess } from '../access/model.js';
import { readerAccess } from '../access/projection.js';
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

/** The same for one reader's session, or null for a principal without one. */
function sessionToken(ctx: TransactionContext, place: EpisodePlacement, file: string, exp: number) {
  const { actor, tenantId } = ctx.principal;
  return actor.kind === 'reader'
    ? `${token(tenantId, place, file, exp)}:reader:${actor.sessionId}`
    : null;
}

/** The ready file a document plays for this principal as its episode's own audio, or null. */
async function ownAudio(
  ctx: TransactionContext,
  doc: ContentDocument
): Promise<EpisodeAudio | null> {
  if (doc.type !== 'article') return null;
  if (doc.podcast?.kind !== 'episode' || !doc.podcast.audioId) return null;
  if (doc.access.level !== 'public') {
    const reader = await readerAccess(ctx);
    if (!hasAccess(reader, doc, ctx.clock.now())) return null;
  }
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

/**
 * The visitor's play action: a grant for the file the published episode names now, or null. That of
 * a restricted episode is good for the session that asked and no other.
 */
export async function grantEpisodeAudio(
  ctx: TransactionContext,
  target: EpisodePlacement
): Promise<EpisodeAudioGrant | null> {
  const doc = await publishedArticle(ctx, target.itemId, target.locale);
  const file = doc && (await ownAudio(ctx, doc));
  if (!doc || !file) return null;
  const issued = Math.floor(ctx.clock.now().getTime() / 1000);
  const expires = issued + lifetime(file.durationMs!);
  const signed =
    doc.access.level === 'public'
      ? token(ctx.principal.tenantId, target, file.id, expires)
      : sessionToken(ctx, target, file.id, expires);
  if (!signed) return null;
  return {
    file: file.id,
    issued,
    expires,
    signature: await ctx.signer.sign(signed),
    seconds: Math.round(file.durationMs! / 1000),
    title: doc.title[target.locale] ?? '',
  };
}

/**
 * The bytes behind a grant, or null once it expired, the episode no longer names the file or this
 * principal may not hear it. A grant made while the episode was public opens no restricted one.
 */
export async function grantedEpisodeAudio(
  ctx: TransactionContext,
  target: EpisodePlacement,
  grant: { file: string; exp: number; signature: string }
): Promise<Extract<PodcastFile, { kind: 'parts' }> | null> {
  const { file: id, exp, signature } = grant;
  if (!Number.isSafeInteger(exp) || exp * 1000 <= ctx.clock.now().getTime()) return null;
  const signed = await ctx.signer.verify(signature);
  if (!signed) return null;
  const own = signed === sessionToken(ctx, target, id, exp);
  if (!own && signed !== token(ctx.principal.tenantId, target, id, exp)) return null;
  const doc = await publishedArticle(ctx, target.itemId, target.locale);
  if (!own && doc?.access.level !== 'public') return null;
  const file = doc && (await ownAudio(ctx, doc));
  if (!file || file.id !== id) return null;
  return { kind: 'parts', file, version: await episodeAudioVersion(file) };
}

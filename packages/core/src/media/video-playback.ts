// Playback reads the current published placement on every grant. A video record or a provider
// binding alone can never open delivery. Drafts, teasers and zones cannot mint a grant.
//
// The same grant opens the recording to listen to (ADR 040, amendment, point 2): the MP3 that was
// made from it, at an address signed over the site, the placement and that rendition. Every request
// to it resolves the placement again, so withdrawing the article or switching delivery off closes
// a kept address at the next request. An episode with an MP3 of its own gets none: that file is
// its listening version, with a position of its own (ADR 046 rule 4).
//
// A placement that is not public plays for a reader who gets the whole item (ADR 039, amendment
// 2026-12-31). What this site serves of it, the tracks and the sound, is then signed for that
// reader's session and asks for the session and the access again; the provider's own addresses
// last their fifteen minutes. Rejected: one signature for both, which would let an address from
// when the article was public open it after it was restricted.
import { chapterList, transcriptCues, transcriptText } from './transcript.js';
import { z } from 'zod';
import { allBlocks, BlockId } from '../content/blocks.js';
import { ContentType, Slug } from '../content/model.js';
import { publishedArticle } from '../content/podcast/episodes.js';
import { getPublished } from '../content/public.js';
import { entitled } from '../entitlements/guards.js';
import { UseCaseError } from '../errors.js';
import { Locale, pickAny } from '../i18n/locale.js';
import { getIntegrationPlacement } from '../integrations/service.js';
import type { TransactionContext } from '../ports.js';
import type { VideoAudio } from './ports.js';
import { grantSeconds, readyAudio, videoAudioKey } from './video-audio.js';
import type { VideoRecord } from './video-model.js';

export const VideoPlacement = z
  .object({
    locale: Locale,
    type: ContentType,
    slug: Slug,
    block: BlockId,
  })
  .strict();
export type VideoPlacement = z.infer<typeof VideoPlacement>;

export async function videoPresentation(ctx: TransactionContext, id: string, locale?: string) {
  const video = await ctx.videos.get(id);
  if (!video || video.trashedAt) return null;
  const upload = await ctx.videos.upload(id);
  const playable =
    !!ctx.videoProvider &&
    upload?.libraryId === ctx.videoProvider.libraryId &&
    upload.state === 'ready' &&
    !!upload.providerId &&
    !!upload.mp4Height &&
    video.hasSource;
  const track = playable && locale ? (video.publishedTracks[locale] ?? '') : '';
  const chapters = playable && locale ? (video.publishedChapters?.[locale] ?? '') : '';
  return {
    // Whether the recording can also be listened to: its sound, in step with the picture.
    listen: playable && !!locale && !!(await readyAudio(ctx, video)),
    // The lines with their times for the page, and the readable text search has always indexed.
    transcript: transcriptCues(track),
    transcriptText: transcriptText(track),
    // Chapters (MY-305) only beside a playable recording: they seek in it.
    chapters: chapterList(chapters),
    metadata: video.metadata,
    duration: video.durationSeconds,
    posterId: video.posterId,
    playable,
    // The one origin a page with this recording may fetch media from once its play is pressed
    // (the page's CSP, MY-305): the binding's CDN, never a value the tenant typed.
    origin: playable ? ctx.videoProvider!.playbackOrigin : null,
  };
}

/** Whether this site plays its videos at all: its plan and its own switch (ADR 039 rule 4). */
export async function sitePlaysVideo(ctx: TransactionContext): Promise<boolean> {
  if (!entitled(ctx.principal, 'blocks.video')) return false;
  const { embeds } = await getIntegrationPlacement.handler(ctx, {});
  return embeds.includes('bunny-stream');
}

/** Where the provider holds a live recording that is ready to play, or null. */
export async function playableUpload(ctx: TransactionContext, video: VideoRecord) {
  const upload = await ctx.videos.upload(video.id);
  const provider = ctx.videoProvider;
  if (
    video.trashedAt ||
    !video.hasSource ||
    upload?.state !== 'ready' ||
    !provider ||
    provider.libraryId !== upload.libraryId ||
    !upload.providerId ||
    !upload.mp4Height
  )
    return null;
  return { provider, providerId: upload.providerId, mp4Height: upload.mp4Height };
}

async function placedRecording(ctx: TransactionContext, target: VideoPlacement) {
  if (!(await sitePlaysVideo(ctx))) return null;
  try {
    const item = await getPublished.handler(ctx, target);
    if (item.gate !== null) return null;
    // Whose session this is good for: null for a public item, which is anybody's.
    const { actor } = ctx.principal;
    const session = item.access !== 'public' && actor.kind === 'reader' ? actor.sessionId : null;
    if (item.access !== 'public' && !session) return null;
    const block = allBlocks(item.blocks).find((candidate) => candidate.id === target.block);
    if (block?.type !== 'video') return null;
    const video = await ctx.videos.get(block.props.videoId);
    const playable = video && (await playableUpload(ctx, video));
    return playable ? { video, item, session, ...playable } : null;
  } catch (e) {
    if (e instanceof UseCaseError && e.code === 'not_found') return null;
    throw e;
  }
}

/** A signed text track of a placement: the captions, or the chapters (MY-305). */
export const TrackKind = z.enum(['captions', 'chapters']);
export type TrackKind = z.infer<typeof TrackKind>;

/** What a signature for a placement ends in: nothing for a public one, else the reader's session. */
const forSession = (session: string | null) => (session ? `:reader:${session}` : '');

const trackToken = (
  tenant: string,
  video: string,
  revision: string,
  block: string,
  locale: string,
  kind: TrackKind,
  exp: number,
  version: string,
  session: string | null
) =>
  `video-track:${tenant}:${video}:${revision}:${block}:${locale}:${kind}:${exp}:${version}` +
  forSession(session);

/** The published track of one kind in the placement's locale, or null without one. */
const publishedTrack = (video: VideoRecord, locale: string, kind: TrackKind) =>
  (kind === 'captions' ? video.publishedTracks[locale] : video.publishedChapters?.[locale]) || null;

type Placement = NonNullable<Awaited<ReturnType<typeof placedRecording>>>;

/** The sound a placement is listened to with, or null: none is ready, or the episode has its own. */
async function placedAudio(ctx: TransactionContext, { item, video }: Placement) {
  if (item.type === 'article') {
    const doc = await publishedArticle(ctx, item.id, item.locale);
    if (doc?.podcast?.kind === 'episode' && doc.podcast.audioId) return null;
  }
  return readyAudio(ctx, video);
}

/** Over the rendition and not the revision: an unrelated edit does not cut a listener off. */
const audioToken = (
  tenant: string,
  { item, video, session }: Placement,
  block: string,
  { sourceVersion, profile }: VideoAudio,
  exp: number
) =>
  `video-audio:${tenant}:${item.id}:${item.locale}:${block}:${video.id}:${sourceVersion}:${profile}:${exp}` +
  forSession(session);

export async function grantVideo(ctx: TransactionContext, target: VideoPlacement) {
  const placement = await placedRecording(ctx, target);
  if (!placement) return null;
  const { provider, providerId, mp4Height, item, video, session } = placement;
  const issued = Math.floor(ctx.clock.now().getTime() / 1000);
  const expires = issued + 900;
  // Each track gets its own signature over its own text: a changed track fails the old link.
  const sign = async (kind: TrackKind) => {
    const text = publishedTrack(video, target.locale, kind);
    if (!text) return null;
    const token = trackToken(
      ctx.principal.tenantId,
      video.id,
      item.revisionId,
      target.block,
      target.locale,
      kind,
      expires,
      await ctx.inputHasher.hash(text),
      session
    );
    return { expires, signature: await ctx.signer.sign(token) };
  };
  const signAudio = async () => {
    const audio = await placedAudio(ctx, placement);
    if (!audio) return null;
    const until = issued + grantSeconds(audio.durationMs!);
    const token = audioToken(ctx.principal.tenantId, placement, target.block, audio, until);
    return {
      expires: until,
      signature: await ctx.signer.sign(token),
      seconds: Math.round(audio.durationMs! / 1000),
    };
  };
  return {
    expires,
    issued,
    ...provider.signPlayback(providerId, mp4Height, new Date(expires * 1000)),
    title: pickAny(video.metadata.title, target.locale) ?? item.title,
    track: await sign('captions'),
    chapters: await sign('chapters'),
    audio: await signAudio(),
  };
}

/** The sound behind a grant, or null once it expired or the placement would no longer grant it. */
export async function readVideoAudio(
  ctx: TransactionContext,
  target: VideoPlacement,
  exp: number,
  signature: string
): Promise<{ kind: 'blob'; key: string; version: string } | null> {
  if (!Number.isSafeInteger(exp) || exp * 1000 <= ctx.clock.now().getTime()) return null;
  const placement = await placedRecording(ctx, target);
  const audio = placement && (await placedAudio(ctx, placement));
  if (!audio) return null;
  const { tenantId } = ctx.principal;
  const expected = audioToken(tenantId, placement, target.block, audio, exp);
  if ((await ctx.signer.verify(signature)) !== expected) return null;
  return {
    kind: 'blob',
    key: videoAudioKey(tenantId, placement.video.id, audio.fileId!),
    version: audio.sha256!,
  };
}

export async function readVideoTrack(
  ctx: TransactionContext,
  target: VideoPlacement,
  exp: number,
  signature: string,
  kind: TrackKind = 'captions'
) {
  if (!Number.isSafeInteger(exp) || exp * 1000 <= ctx.clock.now().getTime()) return null;
  const placement = await placedRecording(ctx, target);
  const text = placement && publishedTrack(placement.video, target.locale, kind);
  if (!placement || !text) return null;
  const expected = trackToken(
    ctx.principal.tenantId,
    placement.video.id,
    placement.item.revisionId,
    target.block,
    target.locale,
    kind,
    exp,
    await ctx.inputHasher.hash(text),
    placement.session
  );
  return (await ctx.signer.verify(signature)) === expected ? text : null;
}

// The MP3 of an episode in the admin: a posted form as one of the three use cases of an upload, a
// refusal as the admin's copy, and the file for the editor to listen to. Core decides what a part
// may be and which article may name the file.
// Rejected: JSON with base64 from the browser (a third more to send; the multipart part becomes
// base64 here, where it costs nothing) and a signed address for listening (it would outlive the
// session that asked for it).
import {
  can,
  episodeAudioBlob,
  episodeAudioVersion,
  isUuid,
  MAX_EPISODE_AUDIO_BYTES,
  useCases,
  UseCaseError,
  type BlobStore,
  type ContentDocument,
  type Invoker,
  type Logger,
  type Principal,
  type UnitOfWork,
} from '@mycel/core';
import type { UiKey } from '../../../../i18n/index.js';
import type { EpisodeFile } from '../../../admin/article-place/episode-audio-upload.js';
import { failureOf, orNull, text } from '../../admin/admin-actions.js';
import { blobResponse } from '../../http/blob-response.js';
import { PRIVATE_NO_STORE } from '../../http/http-cache.js';

const ISSUES: Record<string, UiKey> = {
  'content.episode-audio.too-large': 'admin.podcast.audio.tooLarge',
  'content.episode-audio.not-mp3': 'admin.podcast.audio.notMp3',
  'media.bytes.empty': 'admin.podcast.audio.notMp3',
  'media.filename.empty': 'admin.media.error.filename',
  'media.filename.too-long': 'admin.media.error.filename',
  'media.filename.invalid': 'admin.media.error.filename',
};

export type Posted =
  | { ok: true; file: EpisodeFile | { id: string } }
  | { ok: false; status: number; error: UiKey; what?: UiKey };

/** `filename` and `bytes` start an upload, `id`, `index` and `part` go on, `delete` drops a file. */
export async function postEpisodeAudio(
  invoker: Invoker,
  principal: Principal,
  data: FormData
): Promise<Posted> {
  const part = data.get('part');
  try {
    if (data.has('delete'))
      return {
        ok: true,
        file: await invoker.run(useCases.deleteEpisodeAudio, principal, {
          id: text(data, 'delete'),
        }),
      };
    return {
      ok: true,
      file:
        part instanceof File
          ? await invoker.run(useCases.uploadEpisodeAudio, principal, {
              id: text(data, 'id'),
              index: Number(text(data, 'index')),
              bytes: Buffer.from(await part.arrayBuffer()).toString('base64'),
            })
          : await invoker.run(useCases.createEpisodeAudio, principal, {
              filename: text(data, 'filename'),
              bytes: Number(text(data, 'bytes')),
            }),
    };
  } catch (e) {
    if (!(e instanceof UseCaseError)) throw e;
    const { status, body } = failureOf(e, 'upload', {
      conflict: 'admin.podcast.audio.failed',
      notFound: 'admin.podcast.audio.failed',
      invalid: 'admin.podcast.audio.failed',
      issues: ISSUES,
    });
    return { ok: false, status, error: body.error, ...(body.what ? { what: body.what } : {}) };
  }
}

/** The file an article names and how large another may be, for its form. */
export async function episodeAudioOf(
  invoker: Invoker,
  principal: Principal,
  doc: ContentDocument
): Promise<{ stored: EpisodeFile | null; maxBytes: number }> {
  const id =
    doc.type === 'article' && doc.podcast?.kind === 'episode' ? doc.podcast.audioId : undefined;
  const stored = id ? await orNull(invoker.run(useCases.getEpisodeAudio, principal, { id })) : null;
  return { stored, maxBytes: MAX_EPISODE_AUDIO_BYTES };
}

const refused = (status: number) =>
  new Response(null, {
    status,
    headers: { 'cache-control': PRIVATE_NO_STORE, 'x-content-type-options': 'nosniff' },
  });

/** The sound for an operator who may read content; another site's file is a 404 like none at all. */
export async function previewEpisodeAudio(
  deps: { uow: UnitOfWork; blobs: BlobStore; log?: Logger },
  principal: Principal | null,
  id: string,
  request: Request
): Promise<Response> {
  if (!principal || !can(principal, 'content:read')) return refused(403);
  const file = isUuid(id) ? await deps.uow.run(principal, (ctx) => ctx.episodeAudio.get(id)) : null;
  if (!file || file.durationMs === null) return refused(404);
  const response = await blobResponse(
    { ...deps, blobs: episodeAudioBlob(deps.blobs, principal.tenantId, file) },
    id,
    {
      'content-type': 'audio/mpeg',
      etag: `"${await episodeAudioVersion(file)}"`,
      'cache-control': PRIVATE_NO_STORE,
      'x-content-type-options': 'nosniff',
    },
    {
      method: request.method,
      range: request.headers.get('range'),
      ifRange: request.headers.get('if-range'),
    }
  );
  return response ?? refused(404);
}

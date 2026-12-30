// The upload of an episode's MP3 from the article's form, one request per part (rules and copy in
// lib/server/content/podcast/episode-audio.ts); `body-limit.ts` lets one part through here.
import { json } from '@sveltejs/kit';
import { formatBytes } from '#lib/admin/format.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { postEpisodeAudio } from '#lib/server/content/podcast/episode-audio.js';
import { runtime } from '#lib/server/runtime.js';
import { MAX_EPISODE_AUDIO_BYTES } from '@mycel/core';
import { fill, langOf, ui } from '../../../../../../i18n/index.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, url, params, request }) => {
  const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
  const answer = await postEpisodeAudio(runtime().invoker, principal, await request.formData());
  if (answer.ok) return json(answer.file);
  const locale = langOf(locals);
  const t = ui(locale);
  const error = fill(t(answer.error), {
    what: answer.what ? t(answer.what) : '',
    max: formatBytes(MAX_EPISODE_AUDIO_BYTES, locale),
  });
  return json({ error }, { status: answer.status });
};

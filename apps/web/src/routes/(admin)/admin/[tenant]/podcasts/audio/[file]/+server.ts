// An uploaded episode for the editor who made it, before anyone else may hear it (ADR 046 rule 7):
// the operator's session is the check. A visitor's address is `_podcast` on the site.
import { adminMediaPrincipal } from '#lib/server/admin/admin.js';
import { previewEpisodeAudio } from '#lib/server/content/podcast/episode-audio.js';
import { runtime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, request }) =>
  previewEpisodeAudio(
    runtime(),
    await adminMediaPrincipal(locals, params.tenant),
    params.file,
    request
  );

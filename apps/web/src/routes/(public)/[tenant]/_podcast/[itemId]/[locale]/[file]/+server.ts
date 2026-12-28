// The audio, transcript and chapters of one podcast episode; the rules are in
// lib/server/public/podcast/files.ts. HEAD comes here too, and opens no file.
import { shareable } from '#lib/server/http/security-headers.js';
import { serveEpisodeFile } from '#lib/server/public/podcast/files.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite, siteTenant } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, request }) =>
  shareable(await serveEpisodeFile(runtime(), siteTenant(requireSite(locals)), params, request));

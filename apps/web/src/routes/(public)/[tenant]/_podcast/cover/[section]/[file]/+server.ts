// The square cover of a section's podcast; the rules are in lib/server/public/podcast/files.ts.
import { shareable } from '#lib/server/http/security-headers.js';
import { servePodcastCover } from '#lib/server/public/podcast/files.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite, siteTenant } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, request }) =>
  shareable(await servePodcastCover(runtime(), siteTenant(requireSite(locals)), params, request));

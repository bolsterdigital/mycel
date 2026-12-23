// An image a mail shows, under the site; the rules are in lib/server/public/mail-image.ts.
import { serveMailImage } from '#lib/server/public/mail-image.js';
import { shareable } from '#lib/server/http/security-headers.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite, siteTenant } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) =>
  shareable(await serveMailImage(runtime(), siteTenant(requireSite(locals)), params.file));

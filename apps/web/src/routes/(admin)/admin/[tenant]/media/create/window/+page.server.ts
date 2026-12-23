// The page that stores what the image editor makes (MY-346, docs/reference/media.md § Images from
// the image editor). It holds settings only: the image arrives in the browser and goes through the
// ordinary upload route with this operator's session and rights.
//
// The editor lives on another origin and answers through `window.opener`. The admin's
// `Cross-Origin-Opener-Policy: same-origin` cuts that link, so this one document asks for the
// variant that keeps it for windows it opens itself. A page that opens this one still gets no
// handle. Set here, after the access check, and not by path in hooks.server.ts: a refusal or a
// redirect on this address keeps the strict value.
import { langOf } from '../../../../../../../i18n/index.js';
import { imageCreatorFor } from '#lib/server/admin/media/image-creator.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, setHeaders }) => {
  const { tenant } = await parent();
  const creator = imageCreatorFor(runtime().config, locals.principal!);
  if (!creator) refuse(404);
  setHeaders({ 'cross-origin-opener-policy': 'same-origin-allow-popups' });
  return { tenant, locale: langOf(locals), creator };
};

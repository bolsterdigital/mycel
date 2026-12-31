// The audio, transcript and chapters of one podcast episode; the rules are in
// lib/server/public/podcast/files.ts. HEAD comes here too, and opens no file. `play` is the
// article's own play action for an episode's MP3 and the address it grants
// (lib/server/public/podcast/play.ts): a POST is the visitor's deliberate press. `embed` is the
// small player other sites may frame (lib/server/public/podcast/embed.ts).
import { error } from '@sveltejs/kit';
import { shareable } from '#lib/server/http/security-headers.js';
import { serveEpisodeEmbed } from '#lib/server/public/podcast/embed.js';
import { serveEpisodeFile } from '#lib/server/public/podcast/files.js';
import { grantAudioPlay, serveGrantedAudio } from '#lib/server/public/podcast/play.js';
import { readerOfRequest } from '#lib/server/public/reader.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite, sitePath, siteTenant } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, request, cookies }) => {
  const site = requireSite(locals);
  const tenant = siteTenant(site);
  if (params.file === 'embed') {
    if (!site.tenant.locales.includes(params.locale)) error(404);
    return serveEpisodeEmbed(runtime(), tenant, params, {
      path: (path) => sitePath(site, path),
      defaultLocale: site.tenant.defaultLocale,
    });
  }
  return params.file === 'play'
    ? serveGrantedAudio(runtime(), tenant, params, request, await readerOfRequest(cookies, site))
    : shareable(await serveEpisodeFile(runtime(), tenant, params, request));
};

export const POST: RequestHandler = async ({ params, locals, request, cookies }) => {
  const site = requireSite(locals);
  if (params.file !== 'play' || !site.tenant.locales.includes(params.locale)) error(404);
  const page = {
    back: (path: string) => sitePath(site, path),
    defaultLocale: site.tenant.defaultLocale,
  };
  const reader = await readerOfRequest(cookies, site);
  return grantAudioPlay(runtime(), siteTenant(site), params, request, page, reader);
};

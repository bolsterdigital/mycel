// The small player of an episode that any site may frame (ADR 046, second amendment), as a function
// over the ports:
//
//   GET /_podcast/<article>/<locale>/embed
//
// The one page of a site with `frame-ancestors *`. What makes that safe is what it lacks: no script,
// no form, no cookie, nothing that differs per visitor. Core gives it an episode only while the feed
// names that episode's audio (`episodeEmbed`), and the sound is the feed's own `episode.mp3`, which
// asks the same question again on every request. `preload="none"`: a page that shows ten previews
// fetches no sound.
//
// Once the feed no longer names the episode, the frame on the other site says so in one sentence,
// without a title: the same answer as for an episode that never was. It may be framed as well, or
// the visitor would see the browser's own error there.
//
// Rejected: a list of platforms in `frame-ancestors` (never complete, and the file is public to all
// of them), the play grant of `play.ts` (an episode outside the feed would play elsewhere), and the
// site's own theme (a second page to keep in step with it, inside a page that has another).
import { createHash } from 'node:crypto';
import { contentPath, episodeEmbed, isUuid, type TenantRef } from '@mycel/core';
import { ui } from '../../../../i18n/index.js';
import { durationMinutes, isoDuration } from '../../../blocks/recording.js';
import { escape } from '../../../blocks/rich-text.js';
import { podcastCoverPath, podcastFilePath } from '../../../public/podcast-path.js';
import { NO_STORE, REVALIDATE } from '../../http/http-cache.js';
import { visitor, type PodcastFileDeps } from './files.js';

export interface EmbedSite {
  /** A path under the site, with its base. */
  path: (path: string) => string;
  defaultLocale: string;
}

const headers = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy':
    "default-src 'none'; style-src 'self'; img-src 'self'; media-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors *",
  // A page that isolates itself may only frame what says it may be used elsewhere.
  'cross-origin-resource-policy': 'cross-origin',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex',
};

const page = (locale: string, title: string, body: string) =>
  `<!doctype html><html lang="${escape(locale)}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><link rel="stylesheet" href="/_site/episode-embed.css">
<body><main>${body}</main></body></html>`;

export async function serveEpisodeEmbed(
  deps: Pick<PodcastFileDeps, 'uow'>,
  tenant: Exclude<TenantRef, string>,
  { itemId, locale }: { itemId: string; locale: string },
  site: EmbedSite
): Promise<Response> {
  const t = ui(locale);
  const episode = isUuid(itemId)
    ? await deps.uow.run(visitor(tenant), (ctx) => episodeEmbed(ctx, { itemId, locale }))
    : null;
  if (!episode) {
    const gone = t('episode.unavailable');
    return new Response(page(locale, gone, `<p>${escape(gone)}</p>`), {
      status: 404,
      headers: { ...headers, 'cache-control': NO_STORE },
    });
  }
  const { slug, title, seconds, show } = episode;
  const article = site.path(contentPath({ type: 'article', slug }, locale, site.defaultLocale));
  const cover = show.cover
    ? `<img src="${escape(site.path(podcastCoverPath(show.slug, show.cover)))}" alt="" width="96" height="96">`
    : '';
  const length = seconds
    ? ` · <time datetime="${isoDuration(seconds)}">${escape(
        t('block.meta.duration').replace('{minutes}', String(durationMinutes(seconds)))
      )}</time>`
    : '';
  const html = page(
    locale,
    title,
    `<header>${cover}<div><p>${escape(show.title)}${length}</p>
<h1><a href="${escape(article)}" target="_blank" rel="noopener">${escape(title)}</a></h1></div></header>
<audio controls preload="none" aria-label="${escape(title)}" src="${escape(site.path(podcastFilePath(itemId, locale, 'episode.mp3')))}"></audio>`
  );
  return new Response(html, {
    headers: {
      ...headers,
      'cache-control': REVALIDATE,
      etag: `"${createHash('sha256').update(html).digest('base64url')}"`,
    },
  });
}

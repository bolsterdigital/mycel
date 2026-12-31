// Playing an episode's own MP3 on its article (ADR 046 rule 7), as functions over the ports:
//
//   POST /_podcast/<article>/<locale>/play                       the visitor's play action
//   GET  /_podcast/<article>/<locale>/play?file=…&exp=…&sig=…    the sound it granted
//
// The article carries only the form of the first. With JavaScript the page posts `renew=1` and puts
// the granted address in an `<audio>` of its own (`/_site/episode-audio.js`); without, the form
// opens the small player page below. The granted address is checked by core on every request, a
// HEAD and a range alike, before a byte is read (`grantedEpisodeAudio`), and answers and refusals
// are `private, no-store`, so no cache holds a file after its article is withdrawn.
//
// Both take the reader of the request, if there is one (`readerOfRequest`): an episode for
// supporters plays for a signed-in reader with access, and its address only in that session (ADR
// 048 rule 12). The browser sends the cookie with its own `<audio>`, which asks the same origin.
//
// Rejected: the address in the article's HTML (a cached page would carry a grant), and the feed's
// `episode.mp3` as the source (it closes when the podcast is switched off, and the article stays).
import {
  contentPath,
  grantEpisodeAudio,
  grantedEpisodeAudio,
  isUuid,
  type EpisodeAudioGrant,
  type Principal,
  type TenantRef,
} from '@mycel/core';
import { escape } from '../../../blocks/rich-text.js';
import { ui } from '../../../../i18n/index.js';
import { PRIVATE_NO_STORE } from '../../http/http-cache.js';
import { send, visitor, type PodcastFileDeps } from './files.js';

type Tenant = Exclude<TenantRef, string>;

const hidden = {
  'cache-control': PRIVATE_NO_STORE,
  'x-robots-tag': 'noindex',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

/** The granted address, relative to the play action itself. */
const granted = ({ file, expires, signature }: EpisodeAudioGrant) =>
  '?' + new URLSearchParams({ file, exp: String(expires), sig: signature });

export async function serveGrantedAudio(
  deps: PodcastFileDeps,
  tenant: Tenant,
  params: { itemId: string; locale: string },
  request: Request,
  /** The signed-in reader of the request; null for a visitor. */
  reader: Principal | null
): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const [file, signature] = [query.get('file'), query.get('sig')];
  const exp = Number(query.get('exp'));
  const { itemId, locale } = params;
  const found =
    file && signature && signature.length <= 1024 && isUuid(file) && isUuid(itemId)
      ? await deps.uow.run(reader ?? visitor(tenant), (ctx) =>
          grantedEpisodeAudio(ctx, { itemId, locale }, { file, exp, signature })
        )
      : null;
  return send(deps, found, 'audio/mpeg', request, tenant.id, true, 'granted');
}

/** What the player page needs of the site it stands on. */
export interface PlayPage {
  /** The article's own path under the site, to go back to. */
  back: (path: string) => string;
  defaultLocale: string;
}

export async function grantAudioPlay(
  deps: PodcastFileDeps,
  tenant: Tenant,
  params: { itemId: string; locale: string },
  request: Request,
  page: PlayPage,
  reader: Principal | null
): Promise<Response> {
  const { itemId, locale } = params;
  const data = await request.formData();
  const grant = isUuid(itemId)
    ? await deps.uow.run(reader ?? visitor(tenant), (ctx) =>
        grantEpisodeAudio(ctx, { itemId, locale })
      )
    : null;
  const status = grant ? 200 : 404;
  if (data.get('renew') === '1')
    return Response.json(
      grant && {
        src: granted(grant),
        seconds: grant.seconds,
        lifetime: grant.expires - grant.issued,
      },
      { status, headers: hidden }
    );
  const t = ui(locale);
  const title = grant?.title || t('episode.unavailable');
  const slug = grant && (await articleSlug(deps, tenant, itemId));
  const back = slug
    ? `<a href="${escape(page.back(contentPath({ type: 'article', slug }, locale, page.defaultLocale)))}">${escape(t('episode.back'))}</a>`
    : '';
  const player = grant
    ? `<audio controls autoplay preload="auto" aria-label="${escape(title)}" src="${escape(granted(grant))}"></audio>`
    : `<p>${escape(t('episode.unavailable'))}</p>`;
  const html = `<!doctype html><html lang="${escape(locale)}"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escape(title)}</title><link rel="stylesheet" href="/_site/native-video.css">
    <body><main><h1>${escape(title)}</h1>
    ${player}${back}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      ...hidden,
      // The page's own `<audio>` asks the granted address with a same-site referrer or none.
      'referrer-policy': 'same-origin',
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'self'; script-src 'none'; style-src 'self'; media-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'`,
    },
  });
}

const articleSlug = (deps: PodcastFileDeps, tenant: Tenant, itemId: string) =>
  deps.uow.run(visitor(tenant), async (ctx) => (await ctx.content.get(itemId))?.slug ?? null);

// The signup form by which a section or a podcast is followed by mail, on that page itself: an
// ordinary form block, so spam defence, consent text and double opt-in are the form's own. It posts
// to the page it stands on through the shared public form post, and the page thanks in its place
// (`?followed`), all `no-store` because the form carries a timing token.
// Rejected: a thank-you page of its own, a second address that says what the form's own thank-you
// text already says.
import { redirect, type RequestEvent } from '@sveltejs/kit';
import { resolveDocument, type ResolveSource } from '../../../blocks/resolve.js';
import { NO_STORE, PUBLIC_CACHE } from '../../http/http-cache.js';
import { sitePath, type Site } from '../../site.js';
import { hasForm } from '../has-form.js';
import { refusedPost, submitPublicForm, thanked } from './form-submit.js';
import { recover, takeRecovery } from './recovery.js';

/** The form as a block model; null while following is off or the form can no longer be used. */
export async function followForm(
  source: ResolveSource,
  followed: { title: string; follow: { formId: string } | null },
  { site, locale, timeZone }: { site: Site; locale: string; timeZone: string }
) {
  if (!followed.follow) return null;
  const { formId } = followed.follow;
  const model = await resolveDocument(
    source,
    {
      locale,
      title: followed.title,
      blocks: [
        {
          id: 'follow-by-mail',
          type: 'form',
          version: 1,
          props: { formId, variant: 'card', width: 'content' },
        },
      ],
    },
    { base: sitePath(site, ''), fallbackLocale: site.tenant.defaultLocale, timeZone }
  );
  return hasForm(model) ? model : null;
}

/** What the page adds to its view for this visit, with the headers that go with it. */
export function followVisit<V extends { follow: unknown; announcement: unknown }>(
  site: Site,
  {
    url,
    cookies,
    request,
    setHeaders,
  }: Pick<RequestEvent, 'url' | 'cookies' | 'request' | 'setHeaders'>,
  { view, etag }: { view: V; etag: string | null }
) {
  const followed = Boolean(view.follow) && url.searchParams.has('followed');
  const recovery = request.method === 'GET' ? takeRecovery(site.tenant.id, url, cookies) : null;
  setHeaders(
    recovery
      ? { 'cache-control': 'private, no-store' }
      : followed
        ? { 'cache-control': NO_STORE, 'x-robots-tag': 'noindex' }
        : etag
          ? { etag, 'cache-control': PUBLIC_CACHE }
          : { 'cache-control': NO_STORE }
  );
  // A thank-you asks for nothing else (ADR 045 rule 7).
  return { ...view, announcement: followed ? null : view.announcement, followed, recovery };
}

/**
 * The post of that form; `here` is the page's own path within the site, `keep` what its address
 * holds on to when it thanks.
 */
export async function followPost(
  site: Site,
  locale: string,
  here: string,
  {
    request,
    getClientAddress,
    cookies,
    url,
  }: Pick<RequestEvent, 'request' | 'getClientAddress' | 'cookies' | 'url'>,
  keep = ''
) {
  const data = await request.formData();
  const clientAddress = getClientAddress();
  const submitted = await submitPublicForm({ site, locale, data, here, clientAddress });
  if ('failure' in submitted) return submitted.failure;
  if (thanked(submitted.result)) redirect(303, `${sitePath(site, here)}?followed${keep}`);
  const failure = refusedPost(submitted, data, locale);
  if (failure.status === 400) recover(site.tenant.id, url, cookies, failure.data);
  return failure;
}

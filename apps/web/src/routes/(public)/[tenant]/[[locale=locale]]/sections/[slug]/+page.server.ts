// An archive is the same public HTML for all visitors. Its locale and offset come from the URL.
// A section that can be followed by mail (MY-318) shows its signup form, which posts here: the
// shared public form post (`public/forms/form-submit.ts`), and a thank-you on the same page (`?followed`), all
// `no-store` because the form carries a timing token. Rejected: a thank-you page of its own per
// section, a second address that says what the form's own thank-you text already says.
import { redirect } from '@sveltejs/kit';
import { Slug } from '@mycel/core';
import { localeOf } from '#lib/server/public/content-route.js';
import { recover, takeRecovery } from '#lib/server/public/forms/recovery.js';
import { refusedPost, submitPublicForm, thanked } from '#lib/server/public/forms/form-submit.js';
import { loadSectionPage, SECTION_PAGE_SIZE } from '#lib/server/public/section-page.js';
import { sectionPath } from '#lib/public/section-path.js';
import { requireSite, sitePath, type Site } from '#lib/server/site.js';
import { refuse } from '#lib/server/http/refuse.js';
import { NO_STORE, PUBLIC_CACHE } from '#lib/server/http/http-cache.js';
import type { Actions, PageServerLoad } from './$types';

function target(locals: App.Locals, params: { locale?: string; slug: string }) {
  const site: Site = requireSite(locals);
  const locale = localeOf(params.locale, site.tenant);
  if (!locale || !Slug.safeParse(params.slug).success) refuse(404);
  return { site, locale };
}

export const load: PageServerLoad = async ({
  locals,
  params,
  url,
  setHeaders,
  cookies,
  request,
}) => {
  const { site, locale } = target(locals, params);
  const offsetText = url.searchParams.get('offset') ?? '0';
  if (!/^\d{1,7}$/.test(offsetText)) refuse(404);
  const offset = Number(offsetText);
  if (offset > 100_000 || offset % SECTION_PAGE_SIZE !== 0) refuse(404);
  const { view, etag } = await loadSectionPage(site, params.slug, locale, offset, {
    referrer: request.headers.get('referer'),
    url,
  });
  locals.lang = locale;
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
};

export const actions: Actions = {
  default: async ({ locals, params, request, getClientAddress, cookies, url }) => {
    const { site, locale } = target(locals, params);
    const data = await request.formData();
    const here = sectionPath(params.slug, locale, site.tenant.defaultLocale);
    const submitted = await submitPublicForm({
      site,
      locale,
      data,
      here,
      clientAddress: getClientAddress(),
    });
    if ('failure' in submitted) return submitted.failure;
    if (thanked(submitted.result)) redirect(303, `${sitePath(site, here)}?followed`);
    const failure = refusedPost(submitted, data, locale);
    if (failure.status === 400) recover(site.tenant.id, url, cookies, failure.data);
    return failure;
  },
};

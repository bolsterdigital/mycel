// The signup form inside the site's paywall message (ADR 050 rule 8). GET gives the token, the
// proof-of-work challenge and the version the form in a cached article cannot carry; the script
// asks for them when someone goes into the form. POST takes the signup and answers in JSON, so the
// article stays where it is. Only for the form the message names, and with everything a form page
// has: honeypot, token, proof, the limits per client and per address, and double opt-in, all in
// `form.submit`. `wait` is the time the script holds an early submit back: a token younger than that
// makes the core treat a person as a bot, and thank them for a signup it did not take.
// Rejected: posting to the article itself, whose answer is a whole page.

import { json } from '@sveltejs/kit';
import { anonymousPrincipal, isUuid, useCases } from '@mycel/core';
import { localeOf, plainSitePath } from '#lib/server/public/content-route.js';
import { refusedPost, submitPublicForm, thanked } from '#lib/server/public/forms/form-submit.js';
import { siteNewsletter } from '#lib/server/public/paywall/offers.js';
import { NO_STORE } from '#lib/server/http/http-cache.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite, siteTenant } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': NO_STORE, 'x-robots-tag': 'noindex' };

async function target(locals: App.Locals, params: { locale?: string; id: string }) {
  const site = requireSite(locals);
  const locale = localeOf(params.locale, site.tenant);
  if (!locale || !isUuid(params.id)) refuse(404);
  const form = await siteNewsletter(site);
  if (form?.id !== params.id) refuse(404);
  return { site, locale, form };
}

export const GET: RequestHandler = async ({ locals, params }) => {
  const { site, form } = await target(locals, params);
  const { startedToken, proof, version } = await runtime().invoker.run(
    useCases.getForm,
    anonymousPrincipal(siteTenant(site), ['forms:read']),
    { id: form.id }
  );
  return json({ startedToken, proof, version, wait: form.minFillSeconds * 1000 }, { headers });
};

export const POST: RequestHandler = async ({ locals, params, request, getClientAddress }) => {
  const { site, locale, form } = await target(locals, params);
  const data = await request.formData();
  data.set('formId', form.id);
  const page = data.get('_page');
  const submitted = await submitPublicForm({
    site,
    locale,
    data,
    here: plainSitePath(typeof page === 'string' ? page : null) ?? '/',
    clientAddress: getClientAddress(),
  });
  const refused =
    'failure' in submitted
      ? submitted.failure
      : thanked(submitted.result)
        ? null
        : refusedPost(submitted, data, locale);
  if (!refused) return json({ thanks: true }, { headers });
  const { errors, message } = refused.data;
  return json({ thanks: false, errors, message }, { status: refused.status, headers });
};

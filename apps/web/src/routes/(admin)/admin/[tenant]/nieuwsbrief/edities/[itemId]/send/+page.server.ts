// A confirmation pins the revision shown to the sender. The registry checks it again under
// the item lock, then publishes (if requested) and stores the mail in the same transaction.
import { can, useCases } from '@mycel/core';
import { fail, redirect } from '@sveltejs/kit';
import { adminTimeZone, requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { instant } from '#lib/server/content/content-admin-publication.js';
import { text } from '#lib/server/admin/admin-actions.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { overviewOf, readEdition } from '#lib/server/mail/edition-overview.js';
import { emailSite, refusalOutcome, NEWSLETTER_OUTCOMES } from '#lib/server/mail/newsletter.js';
import { SENDING_REFUSED } from '#lib/server/mail/sender.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, params, url }) => {
  const { tenant, locale, contentLocale } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'mailing:send') || !can(principal, 'content:publish')) refuse(403);
  const { doc } = await readEdition(principal, params.itemId);
  const asked = url.searchParams.get('locale') ?? contentLocale;
  const work = doc.locales.includes(asked) ? asked : doc.defaultLocale;
  const overview = await overviewOf(principal, tenant, params.itemId, work, locale);
  const choices = [];
  const site = await emailSite(principal, tenant);
  for (const language of doc.locales) {
    try {
      const mail = await runtime().invoker.run(useCases.getEdition, principal, {
        itemId: params.itemId,
        locale: language,
        site,
      });
      choices.push({ locale: language, subject: mail.subject });
    } catch (error) {
      refusalOf(error);
    }
  }
  return {
    ...overview,
    choices,
    blocked: overview.siteRefusal && SENDING_REFUSED[overview.siteRefusal],
    scheduleZone: (await adminTimeZone(locals)).site,
  };
};

/** What the sender chose, for the form a refusal shows again. */
const chosen = (data: FormData) => ({
  date: text(data, 'date'),
  time: text(data, 'time'),
  locales: data.getAll('locales').map(String),
});

export const actions: Actions = {
  schedule: async ({ locals, url, params, request }) => {
    const { tenant, principal } = await requireTenantPrincipal(locals, url, params.tenant);
    await readEdition(principal, params.itemId);
    const data = await request.formData();
    const work = text(data, 'locale');
    const { date, time, locales } = chosen(data);
    try {
      await runtime().invoker.run(useCases.scheduleEdition, principal, {
        itemId: params.itemId,
        locales,
        at: instant(`${date}T${time}`, (await adminTimeZone(locals)).site),
        site: await emailSite(principal, tenant),
      });
    } catch (error) {
      const copy = NEWSLETTER_OUTCOMES[refusalOutcome(refusalOf(error))];
      return fail(409, { copy, date, time, locales });
    }
    redirect(
      303,
      `/admin/${tenant.slug}/nieuwsbrief/edities/${params.itemId}?${new URLSearchParams({ locale: work })}`
    );
  },
  send: async ({ locals, url, params, request }) => {
    const { tenant, principal } = await requireTenantPrincipal(locals, url, params.tenant);
    await readEdition(principal, params.itemId);
    const data = await request.formData();
    const work = text(data, 'locale');
    const { date, time, locales } = chosen(data);
    // A mail cannot be recalled: a moment in the form means the sender may have meant to plan.
    if (date || time)
      return fail(409, {
        copy: 'admin.newsletter.schedule.momentGiven' as const,
        date,
        time,
        locales,
      });
    try {
      await runtime().invoker.run(useCases.sendEdition, principal, {
        itemId: params.itemId,
        locales,
        expectedRevisionId: text(data, 'revisionId'),
        site: await emailSite(principal, tenant),
      });
    } catch (error) {
      const copy = NEWSLETTER_OUTCOMES[refusalOutcome(refusalOf(error))];
      return fail(409, { copy, date, time, locales });
    }
    redirect(
      303,
      `/admin/${tenant.slug}/nieuwsbrief/edities/${params.itemId}?${new URLSearchParams({ locale: work, newsletter: 'sent' })}`
    );
  },
};

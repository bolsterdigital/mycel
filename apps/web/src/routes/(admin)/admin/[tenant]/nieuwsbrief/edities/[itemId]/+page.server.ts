// The overview's independent forms save on their own base revision. The mail preview stays
// on the existing sandboxed route and sending has its own confirmation page.
import { fail, redirect } from '@sveltejs/kit';
import { slugFromTitle, useCases, type ContentDocumentInput } from '@mycel/core';
import { failureOf, fields, text } from '#lib/server/admin/admin-actions.js';
import { adminTimeZone, requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { emailFramePath } from '#lib/server/mail/email-preview.js';
import { emailSite, refusalOutcome, NEWSLETTER_OUTCOMES } from '#lib/server/mail/newsletter.js';
import { localizedEdit, overviewOf, readEdition } from '#lib/server/mail/edition-overview.js';
import { runtime } from '#lib/server/runtime.js';
import { ui } from '../../../../../../../i18n/index.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, params, url }) => {
  const { tenant, contentLocale, locale } = await parent();
  const { doc } = await readEdition(locals.principal!, params.itemId);
  const asked = url.searchParams.get('locale') ?? contentLocale;
  const work = doc.locales.includes(asked) ? asked : doc.defaultLocale;
  const overview = await overviewOf(locals.principal!, tenant, params.itemId, work, locale);
  return {
    ...overview,
    scheduleZone: (await adminTimeZone(locals)).site,
    frame: emailFramePath(
      tenant.slug,
      params.itemId,
      overview.last?.locales.find((l) => l.locale === work)?.locale ??
        overview.last?.locales[0]?.locale ??
        work,
      overview.last?.id ?? null
    ),
    phone: url.searchParams.get('preview') === 'phone',
  };
};

const panelNames = ['recipients', 'subject', 'intro', 'web'] as const;
type Panel = (typeof panelNames)[number];

export const actions: Actions = {
  save: async ({ locals, url, params, request }) => {
    const { tenant, principal } = await requireTenantPrincipal(locals, url, params.tenant);
    const posted = await request.formData();
    const panel = text(posted, 'panel') as Panel;
    const work = text(posted, 'locale');
    if (!panelNames.includes(panel)) refuse(400);
    const invoker = runtime().invoker;
    const { item, doc, revision } = await readEdition(
      principal,
      params.itemId,
      text(posted, 'baseRevisionId')
    );
    if (!doc.locales.includes(work)) refuse(400);
    const sent =
      (await invoker.run(useCases.listEditions, principal, { itemId: item.id })).editions.length >
      0;
    if (sent && panel !== 'web' && panel !== 'intro')
      return fail(409, {
        panel,
        posted: fields(posted),
        error: 'admin.newsletter.overview.alreadySent' as const,
      });
    const delivery = doc.delivery;
    const email = delivery.email ?? { listId: '', subject: {} };
    let next: ContentDocumentInput = doc;
    let slug: string | null = null;
    switch (panel) {
      case 'recipients':
        next = {
          ...doc,
          delivery: { ...delivery, email: { ...email, listId: text(posted, 'list') } },
        };
        break;
      case 'subject': {
        const subject = localizedEdit(email.subject, work, text(posted, 'subject').trim());
        const preheader = localizedEdit(email.preheader, work, text(posted, 'preheader').trim());
        const follows =
          doc.title[work] === email.subject[work] ||
          doc.title[work] === ui(work)('admin.content.untitled');
        const title =
          follows && subject[work] ? { ...doc.title, [work]: subject[work] } : doc.title;
        if (
          work === doc.defaultLocale &&
          item.slug === slugFromTitle(doc.title[work] ?? '') &&
          title[work] !== doc.title[work]
        )
          slug = slugFromTitle(title[work] ?? '');
        next = {
          ...doc,
          title,
          delivery: {
            ...delivery,
            email: {
              ...email,
              subject,
              preheader: Object.keys(preheader).length ? preheader : undefined,
            },
          },
        };
        break;
      }
      case 'intro': {
        const lead = localizedEdit(doc.lead, work, text(posted, 'lead').trim());
        next = { ...doc, lead: Object.keys(lead).length ? lead : undefined };
        break;
      }
      case 'web': {
        const title = localizedEdit(doc.title, work, text(posted, 'title').trim());
        const asked = text(posted, 'slug').trim();
        if (asked && asked !== text(posted, 'baseSlug')) slug = asked;
        else if (
          work === doc.defaultLocale &&
          asked === slugFromTitle(doc.title[work] ?? '') &&
          title[work] !== doc.title[work]
        )
          slug = slugFromTitle(title[work] ?? '');
        next = {
          ...doc,
          title,
          delivery: { ...delivery, web: sent ? delivery.web : text(posted, 'web') === 'true' },
        };
        break;
      }
    }
    try {
      const saved = await invoker.run(useCases.updateItem, principal, {
        itemId: item.id,
        baseRevisionId: revision.id,
        document: next,
      });
      const address =
        slug && slug !== item.slug
          ? await invoker.run(useCases.updateSlug, principal, { itemId: item.id, slug })
          : saved.item;
      return { saved: panel, revisionId: saved.revision.id, slug: address.slug };
    } catch (thrown) {
      const error = refusalOf(thrown);
      if (error.issues.some((i) => i.message === 'mailing.edition.scheduled-write'))
        return fail(403, {
          panel,
          posted: fields(posted),
          error: 'admin.newsletter.schedule.write' as const,
        });
      const { status, body } = failureOf(error, panel, {
        conflict: 'admin.content.error.invalid',
        invalid: 'admin.content.error.invalid',
      });
      const conflict = error.issues.find((i) => i.message === 'content.revision.conflict');
      if (conflict) {
        const current = await readEdition(principal, item.id);
        const latest = current.doc;
        const facts = {
          recipients: latest.delivery.email?.listId ?? '',
          subject: [latest.delivery.email?.subject[work], latest.delivery.email?.preheader?.[work]]
            .filter(Boolean)
            .join(' · '),
          intro: latest.lead?.[work] ?? '',
          web: [latest.title[work], current.item.slug].filter(Boolean).join(' · '),
        };
        return fail(status, {
          panel,
          posted: fields(posted),
          error: 'admin.newsletter.overview.conflict' as const,
          latestRevisionId: current.revision.id,
          current: facts[panel],
        });
      }
      return fail(status, { panel, posted: fields(posted), error: body.error });
    }
  },
  test: async ({ locals, url, params, request }) => {
    const { tenant, principal } = await requireTenantPrincipal(locals, url, params.tenant);
    const work = text(await request.formData(), 'locale');
    await readEdition(principal, params.itemId);
    try {
      await runtime().invoker.run(useCases.testEdition, principal, {
        itemId: params.itemId,
        locale: work,
        site: await emailSite(principal, tenant),
      });
      return { tested: true };
    } catch (error) {
      return fail(400, { copy: NEWSLETTER_OUTCOMES[refusalOutcome(refusalOf(error))] });
    }
  },
  unschedule: async ({ locals, url, params }) => {
    const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
    try {
      await runtime().invoker.run(useCases.unscheduleEdition, principal, { itemId: params.itemId });
      return { withdrawn: true };
    } catch (error) {
      return fail(409, { copy: NEWSLETTER_OUTCOMES[refusalOutcome(refusalOf(error))] });
    }
  },
  duplicate: async ({ locals, url, params }) => {
    const { tenant, principal } = await requireTenantPrincipal(locals, url, params.tenant);
    await readEdition(principal, params.itemId);
    const { item } = await runtime().invoker.run(useCases.duplicateItem, principal, {
      itemId: params.itemId,
    });
    redirect(303, `/admin/${tenant.slug}/nieuwsbrief/edities/${item.id}`);
  },
};

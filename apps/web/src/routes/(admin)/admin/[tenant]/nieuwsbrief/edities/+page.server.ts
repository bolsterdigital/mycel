// The newsletter list narrows by its stored mail edition, including mail-only sends.
// A published but unsent article stays a draft of the newsletter. New editions are native
// form posts to the same registry as the content editor.
import { randomUUID } from 'node:crypto';
import { can, pickAny, startSlug, useCases, UseCaseError } from '@mycel/core';
import { redirect } from '@sveltejs/kit';
import { act, text, loaded } from '#lib/server/admin/admin-actions.js';
import { adminTimeZone, requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { runtime } from '#lib/server/runtime.js';
import { signupLists } from '#lib/server/mail/newsletter.js';
import { ui } from '../../../../../../i18n/index.js';
import type { Actions, PageServerLoad } from './$types';

const PAGE_SIZE = 25;
const EDITION_VIEWS = ['all', 'draft', 'scheduled', 'sent'] as const;
type View = (typeof EDITION_VIEWS)[number];

export const load: PageServerLoad = async ({ parent, locals, url }) => {
  const { contentLocale: work, locale } = await parent();
  const principal = locals.principal!;
  const { invoker } = runtime();
  const asked = url.searchParams.get('view');
  const view: View = EDITION_VIEWS.includes(asked as View) ? (asked as View) : 'all';
  const offset = Math.max(0, Math.min(Number(url.searchParams.get('offset')) || 0, 100_000));
  const page = await loaded(
    invoker.run(useCases.listItems, principal, {
      type: 'article',
      profile: 'edition',
      locale: work,
      ...(view === 'all'
        ? {}
        : view === 'sent'
          ? { editionSent: true }
          : { editionSent: false, editionScheduled: view === 'scheduled' }),
      limit: PAGE_SIZE,
      ...(offset ? { offset } : {}),
    })
  );
  const editions = await Promise.all(
    page.items.map(async (item) => {
      const { editions: sends, schedule } = await loaded(
        invoker.run(useCases.listEditions, principal, { itemId: item.id })
      );
      const last = sends[0];
      const publication = item.publication.find((p) => p.locale === work);
      return {
        id: item.id,
        title: pickAny(item.title, work, item.defaultLocale) ?? item.slug,
        status: publication?.status ?? 'draft',
        updatedAt: item.updatedAt,
        schedule,
        sent: last
          ? { at: last.sentAt, recipients: last.recipients, delivering: !last.completedAt }
          : null,
      };
    })
  );
  const href = (next: number) =>
    `?${new URLSearchParams({
      ...(view === 'all' ? {} : { view }),
      ...(next ? { offset: String(next) } : {}),
    })}`;
  const previous = (
    await loaded(
      invoker.run(useCases.listItems, principal, { type: 'article', profile: 'edition', limit: 1 })
    )
  ).items[0];
  return {
    editions,
    scheduleZone: (await adminTimeZone(locals)).site,
    previous: previous
      ? {
          id: previous.id,
          title: pickAny(previous.title, work, previous.defaultLocale) ?? previous.slug,
        }
      : null,
    total: page.total,
    view,
    canWrite: can(principal, 'content:write'),
    lists: await signupLists(principal, locale),
    paging: {
      ...(offset ? { previous: href(Math.max(0, offset - PAGE_SIZE)) } : {}),
      ...(offset + PAGE_SIZE < page.total ? { next: href(offset + PAGE_SIZE) } : {}),
    },
  };
};

export const actions: Actions = {
  create: async (event) => {
    const result = await act(
      event,
      'create',
      { conflict: 'admin.content.error.invalid', invalid: 'admin.content.error.invalid' },
      async (principal, form) => {
        const invoker = runtime().invoker;
        const source = text(form, 'source');
        const list = text(form, 'list');
        if (source) {
          const { item } = await invoker.run(useCases.getItem, principal, { itemId: source });
          if (item.profile !== 'edition')
            throw new UseCaseError('invalid_input', 'choose an edition');
          return invoker.run(useCases.duplicateItem, principal, {
            itemId: source,
            ...(list ? { editionListId: list } : {}),
          });
        }
        const { tenant } = await requireTenantPrincipal(
          event.locals,
          event.url,
          event.params.tenant
        );
        return invoker.run(useCases.createItem, principal, {
          slug: startSlug('article', randomUUID()),
          document: {
            type: 'article',
            profile: 'edition',
            title: { [tenant.defaultLocale]: ui(tenant.defaultLocale)('admin.content.untitled') },
            defaultLocale: tenant.defaultLocale,
            locales: tenant.locales,
            blocks: [],
            ...(list ? { delivery: { email: { listId: list, subject: {} } } } : {}),
          },
        });
      }
    );
    if ('status' in result) return result;
    redirect(303, `/admin/${event.params.tenant}/nieuwsbrief/edities/${result.item.id}`);
  },
};

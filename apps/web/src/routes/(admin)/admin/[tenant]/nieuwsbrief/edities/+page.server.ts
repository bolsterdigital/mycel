// Editions (ADR 042 rule 1): the site's articles with the profile `edition`, newest first,
// a page at a time, narrowed by their state in the content locale. Each row says what happened to
// it: when it went out and to how many (`mailing.edition.list`), or that it is a draft. Reading
// needs `content:read`, as for any list of items; "New edition" posts to the content list's own
// create action, which makes the draft and opens it.
// The view "Published" is the publication state, not the sending: until sending an edition also
// publishes it, as the edition overview will, an edition can be on the site and not sent, and
// its row says so.
// Rejected: reading every edition's sends to filter on "sent" (a query per edition on every page,
// for a filter the publication state gives once sending publishes).
import { can, pickAny, useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import type { PageServerLoad } from './$types';

const PAGE_SIZE = 25;
const EDITION_VIEWS = ['all', 'draft', 'published'] as const;
type View = (typeof EDITION_VIEWS)[number];

export const load: PageServerLoad = async ({ parent, locals, url }) => {
  const { contentLocale: work } = await parent();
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
      ...(view === 'all' ? {} : { status: view }),
      limit: PAGE_SIZE,
      ...(offset ? { offset } : {}),
    })
  );
  const editions = await Promise.all(
    page.items.map(async (item) => {
      const { editions: sends } = await loaded(
        invoker.run(useCases.listEditions, principal, { itemId: item.id })
      );
      const last = sends[0];
      const publication = item.publication.find((p) => p.locale === work);
      return {
        id: item.id,
        title: pickAny(item.title, work, item.defaultLocale) ?? item.slug,
        status: publication?.status ?? 'draft',
        updatedAt: item.updatedAt,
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
  return {
    editions,
    total: page.total,
    view,
    canWrite: can(principal, 'content:write'),
    paging: {
      ...(offset ? { previous: href(Math.max(0, offset - PAGE_SIZE)) } : {}),
      ...(offset + PAGE_SIZE < page.total ? { next: href(offset + PAGE_SIZE) } : {}),
    },
  };
};

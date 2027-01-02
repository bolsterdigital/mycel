// From an address of the site to the screen that edits what it shows: the way back of
// `view-links.ts`, for "Edit this page" on the team's bar (ADR 047 rule 11). The address is the one
// a visitor sees, so it is read with the site's own grammar (`public/content-route.ts`), and the
// link is built from the row that was found, never from the address: whatever comes in, what goes
// out is a screen of this site. The screen decides what this member may do there.
// Rejected: a use case of its own (a public path is the web front's grammar, not the domain's).

import { MAX_PAGE_SIZE, can, useCases, type Principal, type TenantInfo } from '@mycel/core';
import { localeOf, parseContentPath } from '../../public/content-route.js';
import { runtime } from '../../runtime.js';

type Tenant = Pick<TenantInfo, 'slug' | 'locales' | 'defaultLocale'>;
type Page = { rows: readonly { id: string; slug: string }[]; next: string | null };

/** The id at `slug` in a list that cannot be asked for one: a page at a time, until it is there. */
async function idOf(
  slug: string,
  list: (at: { after?: string; limit: number }) => Promise<Page>
): Promise<string | null> {
  let after: string | null = null;
  do {
    const { rows, next }: Page = await list({ limit: MAX_PAGE_SIZE, ...(after && { after }) });
    const row = rows.find((r) => r.slug === slug);
    if (row) return row.id;
    after = next;
  } while (after);
  return null;
}

/** The edit screen of what the site shows at `path`, in the language of that address, or null. */
export async function editLink(
  principal: Principal,
  tenant: Tenant,
  path: string
): Promise<string | null> {
  if (!can(principal, 'content:read')) return null;
  const { invoker } = runtime();
  const parts = path.split('/').filter(Boolean);
  const prefix = localeOf(parts[0], tenant) ? parts.shift() : undefined;
  const locale = localeOf(prefix, tenant)!;
  const screen = (place: string, id: string | null | undefined) =>
    id ? `/admin/${tenant.slug}/${place}/${id}?locale=${locale}` : null;

  const [place, slug] = parts;
  if (parts.length === 2 && slug)
    switch (place) {
      case 'sections':
        return screen(
          place,
          await idOf(slug, async (at) => {
            const { sections, next } = await invoker.run(useCases.listSections, principal, at);
            return { rows: sections, next };
          })
        );
      case 'podcasts':
        return screen(
          place,
          await idOf(slug, async (at) => {
            const { podcasts, next } = await invoker.run(useCases.listPodcasts, principal, at);
            return { rows: podcasts, next };
          })
        );
      case 'people':
        return screen(
          place,
          await idOf(slug, async (at) => {
            const { people, next } = await invoker.run(useCases.listPeople, principal, at);
            return { rows: people, next };
          })
        );
    }

  const route = parseContentPath(parts.join('/'));
  if (!route) return null;
  const { items } = await invoker.run(useCases.listItems, principal, {
    type: route.type,
    slug: route.slug,
    limit: 1,
  });
  return screen('content', items[0]?.id);
}

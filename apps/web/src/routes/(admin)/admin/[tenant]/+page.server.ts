// The dashboard (#66 PR 1, decision Jaap 2026-10-29): the tenant home shows its widgets before
// their data. "Usage and limits" is the usage the tenant home already showed; the use case is
// for site administrators, so another member sees that widget empty, like the rest. "Recently
// edited" and "Scheduled" ask `content.item.list`, the query of the content list, in
// the content locale, for anyone who may read content. Members, keys and domains moved verbatim
// to `leden` and `domeinen`.
// The list has no order on a scheduled moment, so the soonest five come from the 50 last saved;
// a site with more planned than that sees five of them, still all planned.
// "Sign-ups" (MY-259 PR 1) asks `supporter.activity.get` in the operator's time zone, for
// anyone who may read supporters; without that right the widget stays an empty contour.
// "Gifts" (PR 2) asks `donation.summary.get` in the same zone, only where the site takes gifts and
// the operator may read them; it has no contour, since without either there is nothing to show.
// "Visits" reads `analytics.settings.get`, a site administrator's read, so the widget is filled
// for them and stays a contour for everyone else.
// "View the site" beside the site's name opens the front page; a closed site has that link in the
// line above every screen already (`+layout.svelte`), so it is not repeated here.
// "First steps" stands above them on a site that came filled with examples; a member puts
// it away for themselves, and the answer to that offers to bring it back.
// Rejected: a dashboard use case now (nothing to aggregate that the list cannot answer).
import { can, entitled, pickAny, useCases, type ContentItem } from '@mycel/core';
import { act, type ActionEvent } from '#lib/server/admin/admin-actions.js';
import { dashboardSteps } from '#lib/server/admin/dashboard/first-steps.js';
import { frontPageLink } from '#lib/server/content/address/view-links.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals }) => {
  const {
    tenant,
    capabilities,
    contentLocale: work,
    timeZone,
    viewClosedSite,
    locale,
  } = await parent();
  const { invoker } = runtime();
  const principal = locals.principal!;
  const row = (i: ContentItem) => ({
    id: i.id,
    title: pickAny(i.title, work, i.defaultLocale) ?? '',
    updated: i.updatedAt,
    scheduledFor: i.publication.find((p) => p.locale === work)?.scheduledFor ?? null,
  });
  const content = can(principal, 'content:read')
    ? {
        recent: (
          await invoker.run(useCases.listItems, principal, { sort: 'updated', limit: 5 })
        ).items.map(row),
        scheduled: (
          await invoker.run(useCases.listItems, principal, {
            locale: work,
            status: 'scheduled',
            sort: 'updated',
            limit: 50,
          })
        ).items
          .map(row)
          .sort((a, b) => (a.scheduledFor ?? '').localeCompare(b.scheduledFor ?? ''))
          .slice(0, 5),
      }
    : null;
  const usage = capabilities.includes('tenant:admin')
    ? await runtime().invoker.run(useCases.getUsage, locals.principal!, {})
    : null;
  const activity = can(principal, 'supporters:read')
    ? await invoker.run(useCases.getSupporterActivity, principal, { timeZone })
    : null;
  const gifts =
    can(principal, 'donations:read') && entitled(principal, 'donations.enabled')
      ? await invoker.run(useCases.getDonationSummary, principal, { timeZone })
      : null;
  const visits = capabilities.includes('tenant:admin')
    ? await invoker.run(useCases.getAnalyticsSettings, principal, {})
    : null;
  const siteHref = viewClosedSite ? null : await frontPageLink(principal, tenant, work);
  const firstSteps = await dashboardSteps(principal, tenant, {
    locale,
    work,
    pass: viewClosedSite,
    front: siteHref,
  });
  return { siteHref, usage, content, activity, gifts, visits, firstSteps };
};

const putAway = (hidden: boolean) => (event: ActionEvent) =>
  act(event, 'steps', { conflict: 'admin.error.invalid' }, async (principal) => {
    await runtime().invoker.run(useCases.updateFirstSteps, principal, { hidden });
    return { action: 'steps', hidden };
  });

export const actions: Actions = { hideSteps: putAway(true), showSteps: putAway(false) };

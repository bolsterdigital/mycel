// /admin/[tenant]/*: no session redirects to login, no membership is a 403, otherwise
// `locals.principal` is the operator's principal for this tenant (one membership query). The
// admin's time zone and the operator's date display reach every page from here (#88), and so
// does the content locale every list and edit screen follows (#66 PR 4).
// What asks for attention is read here once per page load, through `attention.list`:
// the bell's count, the dot on Manage, the notifications page and the dashboard card all come
// from that one read, so they cannot disagree. A member without `content:read` has no list (the
// use case would refuse) and sees no count. A failing read leaves the admin usable: the bell
// shows no count, the notifications page says the list could not be read, and the error is
// captured as any other.
// Whether the site is open is read here too, for the line that says on every screen that it is not.
// Every link to the site goes past its view pass, open or not: the pass is what shows the team's bar
// there (ADR 047 rule 11). What the head of the menu is comes from the installation, not from the
// site.
// Rejected: `attention.summary.get` here plus `attention.list` on the two pages that list (two
// reads of the same sources on those pages, for a list of at most a few hundred short rows).
import {
  DEFAULT_OPERATOR_PREFERENCES,
  SITE_PASS_PATH,
  can,
  heldCapabilities,
  siteIsOpen,
  useCases,
} from '@mycel/core';
import { adminTimeZone, requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { frontPageLink, throughPass } from '#lib/server/content/address/view-links.js';
import { contentLocale } from '#lib/server/content/content-locale.js';
import { runtime } from '#lib/server/runtime.js';
import { adminSiteUrls } from '#lib/server/site.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url, params, cookies }) => {
  const { tenant, principal, session } = await requireTenantPrincipal(locals, url, params.tenant);
  const attention = can(principal, 'content:read')
    ? await runtime()
        .invoker.run(useCases.listAttention, principal, {})
        .catch((e: unknown) => {
          runtime().errors.capture(e);
          return 'unknown' as const;
        })
    : null;
  const closed = !siteIsOpen(await runtime().identity.tenantAccess(tenant.id));
  const work = contentLocale(cookies, tenant);
  const sitePass = (await adminSiteUrls(principal, tenant.slug))(SITE_PASS_PATH);
  const front = closed ? null : await frontPageLink(principal, tenant, work);
  return {
    /** Only the team sees the site, which every screen says. */
    closed,
    /** The address that arranges the view pass (ADR 047 rule 5), for a link to the site. */
    sitePass,
    /** "View the site" in the bar; null while there is nothing on it to see. */
    viewSite: closed ? sitePass : front && throughPass(front, sitePass),
    tenant: {
      slug: tenant.slug,
      name: tenant.name,
      locales: tenant.locales,
      defaultLocale: tenant.defaultLocale,
    },
    capabilities: heldCapabilities(principal.capabilities),
    account: {
      email: session.email,
      name: session.name,
      hasPicture: !!session.profile?.picture,
    },
    timeZone: (await adminTimeZone(locals)).zone,
    dateFormat: (locals.preferences ?? DEFAULT_OPERATOR_PREFERENCES).dateFormat,
    contentLocale: work,
    attention,
    dreamkitMenu: runtime().config.ADMIN_DREAMKIT_MENU === '1',
  };
};

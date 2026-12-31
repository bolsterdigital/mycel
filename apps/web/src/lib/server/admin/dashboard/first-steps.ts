// The first steps as the dashboard shows them (docs/reference/starter.md § First steps). Core says
// which there are for this member and which are done; here each gets the screen it is done on and,
// where the installation has a manual, the page about it. Null once every one is done, while the
// member has put them away, and for a site that did not come filled.
//
// This read may write: a step that is found done for the first time gets its moment here, through
// the one command for it. That is once per step in the life of a site, and what it keeps follows
// from the site, not from who looks. Rejected: keeping it by a post after the page is shown, which
// needs JavaScript or a button nobody would press; and doing it in the query, which may not write.

import { active, can, useCases, type FirstStep, type Principal } from '@mycel/core';
import { itemLinks } from '../../content/address/view-links.js';
import { runtime } from '../../runtime.js';

export interface DashboardStep {
  step: FirstStep;
  done: boolean;
  /** The screen it is done on. */
  href: string;
  /** The hoster's manual about it (`ADMIN_MANUAL_URL`). */
  manual: string | null;
}

/** The manual's page about `topic` in the language of the admin; null without a manual. */
export const manualPage = (
  address: string | undefined,
  topic: string,
  locale: string
): string | null => address?.replaceAll('{locale}', locale).replaceAll('{topic}', topic) ?? null;

export async function dashboardSteps(
  principal: Principal,
  tenant: { slug: string; defaultLocale: string },
  from: {
    /** The language of the admin. */
    locale: string;
    /** The content locale lists and editors follow. */
    work: string;
    /** Where "View the site" leads (the layout's `viewSite`). */
    site: string | null;
    /** On a closed site the address that lets a member in (`viewClosedSite`). */
    pass: string | null;
  }
): Promise<DashboardStep[] | null> {
  // On a suspended site nobody can take a step, and keeping one is refused.
  if (!active(principal) || !can(principal, 'content:read')) return null;
  const { config, invoker } = runtime();
  const { steps } = await invoker.run(useCases.listFirstSteps, principal, {});
  if (steps.some(({ done, doneAt }) => done && !doneAt))
    await invoker.run(useCases.completeFirstSteps, principal, {});
  if (steps.every(({ done }) => done)) return null;

  const base = `/admin/${tenant.slug}`;
  /** The petition as a visitor signs it, or its editor while it is not on the site. */
  const onSite = async (itemId: string) => {
    const { item } = await invoker.run(useCases.getItem, principal, { itemId });
    const address = await itemLinks(principal, tenant, item, from.pass);
    return address(from.work) ?? address(tenant.defaultLocale);
  };
  const petition = steps.find(({ itemId }) => itemId)?.itemId ?? null;
  const editor = petition ? `${base}/content/${petition}` : `${base}/content`;
  const screen: Record<FirstStep, () => string | Promise<string>> = {
    view: () => from.site ?? `${base}/content`,
    branding: () => `${base}/site?section=brand`,
    petition: () => editor,
    signature: async () => (petition && (await onSite(petition))) || editor,
    team: () => `${base}/leden`,
    examples: () => `${base}/content/examples`,
  };
  return Promise.all(
    steps.map(async ({ step, done }) => ({
      step,
      done,
      href: await screen[step](),
      manual: manualPage(config.ADMIN_MANUAL_URL, step, from.locale),
    }))
  );
}

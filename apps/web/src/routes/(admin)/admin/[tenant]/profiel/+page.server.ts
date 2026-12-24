// The operator's profile and preferences inside a site's shell, so the admin navigation stays
// when an operator opens "Profile" from a site (trial 4b-8/9). The same data and save as
// `/admin/voorkeuren` (`lib/server/admin/profile.ts`); "back" is the site's dashboard and a save
// returns here. Rejected: linking from the shell to `/admin/voorkeuren?return=…`, a page without
// the shell, where the operator lost the menu.
//
// Only here, not on `/admin/voorkeuren`: which mails about results this site sends you,
// a choice per site. A member who may not read content gets no such mail and no choice, and a
// suspended site sends none and takes no command, so there the rest of the form still saves.
import {
  active,
  grants,
  ResultMail,
  useCases,
  type Principal,
  type ResultMailSettings,
} from '@mycel/core';
import { redirect } from '@sveltejs/kit';
import { requireSession, requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { profileData, saveProfile } from '#lib/server/admin/profile.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

const choosesMails = (principal: Principal) =>
  grants(principal.capabilities, 'content:read') && active(principal);

export const load: PageServerLoad = async ({ locals, url, params }) => {
  const session = requireSession(locals, url);
  const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
  return {
    ...(await profileData(locals, session)),
    resultMails: choosesMails(principal)
      ? await runtime().invoker.run(useCases.getResultMails, principal, {})
      : null,
    back: `/admin/${params.tenant}`,
    saved: url.searchParams.has('saved'),
  };
};

export const actions: Actions = {
  default: async ({ locals, request, url, params }) => {
    const session = requireSession(locals, url);
    const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
    const data = await request.formData();
    const failed = await saveProfile(session, data);
    if (failed) return failed;
    if (choosesMails(principal))
      await runtime().invoker.run(
        useCases.updateResultMails,
        principal,
        Object.fromEntries(
          ResultMail.options.map((mail) => [mail, data.has(`mail-${mail}`)])
        ) as ResultMailSettings
      );
    redirect(303, `/admin/${params.tenant}/profiel?saved=1`);
  },
};

// Every podcast of the site, drafts included; a site has a handful, so there is no paging.
import { can } from '@mycel/core';
import { allPodcasts } from '#lib/server/content/podcast/panel.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals }) => {
  await parent();
  const principal = locals.principal!;
  return { podcasts: await allPodcasts(principal), write: can(principal, 'content:write') };
};

// The newsletter's entrance opens on its editions, the screen a newsletter is worked
// from; `nieuwsbrief` itself has no page of its own. Rejected: a dashboard here (nothing to say
// yet that Editions does not).
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
  redirect(307, `/admin/${params.tenant}/nieuwsbrief/edities`);
};

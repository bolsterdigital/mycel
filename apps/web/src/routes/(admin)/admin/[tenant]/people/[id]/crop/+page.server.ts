// A crop proposal for the portrait on a person's card. A person has no draft: accepting writes the
// profile on the stamp this page read, and the site shows the crop at once, which the page says.
import { portraitSource, useCases } from '@mycel/core';
import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { loaded, text } from '#lib/server/admin/admin-actions.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { cropFailure, cropPage, readSuggestion } from '#lib/server/admin/assist/crop-proposal.js';
import { refusalOf } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

type Params = { tenant: string; id: string };

async function context(event: Pick<RequestEvent<Params>, 'locals' | 'url' | 'params'>) {
  const { tenant, principal } = await requireTenantPrincipal(
    event.locals,
    event.url,
    event.params.tenant
  );
  const personId = event.params.id;
  return {
    invoker: runtime().invoker,
    principal,
    personId,
    edit: `/admin/${tenant.slug}/people/${personId}`,
    belongs: (s: { personId: string | null }) => s.personId === personId,
  };
}

export const load: PageServerLoad = async (event) => {
  const { locale } = await event.parent();
  const c = await context(event);
  const person = await loaded(
    c.invoker.run(useCases.getPerson, c.principal, { personId: c.personId })
  );
  const crop = await cropPage(event, c.invoker, c.principal, {
    source: portraitSource(person),
    open: true,
    now: person.imagePlacement,
    belongs: c.belongs,
    current: (s) => s.blockId === person.imageId,
  });
  return { locale, crop, edit: c.edit, name: person.name, baseUpdatedAt: person.updatedAt };
};

export const actions: Actions = {
  request: async (event) => {
    const c = await context(event);
    try {
      const { suggestionId } = await c.invoker.run(useCases.suggestPortrait, c.principal, {
        personId: c.personId,
      });
      redirect(303, `${c.edit}/crop?suggestion=${suggestionId}`);
    } catch (e) {
      return failed(e);
    }
  },
  accept: async (event) => {
    const c = await context(event);
    const data = await event.request.formData();
    const id = text(data, 'suggestionId');
    await readSuggestion(c.invoker, c.principal, id, c.belongs);
    try {
      await c.invoker.run(useCases.acceptPortrait, c.principal, {
        suggestionId: id,
        baseUpdatedAt: text(data, 'base'),
      });
      redirect(303, `${c.edit}?saved=1`);
    } catch (e) {
      return failed(e);
    }
  },
  dismiss: async (event) => {
    const c = await context(event);
    const id = text(await event.request.formData(), 'suggestionId');
    await readSuggestion(c.invoker, c.principal, id, c.belongs);
    try {
      await c.invoker.run(useCases.dismissSuggestion, c.principal, { suggestionId: id });
      redirect(303, c.edit);
    } catch (e) {
      return failed(e);
    }
  },
};

/** A redirect is thrown too, and `refusalOf` passes it on. */
function failed(e: unknown) {
  const { status, problem } = cropFailure(refusalOf(e));
  return fail(status, { problem });
}

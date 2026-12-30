// A crop proposal for the header or the card image of a page or article. The address names the
// place and the proposal, so the page works by reloading itself, without a script. Accepting
// writes a draft revision, like every other suggestion on an item (ADR 021).
import { FramingPlace, framingSource, useCases } from '@mycel/core';
import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { loaded, text } from '#lib/server/admin/admin-actions.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { cropFailure, cropPage, readSuggestion } from '#lib/server/admin/assist/crop-proposal.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

type Params = { tenant: string; itemId: string };

async function context(event: Pick<RequestEvent<Params>, 'locals' | 'url' | 'params'>) {
  const { tenant, principal } = await requireTenantPrincipal(
    event.locals,
    event.url,
    event.params.tenant
  );
  const place = FramingPlace.safeParse(event.url.searchParams.get('place'));
  if (!place.success) return refuse(404);
  const { itemId } = event.params;
  const edit = `/admin/${tenant.slug}/content/${itemId}`;
  return {
    invoker: runtime().invoker,
    principal,
    place: place.data,
    itemId,
    edit,
    here: `${edit}/assist/crop?place=${place.data}`,
    belongs: (s: { itemId: string | null; blockId: string }) =>
      s.itemId === itemId && s.blockId === place.data,
  };
}

export const load: PageServerLoad = async (event) => {
  const { locale } = await event.parent();
  const c = await context(event);
  const { revision } = await loaded(
    c.invoker.run(useCases.getItem, c.principal, { itemId: c.itemId })
  );
  const doc = revision.document;
  const crop = await cropPage(event, c.invoker, c.principal, {
    source: framingSource(doc, c.place),
    open: doc.access.level === 'public',
    now: doc[`${c.place}Placement`],
    belongs: c.belongs,
    current: (s) => s.baseRevisionId === revision.id,
  });
  return { locale, crop, place: c.place, edit: c.edit, baseRevisionId: revision.id };
};

export const actions: Actions = {
  request: async (event) => {
    const c = await context(event);
    const data = await event.request.formData();
    try {
      const { suggestionId } = await c.invoker.run(useCases.suggestFraming, c.principal, {
        itemId: c.itemId,
        baseRevisionId: text(data, 'base'),
        place: c.place,
      });
      redirect(303, `${c.here}&suggestion=${suggestionId}`);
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
      await c.invoker.run(useCases.acceptSuggestion, c.principal, {
        suggestionId: id,
        baseRevisionId: text(data, 'base'),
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

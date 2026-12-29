// The `arrange` action of the edit screen: one entry of a list the editor arranges with buttons
// (a row of cards, a gallery's photos; `BLOCK_PRESENTATION[type]`) added, removed or moved in what
// the form posted, or photos ticked in the library added to it. The form is shown again with
// nothing saved, as after a restored session (the same notice, with "Discard"). The new order and
// an empty new card are the writer's until Save, and without JavaScript this is how such a list
// changes at all. The form says where it was left (`arranged`), so the screen can land there.
// Rejected: a save per step, which stores half-typed cards and refuses one whose title is not
// typed yet; and an action in the route module, which is at its size ceiling.

import { can, isUuid, type ContentDocument } from '@mycel/core';
import { error, type RequestEvent } from '@sveltejs/kit';
import {
  LIST_MOVES,
  addChosen,
  arrangeRows,
  pickName,
  pickOrderName,
  type Arranged,
  type ListMove,
} from '#lib/editor/block-form.js';
import { text } from '#lib/server/admin/admin-actions.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { langOf, ui } from '../../../i18n/index.js';
import { valuesFromForm, type FormValues } from './content-admin.js';
import { mediaById } from './content-blocks.js';
import { NEW_BLOCK, arrangedList, pendingBlock, type PendingBlock } from './edit-form.js';

type Principal = Awaited<ReturnType<typeof requireTenantPrincipal>>['principal'];
type Tenant = Awaited<ReturnType<typeof requireTenantPrincipal>>['tenant'];

/** What the route gives: its latest revision and the way it shows a form again. */
export interface ArrangeDeps<R> {
  latest(
    principal: Principal,
    itemId: string
  ): Promise<{ revision: { document: ContentDocument } }>;
  show(
    tenant: Tenant,
    principal: Principal,
    itemId: string,
    values: FormValues,
    pending: PendingBlock | null,
    outcome: {
      error: 'admin.content.arranged' | 'admin.content.arranged.photos';
      recovered: true;
      arranged: Arranged;
    }
  ): Promise<{ data: R }>;
}

/**
 * The images ticked in a list's library, as valid ids: in the order they were ticked when the
 * picker's script kept it (an upload counts as a tick), else in the order the library shows them.
 */
export function ticked(data: FormData, list: string): string[] {
  const ids = data.getAll(pickName(list)).filter((id) => typeof id === 'string' && isUuid(id));
  const order = text(data, pickOrderName(list)).split(',');
  const at = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  return (ids as string[]).sort((a, b) => at(a) - at(b));
}

export async function arrange<R>(event: RequestEvent, deps: ArrangeDeps<R>): Promise<R> {
  const { tenant, principal } = await requireTenantPrincipal(
    event.locals,
    event.url,
    event.params['tenant']!
  );
  if (!can(principal, 'content:write'))
    error(403, ui(langOf(event.locals))('admin.error.forbidden'));
  const itemId = event.params['itemId']!;
  const { document } = (await deps.latest(principal, itemId)).revision;
  const data = await event.request.formData();
  let values = valuesFromForm(data);
  const [name = '', step = '', at = ''] = text(data, 'arrange').split('|');
  const list = arrangedList(name, document.blocks, text(data, `${NEW_BLOCK}type`));
  const index = /^\d+$/.test(at) ? Number(at) : -1;
  let left: string[] = [];
  // Anything else names no list or no step, and the form comes back as it was posted.
  if (list?.chosen && step === 'pick') {
    const added = addChosen(values, name, ticked(data, name), list.max);
    values = added.values;
    left = (await mediaById(principal, added.left)).map((image) => image.label);
  } else if (list && index >= 0 && (LIST_MOVES as readonly string[]).includes(step))
    // A photo is added from the library: an empty row would be a photo without a photo.
    if (!list.chosen || step !== 'add')
      values = arrangeRows(values, name, step as ListMove, index, list);
  const pending = pendingBlock(
    text(data, `${NEW_BLOCK}type`),
    text(data, `${NEW_BLOCK}place`),
    text(data, `${NEW_BLOCK}anchor`),
    document.blocks.map((b) => b.id)
  );
  const outcome = {
    error: list?.chosen
      ? ('admin.content.arranged.photos' as const)
      : ('admin.content.arranged' as const),
    recovered: true as const,
    arranged: { list: name, step, at: index, left },
  };
  return (await deps.show(tenant, principal, itemId, values, pending, outcome)).data;
}

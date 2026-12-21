// All stored revisions of a planned edition must be approved by someone who may send.
import { can } from '../principal.js';
import { UseCaseError } from '../errors.js';
import type { TransactionContext } from '../ports.js';
import type { ItemRecord } from '../content/ports.js';

/** Every revision path (including block edits and bulk undo) shares this guard. */
export async function assertEditionWritable(ctx: TransactionContext, item: ItemRecord) {
  if (item.profile !== 'edition' || can(ctx.principal, 'mailing:send')) return;
  const plan = await ctx.mailEditions.schedule(item.id);
  if (plan && !plan.failure)
    throw new UseCaseError(
      'forbidden',
      'a scheduled edition can only be saved by someone with mailing:send',
      [{ path: '', message: 'mailing.edition.scheduled-write' }]
    );
}

// Whether an item is the archive page Mycel made for a newsletter list (ADR 043 rule 2). Nothing of
// the page is said here, so an operator who may not read it learns no more than the page load
// itself answers. Rejected: asking `content.published.get`, which knows published pages only.
import { can, isUuid, readIn, type Principal } from '@mycel/core';
import { runtime } from '../runtime.js';

export const isArchivePage = async (principal: Principal, itemId: string): Promise<boolean> =>
  isUuid(itemId) &&
  can(principal, 'content:read') &&
  (await readIn(
    runtime().uow,
    principal,
    async (ctx) => (await ctx.mailArchives.forPage(itemId)).length > 0
  ));

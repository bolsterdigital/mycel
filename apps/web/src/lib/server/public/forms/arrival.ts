// The forms of a page a visitor can send say how that visitor arrived (docs/reference/analytics.md
// § Arrivals): only the two routes that take a form post wrap their source in this, so a preview,
// a search page or the Markdown of a page asks nothing. A page with a form is never cached
// (`has-form.ts`), so no other visitor gets the class. Rejected: an option of `runtimeSource`,
// which every caller without a visitor would have to leave out.

import {
  arrivalOfVisit,
  arrivalText,
  readIn,
  type Principal,
  type UnitOfWork,
  type Visit,
} from '@mycel/core';
import type { ResolveSource } from '../../../blocks/resolve.js';

export function withArrival(
  source: ResolveSource,
  deps: { uow: UnitOfWork; reader: Principal; visit: Visit }
): ResolveSource {
  // Read when the first form is, and once for the page.
  let arrived: Promise<string | null> | undefined;
  const arrival = () =>
    (arrived ??= readIn(deps.uow, deps.reader, async (ctx) => {
      const found = await arrivalOfVisit(ctx, deps.visit);
      return found && arrivalText(found);
    }));
  return {
    ...source,
    async form(id) {
      const found = await source.form(id);
      return found && { ...found, arrival: await arrival() };
    },
  };
}

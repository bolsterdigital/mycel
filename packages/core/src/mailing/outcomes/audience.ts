// Who a bulk mail may go to, asked per person: the page a newsletter works through asks the same
// of the database (`SupporterRepository.members`).

import { isTombstone } from '../../supporters/erasure.js';
import type { SupporterProjection } from '../../supporters/model.js';

/** A confirmed member of `list` whose address takes mail and who did not report it. */
export const receivesBulk = (supporter: SupporterProjection, list: string): boolean =>
  !isTombstone(supporter.email) && supporter.lists.includes(list) && !supporter.mailBlock;

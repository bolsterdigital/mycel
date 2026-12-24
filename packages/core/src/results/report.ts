// What the hourly job `results.mails` runs per site: every result mail there is, in one transaction.
import type { TransactionContext } from '../ports.js';
import { reportClosings } from './closing.js';
import { reportMilestones } from './milestone.js';

/** Report what closed and what was reached since the last run; the number of reports made. */
export const reportResults = async (ctx: TransactionContext): Promise<number> =>
  (await reportMilestones(ctx)) + (await reportClosings(ctx));

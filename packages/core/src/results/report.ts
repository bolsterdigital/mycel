// What the hourly job `results.mails` runs per site: every result mail there is, in one transaction.
import type { TransactionContext } from '../ports.js';
import { reportClosings } from './closing.js';
import { reportMilestones } from './milestone.js';
import { reportMonth } from './month.js';

/** Report what closed, what was reached and the month that ended; the number of reports made. */
export const reportResults = async (ctx: TransactionContext): Promise<number> =>
  (await reportMilestones(ctx)) + (await reportClosings(ctx)) + (await reportMonth(ctx));

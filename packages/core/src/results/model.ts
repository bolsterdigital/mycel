// The mails that tell a team member about results (ADR 044 rule 1), and which of them a
// member wants. Every mail is on until someone switches it off for themselves on one site: the
// store keeps what is off, so a mail added later is on for everybody without touching a row.
// Rejected: a setting per site (one person would decide what lands in another's inbox) and one
// on the account (someone who works on three sites may care about one).

import { z } from 'zod';
import { wallClock } from '../util/time-zone.js';

/**
 * The mails there are. The closing report comes the morning after a campaign closed, a milestone
 * within the hour after the count reached a step of the goal, and the month report on the first
 * morning of the next month.
 */
export const ResultMail = z.enum(['closing', 'milestone', 'month']);
export type ResultMail = z.infer<typeof ResultMail>;

/** Per mail, whether this member gets it. */
export const ResultMailSettings = z
  .object({ closing: z.boolean(), milestone: z.boolean(), month: z.boolean() })
  .strict();
export type ResultMailSettings = z.infer<typeof ResultMailSettings>;

export const settingsWithout = (off: readonly ResultMail[]): ResultMailSettings => ({
  closing: !off.includes('closing'),
  milestone: !off.includes('milestone'),
  month: !off.includes('month'),
});

/**
 * What happened longer ago than this is marked without a mail, so a new installation, an import or
 * a site that was suspended does not send a pile of old reports.
 */
export const NEWS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

/** The hour of the site's day from which a report goes out. */
const FROM_HOUR = 8;
export const isMorning = (now: Date, timeZone: string): boolean =>
  Number(wallClock(now, timeZone).slice(11, 13)) >= FROM_HOUR;

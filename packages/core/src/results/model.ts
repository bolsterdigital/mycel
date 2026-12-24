// The mails that tell a team member about results (ADR 044 rule 1), and which of them a
// member wants. Every mail is on until someone switches it off for themselves on one site: the
// store keeps what is off, so a mail added later is on for everybody without touching a row.
// Rejected: a setting per site (one person would decide what lands in another's inbox) and one
// on the account (someone who works on three sites may care about one).

import { z } from 'zod';

/** The mails there are. The closing report comes the morning after a campaign closed. */
export const ResultMail = z.enum(['closing']);
export type ResultMail = z.infer<typeof ResultMail>;

/** Per mail, whether this member gets it. */
export const ResultMailSettings = z.object({ closing: z.boolean() }).strict();
export type ResultMailSettings = z.infer<typeof ResultMailSettings>;

export const settingsWithout = (off: readonly ResultMail[]): ResultMailSettings => ({
  closing: !off.includes('closing'),
});

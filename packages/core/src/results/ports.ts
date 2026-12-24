// What the result mails remember. Two things: that a message was made (one row per site, mail
// and subject, so a run that comes back finds it), and what a member switched off
// (`tenant_memberships.result_mails_off`, 0108). Who received a message is `mail_sends`' to say.

import type { ResultMail } from './model.js';

export interface ResultMailsRepository {
  /** Mark a message as made; false when it was already, also by a run that commits first. */
  record(mail: ResultMail, subject: string, at: Date): Promise<boolean>;
  /** Forget it, so the same subject can be reported again (a campaign that reopened). */
  forget(mail: ResultMail, subject: string): Promise<void>;
  /** Every subject of this mail marked so far. */
  recorded(mail: ResultMail): Promise<Set<string>>;
  /** What this member switched off; null when the operator is no member of this site. */
  off(operatorId: string): Promise<ResultMail[] | null>;
  /** Replace it; false when the operator is no member of this site. */
  setOff(operatorId: string, mails: readonly ResultMail[]): Promise<boolean>;
}

declare module '../ports.js' {
  interface TransactionContext {
    resultMails: ResultMailsRepository;
  }
}

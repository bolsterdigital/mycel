// What the per-person export reads beside the projection and the log. The submissions are
// read first: they decide which payments are hers before a settled payment names her. Rows come back as
// the modules keep them; what of them reaches the file, and whose a submission is, is core's
// (`export.ts`), so both adapters only find rows. Rejected: a method on every module's repository
// (nine ports grow one read that nothing else asks for).

import type { CampaignParticipation } from '../../campaigns/model.js';
import type { ConnectionIntent } from '../../connections/intents.js';
import type { MailchimpReceipt } from '../../connections/mailchimp/ports.js';
import type { ConnectionProvider } from '../../connections/ports.js';
import type { PersonalFeed } from '../../content/podcast/personal.js';
import type { Submission } from '../../forms/model.js';
import type { MailAutomationRun, MailSend } from '../../mailing/ports.js';
import type { LedgerEntry, Payment } from '../../money/model.js';
import type {
  Mandate,
  Subscription,
  SubscriptionLedgerEntry,
} from '../../money/subscription-model.js';
import type { ReaderSession } from '../../readers/model.js';

export interface RecordSubmission {
  submission: Submission;
  /** An event, participation or payment of the supporter refers to it. */
  linked: boolean;
  /** One of another supporter does. */
  claimed: boolean;
}

export interface RecordRows {
  participations: CampaignParticipation[];
  payments: { payment: Payment; ledger: LedgerEntry[] }[];
  subscriptions: { subscription: Subscription; ledger: SubscriptionLedgerEntry[] }[];
  mandates: Mandate[];
  /** The intents of editions addressed to the supporter; the key names them. */
  editionSends: MailSend[];
  automationRuns: MailAutomationRun[];
  transfers: {
    intent: ConnectionIntent;
    provider: ConnectionProvider | null;
    receipt: MailchimpReceipt | null;
  }[];
  sessions: ReaderSession[];
  podcastFeeds: PersonalFeed[];
}

export interface SupporterRecordReader {
  /** When the readmission after an erasure began that this id stands for (ADR 032), if any. */
  readmittedAt(supporterId: string): Promise<Date | null>;
  /**
   * Every submission that is linked to the supporter or holds one of `addresses` (normalised) in
   * its values, also inside free text, oldest first.
   */
  submissions(supporterId: string, addresses: readonly string[]): Promise<RecordSubmission[]>;
  /**
   * Every other row that names the supporter, oldest first. A payment of one of `submissionIds`
   * that names nobody yet counts, with its subscription; one that names another supporter never.
   */
  rows(supporterId: string, submissionIds: readonly string[]): Promise<RecordRows>;
}

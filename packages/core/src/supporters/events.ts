// Supporter event envelope, inherited from the Dreamkit contract `wings.supporter-event.v1`
// (ADR 003). The schema id is kept so that a backfill from dreamkit-supporter-registry needs no
// translation. New event types are additions to `SupporterEventType`; a changed meaning is a new
// schema id, never an edit.

import { z } from 'zod';
import { normalizeEmail } from '../util/email.js';

export const SupporterEventType = z.enum([
  'petition.signed',
  'form.submitted',
  'newsletter.subscribed',
  'newsletter.unsubscribed',
  'consent.given',
  'consent.withdrawn',
  'donation.started',
  'donation.payment.succeeded',
  'donation.payment.failed',
  'donation.payment.refunded',
  // A monthly or yearly gift began, was stopped by a person, or ended otherwise (MY-254).
  'donation.subscription.started',
  'donation.subscription.cancelled',
  'donation.subscription.ended',
  'event.rsvp',
  'membership.started',
  'membership.renewed',
  'membership.ended',
  'supporter.erased',
  'supporter.email_changed',
  // Comped or gifted access to a tier (ADR 016 rule 2), and its withdrawal as a fact of its own:
  // the log is append-only, so a grant is never edited away.
  'access.granted',
  'access.revoked',
  // A reader proved the address with a magic link (ADR 016 rule 1). Kept for the tenant's
  // retention window and then compacted (ADR 019 rule 7).
  'reader.signed_in',
  // The mail provider reported a mail to the address: it bounced for good, or the reader reported
  // it (mailing/outcomes/service.ts). About the address, not something the person did.
  'email.bounced',
  'email.complained',
]);
export type SupporterEventType = z.infer<typeof SupporterEventType>;

export const SupporterEvent = z.object({
  schema: z.literal('wings.supporter-event.v1'),
  /** Deterministic dedup key: sha1(source | source_ref | type | occurred_at). */
  id: z.string().min(1),
  /**
   * Stable supporter id (ADR 019 rule 1), an envelope addition: ingest assigns it when it resolves
   * the e-mail address, so a backfill or another producer never has to supply it.
   */
  supporter_id: z.string().guid().optional(),
  type: SupporterEventType,
  lifecycle_id: z.string().guid().optional(),
  /**
   * Lowercased and trimmed; resolves to `supporter_id` at ingest (ADR 019 rule 1). For
   * `supporter.email_changed` it is the address before the change.
   */
  email: z.preprocess((v) => (typeof v === 'string' ? normalizeEmail(v) : v), z.string().email()),
  occurred_at: z.string().datetime({ offset: true }),
  source: z.string().min(1),
  source_site: z.string().url(),
  source_ref: z.string().min(1),
  /** Type-specific extras. No special-category personal data beyond what the type implies. */
  props: z.record(z.string(), z.unknown()).default({}),
});
export type SupporterEvent = z.infer<typeof SupporterEvent>;

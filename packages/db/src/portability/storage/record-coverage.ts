// Where each catalogued copy of a supporter is in the per-person export, or why it is not there
// (`supporter.record.export`, ADR 003 rule 5). `STORAGE` says which fields carry a copy; this says
// for every one of a `supporter` or `visitor` which part of the file shows it, or under which code
// of `leftOut` the file reports it. records.test.ts holds the two together both ways: a new copy
// without an answer fails, and so does an answer whose part of the file stays empty for a
// supporter with everything planted. Rejected: a field on `STORAGE` itself (a copy of a team
// member or a person of the register has no answer to give), and a list in the docs.

import type { RecordLeftOut } from '@mycel/core';

/** `in`: the path in `SupporterRecord`, through arrays. `out`: the code the file reports. */
export type RecordAnswer = { in: string } | { out: RecordLeftOut };

export const RECORD_COVERAGE: Readonly<Record<string, RecordAnswer>> = {
  'supporters.email': { in: 'supporter.email' },
  'supporters.grants': { in: 'supporter.grants' },
  'supporters.last_seen_at': { in: 'supporter.lastSeenAt' },
  'supporters.mail_block': { in: 'supporter.mailBlock' },
  'supporter_lifecycles.id': { in: 'id' },
  'supporter_lifecycles.email_hash': { out: 'erasure_register' },
  'supporter_admissions.email_hash': { out: 'short_lived_checks' },
  'events.email': { in: 'events.email' },
  'events.supporter_id': { in: 'id' },
  'events.props': { in: 'events.props' },
  'form_submissions.values': { in: 'submissions.answers' },
  'form_submissions.evaluation': { in: 'submissions.form' },
  'form_submissions.ip_hash': { in: 'submissions.connectionDigest' },
  'form_submissions.arrival': { in: 'submissions.arrival' },
  'form_submissions.name_consent': { in: 'submissions.nameConsent' },
  'campaign_participations.arrival': { in: 'participations.arrival' },
  'payments.arrival': { in: 'payments.arrival' },
  'subscriptions.arrival': { in: 'subscriptions.arrival' },
  'campaign_participations.supporter_id': { in: 'participations.campaignId' },
  'payments.supporter_id': { in: 'payments.id' },
  'subscriptions.supporter_id': { in: 'subscriptions.id' },
  'mandates.supporter_id': { in: 'mandates.id' },
  'mandates.customer_ref': { in: 'mandates.customerRef' },
  'connection_intents.supporter_id': { in: 'transfers.id' },
  'mailchimp_receipts.supporter_id': { in: 'transfers.mailchimp' },
  'mailchimp_receipts.member_hash': { in: 'transfers.mailchimp.memberHash' },
  'mail_sends.key': { in: 'mail.editions.editionId' },
  'mail_sends.subscriber': { out: 'service_mail' },
  'mail_automation_runs.supporter_id': { in: 'mail.series.automationId' },
  'reader_sessions.supporter_id': { in: 'signins.createdAt' },
  'podcast_feeds.supporter_id': { in: 'podcastFeeds.podcastId' },
  'reader_signin_links.email': { out: 'short_lived_checks' },
  'rate_limits.key': { out: 'short_lived_checks' },
  'login_attempts.key': { out: 'short_lived_checks' },
  'outbox.props': { out: 'queue' },
  'outbox.actor': { out: 'queue' },
  'jobs.payload': { out: 'queue' },
  'audit_log.subject_id': { out: 'audit_log' },
  'erasures.supporter_id': { out: 'erasure_register' },
  'erasures.email_hash': { out: 'erasure_register' },
  'erasure_backups.supporter_id': { out: 'erasure_register' },
  'erasure_backups.email_hash': { out: 'erasure_register' },
  'erasure register snapshots.snapshot': { out: 'erasure_register' },
  'tenant_exports.id': { out: 'archives_and_backups' },
  'export archives.archive': { out: 'archives_and_backups' },
  'database snapshots.snapshot': { out: 'archives_and_backups' },
  'provider copies.contact': { out: 'provider_copies' },
};

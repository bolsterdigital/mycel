// Where personal data is kept, and what removes it (ADR 019 rule 8, ADR 024, ADR
// 031, ADR 032). `TABLES` beside this file says what an export does with a table; `STORAGE` says
// which of its fields carry a copy of a person, whose, what erases or ends that copy, and how long
// the rows stay. `OFF_TABLE_STORAGE` does the same for what is kept outside the tables: blobs,
// export archives, backups and copies at a provider.
//
// The catalog describes the code as it is, including what is still missing: a copy without a
// route says `planned` and names the open work in `OPEN_WORK`, so nobody reads a gap as covered.
// Conformance holds it to the live schema and the code: every relation and every person-shaped
// column has an entry (storage.conformance.test.ts), the tables `apply` may change are exactly
// its `apply` copies and every copy the erasure fixture leaves is a supporter copy
// (erasures.conformance.test.ts), a `tenant` table sits behind forced RLS (rls.conformance.test.ts),
// and every named use case, job and file exists (storage.test.ts).
// Rejected: a retention field on `TABLES` (one table carries copies of several kinds of person
// with different routes), and prose in docs alone (nothing fails when a migration adds a table).

import type { Database } from '../infra/schema.js';
import { ACCESS_STORAGE } from './storage/access.js';
import { ASSIST_STORAGE } from './storage/assist.js';
import { ARRIVAL, MONEY_STORAGE } from './storage/money.js';
import { NAVIGATION_STORAGE } from './storage/navigation.js';
import { PODCAST_STORAGE } from './storage/podcast.js';
import { SENDING_STORAGE } from './storage/sending.js';
import { VIDEO_STORAGE } from './storage/video.js';

export { OFF_TABLE_STORAGE } from './storage/off-table.js';

/**
 * Whose copy. `supporter`: someone who signed, subscribed or gave, erased on request (ADR 019
 * rule 8). `person`: an entry of the people register (ADR 031), a person-id is no supporter-id.
 * `operator`: someone who logs in to manage a site, or the attribution of what they did.
 * `visitor`: a keyed digest of a connection, no address. `anyone`: free text an editor typed,
 * which may name anyone and is not found from an address.
 */
export type Subject = 'supporter' | 'person' | 'operator' | 'visitor' | 'anyone';

/**
 * What ends a copy. `apply`: the erasure register's apply (`packages/db/src/erasures.ts`).
 * `use-case`: an ordinary use case the tenant runs. `platform`: an operation of the installation
 * (`packages/db/src/operators/erasure.ts`), named by its audit operation. `expires`: the retention of the entry removes
 * the row within its term, which is the accepted route for a short-lived copy. `planned`: no route
 * yet; `open` names the work in `OPEN_WORK` that owes it. `excluded`: kept on purpose, for `reason`.
 */
export type ErasureRoute =
  | { kind: 'apply'; does: string }
  | { kind: 'use-case'; useCases: readonly string[]; does: string }
  | { kind: 'platform'; operations: readonly string[]; does: string }
  | { kind: 'expires'; why: string }
  | { kind: 'planned'; open: OpenWork; does: string }
  | { kind: 'excluded'; reason: string };

/** A field that carries a copy: a column, or `column.key` for a key inside a JSON column. */
export interface Copy {
  field: string;
  subject: Subject;
  route: ErasureRoute;
}

/**
 * How long rows stay. `term`: removed after `term` by `by` (a job type, a use case or a file of this
 * repository). `kept`: stays while the thing it belongs to exists, for `why`. `planned`: a decided
 * term not yet enforced, owed by `open`.
 */
export type Retention =
  | { kind: 'term'; term: string; by: string }
  | { kind: 'kept'; why: string }
  | { kind: 'planned'; open: OpenWork; term: string };

export type StorageCategory =
  | 'supporters'
  | 'forms'
  | 'mail'
  | 'connections'
  | 'people'
  | 'media'
  | 'content'
  | 'assist'
  | 'access'
  | 'erasure'
  | 'site'
  | 'platform';

export interface StorageEntry {
  category: StorageCategory;
  /**
   * Who answers for the rows: `tenant`, the organisation that runs the site (its data, behind its
   * tenant boundary), or `installation`, whoever runs this Mycel (its accounts, queues and keys).
   */
  owner: 'tenant' | 'installation';
  /** Every field with a copy of a person; empty when the rows hold none. */
  copies: readonly Copy[];
  retention: Retention;
}

/**
 * The work a `planned` route or term waits for; docs/reference/supporters.md § Where copies are
 * kept says where each is planned. A key leaves this list when the last copy that names it has a
 * route, and storage.test.ts refuses a key nothing names.
 */
export const OPEN_WORK = {} as const;
export type OpenWork = keyof typeof OPEN_WORK;

const SUPPORTER_KEPT: Retention = {
  kind: 'kept',
  why: 'the relationship lasts until the supporter is erased',
};
const SITE_KEPT: Retention = { kind: 'kept', why: 'part of the site while the tenant exists' };
/**
 * A stored actor (ADR 035 rule 4): kind and id, never an address, since migration 0053 and
 * through `storedActor` on every write; the account row holds the address and name.
 */
const ACTOR: Copy = {
  field: 'actor',
  subject: 'operator',
  route: {
    kind: 'excluded',
    reason:
      'kind and operator id only, never an address (ADR 035 rule 4); the id is attribution (ADR 009 rule 9)',
  },
};
/** The account row, gone in one transaction with its memberships and keys (ADR 035 rule 3). */
const ERASE_ACCOUNT: ErasureRoute = {
  kind: 'platform',
  operations: ['platform.operator.erase'],
  does: 'the installation deletes the account row, its memberships and preferences, and revokes its keys',
};
/** A copy `content.person.erase` reaches through apply (ADR 034, people/erasures.ts). */
const PEOPLE = (field: string, does: string): Copy => ({
  field,
  subject: 'person',
  route: { kind: 'apply', does },
});
/** A person id that stays as an inert reference once the person row is gone (ADR 034 rule 3). */
const INERT_PERSON_ID = (field: string): Copy => ({
  field,
  subject: 'person',
  route: {
    kind: 'excluded',
    reason:
      'an id without its person row identifies nobody; kept so attribution keeps its shape (ADR 034 rule 3)',
  },
});
const FREE_TEXT = (field: string, useCases: readonly string[]): Copy => ({
  field,
  subject: 'anyone',
  route: { kind: 'use-case', useCases, does: 'the tenant edits or removes the text' },
});
/** Several of those, edited by one use case. */
const TEXTS = (useCase: string, ...fields: readonly string[]) =>
  fields.map((field) => FREE_TEXT(field, [useCase]));
/** A copy kept on purpose, for `reason`. */
const KEPT = (field: string, subject: Subject, reason: string): Copy => ({
  field,
  subject,
  route: { kind: 'excluded', reason },
});
const IDS_ONLY: readonly Copy[] = [];

export const STORAGE = {
  site_settings: {
    category: 'site',
    owner: 'tenant',
    copies: [
      FREE_TEXT('chrome', ['site.chrome.update']),
      FREE_TEXT('general', ['site.general.update']),
      FREE_TEXT('mail_sender', ['mailing.sender.update']),
    ],
    retention: SITE_KEPT,
  },
  site_fonts: {
    category: 'site',
    owner: 'tenant',
    copies: [
      {
        field: 'licence_holder',
        subject: 'anyone',
        route: {
          kind: 'platform',
          operations: ['platform.site.font.upload', 'platform.site.font.remove'],
          does: 'the platform replaces the licence with a new upload or removes the family',
        },
      },
    ],
    retention: SITE_KEPT,
  },
  site_font_faces: { category: 'site', owner: 'tenant', copies: IDS_ONLY, retention: SITE_KEPT },
  connections: {
    category: 'connections',
    owner: 'tenant',
    copies: TEXTS('connection.update', 'maintainer', 'external_owner', 'purpose'),
    retention: SITE_KEPT,
  },
  connection_intents: {
    category: 'connections',
    owner: 'tenant',
    copies: [
      {
        field: 'supporter_id',
        subject: 'supporter',
        route: {
          kind: 'apply',
          does: 'detaches the supporter and blocks what has not reached the provider',
        },
      },
      ACTOR,
    ],
    retention: { kind: 'kept', why: 'reconcile evidence; no term decided' },
  },
  mailchimp_receipts: {
    category: 'connections',
    owner: 'tenant',
    copies: [
      {
        field: 'supporter_id',
        subject: 'supporter',
        route: { kind: 'apply', does: 'deletes the receipt' },
      },
      {
        field: 'member_hash',
        subject: 'supporter',
        route: { kind: 'apply', does: 'deletes the receipt' },
      },
    ],
    retention: { kind: 'kept', why: 'reconcile evidence; no term decided' },
  },
  connection_attempts: {
    category: 'connections',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'attempt log of an intent; no term decided' },
  },
  connection_credentials: {
    category: 'connections',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'until the connection is reconnected or removed' },
  },
  tenants: {
    category: 'platform',
    owner: 'installation',
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'the tenant itself' },
  },
  tenant_directory: {
    category: 'platform',
    owner: 'installation',
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'a view over tenants and hostnames; stores nothing' },
  },
  operators: {
    category: 'access',
    owner: 'installation',
    copies: [
      { field: 'email', subject: 'operator', route: ERASE_ACCOUNT },
      { field: 'name', subject: 'operator', route: ERASE_ACCOUNT },
      { field: 'subject', subject: 'operator', route: ERASE_ACCOUNT },
    ],
    retention: {
      kind: 'kept',
      why: 'an account stays until the installation erases it (ADR 035 rule 1)',
    },
  },
  operator_erasures: {
    category: 'erasure',
    owner: 'installation',
    copies: [
      {
        field: 'operator_id',
        subject: 'operator',
        route: {
          kind: 'excluded',
          reason:
            'an id without its account identifies nobody; kept so a restore and an import erase it again (ADR 035 rule 2)',
        },
      },
    ],
    retention: { kind: 'kept', why: 'permanent: it outlives every backup (ADR 035 rule 2)' },
  },
  tenant_removals: {
    category: 'erasure',
    owner: 'installation',
    copies: IDS_ONLY,
    retention: {
      kind: 'kept',
      why: 'permanent: it outlives every backup, so a restore removes the site again (ADR 015 rule 7)',
    },
  },
  tenant_hostnames: {
    category: 'site',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: SITE_KEPT,
  },
  form_feed_settings: {
    category: 'forms',
    owner: 'tenant',
    copies: [ACTOR],
    retention: SITE_KEPT,
  },
  form_mail_settings: {
    category: 'forms',
    owner: 'tenant',
    copies: [FREE_TEXT('value', ['form.mail.update'])],
    retention: SITE_KEPT,
  },
  form_mail_budget: {
    category: 'forms',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'a monthly counter; no term decided' },
  },
  forms: {
    category: 'forms',
    owner: 'tenant',
    copies: [FREE_TEXT('definition', ['form.update'])],
    retention: SITE_KEPT,
  },
  form_submissions: {
    category: 'forms',
    owner: 'tenant',
    copies: [
      {
        field: 'values',
        subject: 'supporter',
        route: { kind: 'apply', does: 'deletes a submission that carries an erased address' },
      },
      {
        field: 'evaluation',
        subject: 'supporter',
        route: { kind: 'apply', does: 'goes with its submission' },
      },
      {
        field: 'ip_hash',
        subject: 'visitor',
        route: { kind: 'apply', does: 'goes with its submission' },
      },
      ARRIVAL('goes with its submission'),
      {
        field: 'name_consent',
        subject: 'supporter',
        route: { kind: 'apply', does: 'goes with its submission' },
      },
    ],
    retention: {
      kind: 'term',
      term: '24 calendar months, or the fewer the tenant set (site.retention.update); longer while an open mail or connector effect still reads the submission',
      by: 'retention.apply',
    },
  },
  supporters: {
    category: 'supporters',
    owner: 'tenant',
    copies: [
      {
        field: 'email',
        subject: 'supporter',
        route: { kind: 'apply', does: 'tombstones the address and empties the lists' },
      },
      {
        field: 'grants',
        subject: 'supporter',
        route: { kind: 'apply', does: 'empties the standing access grants' },
      },
      {
        field: 'last_seen_at',
        subject: 'supporter',
        route: { kind: 'apply', does: 'clears the last sign-in of a reader' },
      },
      {
        field: 'mail_block',
        subject: 'supporter',
        route: { kind: 'apply', does: 'clears why newsletters to the address were stopped' },
      },
    ],
    retention: SUPPORTER_KEPT,
  },
  supporter_lifecycles: {
    category: 'supporters',
    owner: 'tenant',
    copies: [
      {
        field: 'email_hash',
        subject: 'supporter',
        route: {
          kind: 'excluded',
          reason:
            'evidence of an explicit readmission after an erasure, which must survive apply and a restore (ADR 032)',
        },
      },
      KEPT(
        'id',
        'supporter',
        'the pseudonymous id of a readmitted lifecycle, the same evidence as its hash (ADR 032)'
      ),
    ],
    retention: SUPPORTER_KEPT,
  },
  supporter_admissions: {
    category: 'supporters',
    owner: 'tenant',
    copies: [
      {
        field: 'email_hash',
        subject: 'supporter',
        route: { kind: 'apply', does: 'deletes the seat of an erased address' },
      },
    ],
    retention: {
      kind: 'term',
      term: '7 days (ADMISSION_WINDOW_MS), removed by the next daily run or the next reservation',
      by: 'retention.apply',
    },
  },
  events: {
    category: 'supporters',
    owner: 'tenant',
    copies: [
      {
        field: 'email',
        subject: 'supporter',
        route: { kind: 'apply', does: 'tombstones the address and keeps the event (ADR 003)' },
      },
      {
        field: 'supporter_id',
        subject: 'supporter',
        route: {
          kind: 'excluded',
          reason:
            'the tombstone keeps the stable id, so the fold and the counts stay true (ADR 003 rule 5, ADR 019)',
        },
      },
      {
        field: 'props',
        subject: 'supporter',
        route: { kind: 'apply', does: 'empties the payload' },
      },
    ],
    retention: {
      kind: 'term',
      term: "a reader's sign-in events: the days the tenant set (90 unless it chose otherwise, 0 keeps none), once supporters.last_seen_at holds them (ADR 019 rule 7); every other event stays until the supporter is erased",
      by: 'retention.apply',
    },
  },
  people: {
    category: 'people',
    owner: 'tenant',
    copies: [
      PEOPLE('name', 'deletes the person row'),
      PEOPLE('slug', 'deletes the person row; the slug is free again'),
      PEOPLE('email', 'deletes the person row'),
      PEOPLE('public_email', 'deletes the person row'),
      PEOPLE('phone', 'deletes the person row'),
      PEOPLE('bio', 'deletes the person row'),
      PEOPLE('links', 'deletes the person row'),
      PEOPLE('role', 'deletes the person row'),
      PEOPLE('organisation', 'deletes the person row'),
      PEOPLE('image_id', 'deletes the reference; the portrait is a media asset (media.delete)'),
      PEOPLE('image_placement', 'deletes the card crop together with the portrait reference'),
    ],
    retention: SITE_KEPT,
  },
  campaigns: {
    category: 'content',
    owner: 'tenant',
    // `erased_count` is a number without an identifier (ADR 033 rule 8), not a copy.
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'archived, never deleted (ADR 033 rule 9)' },
  },
  campaign_participations: {
    category: 'supporters',
    owner: 'tenant',
    copies: [
      {
        field: 'supporter_id',
        subject: 'supporter',
        route: {
          kind: 'apply',
          does: 'deletes the participation and adds a confirmed one to the anonymous erased_count',
        },
      },
      ARRIVAL('goes with its participation'),
    ],
    retention: SUPPORTER_KEPT,
  },
  ...MONEY_STORAGE,
  person_groups: {
    category: 'people',
    owner: 'tenant',
    copies: [FREE_TEXT('name', ['content.person_group.update'])],
    retention: SITE_KEPT,
  },
  person_group_members: {
    category: 'people',
    owner: 'tenant',
    copies: [PEOPLE('person_id', 'deletes the memberships of the person')],
    retention: SITE_KEPT,
  },
  access_tiers: {
    category: 'content',
    owner: 'tenant',
    copies: TEXTS('content.access_tier.update', 'name', 'description'),
    retention: SITE_KEPT,
  },
  sections: {
    category: 'content',
    owner: 'tenant',
    copies: TEXTS('content.section.update', 'title', 'description', 'links'),
    retention: SITE_KEPT,
  },
  ...PODCAST_STORAGE,
  patterns: {
    category: 'content',
    owner: 'tenant',
    copies: [
      FREE_TEXT('name', ['content.pattern.update']),
      FREE_TEXT('description', ['content.pattern.update']),
      FREE_TEXT('blocks', ['content.pattern.update']),
      PEOPLE('blocks', 'nulls the credit name beside an erased person id; the id stays inert'),
    ],
    retention: SITE_KEPT,
  },
  media: {
    category: 'media',
    owner: 'tenant',
    copies: [
      PEOPLE('credit', 'nulls the credit name beside an erased person id; the id stays inert'),
      FREE_TEXT('caption', ['media.update']),
      FREE_TEXT('source', ['media.update']),
      FREE_TEXT('filename', ['media.delete']),
      {
        field: 'created_by',
        subject: 'operator',
        route: ACTOR.route,
      },
    ],
    retention: {
      kind: 'term',
      term: '30 days in the trash (MEDIA_TRASH_RETENTION_MS), else kept',
      by: 'media.orphans',
    },
  },
  ...VIDEO_STORAGE,
  social_conversation_counts: {
    category: 'content',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: {
      kind: 'term',
      term: 'Visible for at most two hours; inactive cache entries pruned after one day',
      by: 'social-conversation.refresh',
    },
  },
  media_usages: {
    category: 'media',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: SITE_KEPT,
  },
  content_items: {
    category: 'content',
    owner: 'tenant',
    copies: [FREE_TEXT('title', ['content.item.update'])],
    retention: { kind: 'kept', why: 'a deleted item stays in the trash (ADR 030); no purge yet' },
  },
  content_revisions: {
    category: 'content',
    owner: 'tenant',
    copies: [
      {
        field: 'document',
        subject: 'anyone',
        route: {
          kind: 'excluded',
          reason:
            'revisions are immutable history (ADR 018); a new revision changes the current text',
        },
      },
      PEOPLE(
        'document',
        'nulls the credit name beside an erased person id in every revision, trashed items included; author and credit ids stay inert (ADR 034 rule 4)'
      ),
      ACTOR,
      {
        field: 'provenance',
        subject: 'operator',
        route: ACTOR.route,
      },
    ],
    retention: { kind: 'kept', why: 'immutable history (ADR 018)' },
  },
  content_presence: {
    category: 'content',
    owner: 'tenant',
    copies: [
      {
        field: 'actor',
        subject: 'operator',
        route: { kind: 'expires', why: 'read for about a minute (ADR 029)' },
      },
      {
        field: 'actor_id',
        subject: 'operator',
        route: { kind: 'expires', why: 'read for about a minute (ADR 029)' },
      },
    ],
    retention: { kind: 'term', term: '10 minutes', by: 'rate_limits.sweep' },
  },
  content_bulk_plans: {
    category: 'content',
    owner: 'tenant',
    copies: [ACTOR],
    retention: { kind: 'kept', why: 'durable plan and undo evidence (ADR 028)' },
  },
  content_bulk_plan_items: {
    category: 'content',
    owner: 'tenant',
    copies: [
      KEPT(
        'publication',
        'anyone',
        'durable plan evidence (ADR 028); review notes as they were at freeze'
      ),
      PEOPLE('selection', 'nulls the credit name beside an erased person id in the frozen input'),
      PEOPLE(
        'preview',
        'nulls the credit name beside an erased person id in the candidate and its change values'
      ),
    ],
    retention: { kind: 'kept', why: 'durable plan and undo evidence (ADR 028)' },
  },
  content_bulk_runs: {
    category: 'content',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'durable plan and undo evidence (ADR 028)' },
  },
  content_bulk_effects: {
    category: 'content',
    owner: 'tenant',
    copies: [
      KEPT(
        'result',
        'anyone',
        'durable undo evidence (ADR 028); item titles and review notes as they were'
      ),
      { field: 'result.actor', subject: 'operator', route: ACTOR.route },
    ],
    retention: { kind: 'kept', why: 'durable plan and undo evidence (ADR 028)' },
  },
  ...ASSIST_STORAGE,
  content_item_locales: {
    category: 'content',
    owner: 'tenant',
    copies: [
      FREE_TEXT('review_note', [
        'content.review.withdraw',
        'content.item.publish',
        'content.item.schedule',
      ]),
    ],
    retention: SITE_KEPT,
  },
  content_redirects: {
    category: 'content',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'an old address forwards until an editor removes it' },
  },
  content_block_refs: {
    category: 'content',
    owner: 'tenant',
    copies: [INERT_PERSON_ID('ref_id')],
    retention: SITE_KEPT,
  },
  content_search: {
    category: 'content',
    owner: 'tenant',
    copies: [
      FREE_TEXT('title', ['content.item.publish', 'content.item.unpublish']),
      FREE_TEXT('body', ['content.item.publish', 'content.item.unpublish']),
      FREE_TEXT('teaser', ['content.item.publish', 'content.item.unpublish']),
    ],
    retention: {
      kind: 'kept',
      why: 'the search tokens of what is published now; the row goes when the locale is unpublished or a new revision is published',
    },
  },
  ...NAVIGATION_STORAGE,
  tenant_memberships: {
    category: 'access',
    owner: 'tenant',
    copies: [
      {
        field: 'operator_id',
        subject: 'operator',
        route: {
          kind: 'use-case',
          useCases: ['tenant.member.remove'],
          does: 'removes the membership and keeps the account; erasing the account (platform.operator.erase) removes all of them',
        },
      },
    ],
    retention: { kind: 'kept', why: 'while the operator works on the site' },
  },
  api_keys: {
    category: 'access',
    owner: 'tenant',
    copies: [
      {
        field: 'created_by',
        subject: 'operator',
        route: ACTOR.route,
      },
      KEPT(
        'name',
        'anyone',
        'a label an operator typed; a revoked key stays as a record and no use case renames it'
      ),
    ],
    retention: { kind: 'kept', why: 'a revoked key stays as a record; no term decided' },
  },
  audit_log: {
    category: 'access',
    owner: 'tenant',
    copies: [
      {
        field: 'actor_id',
        subject: 'operator',
        route: { kind: 'expires', why: 'attribution of an action, kept for its term' },
      },
      {
        field: 'subject_id',
        subject: 'supporter',
        route: {
          kind: 'expires',
          why: 'a pseudonymous id without address (supporter.erase audits no address)',
        },
      },
    ],
    retention: {
      kind: 'term',
      term: '400 days (AUDIT_RETENTION_DAYS, at least 30)',
      by: 'audit.retention',
    },
  },
  erasures: {
    category: 'erasure',
    owner: 'tenant',
    copies: [
      {
        field: 'email_hash',
        subject: 'supporter',
        route: {
          kind: 'excluded',
          reason:
            'the register a restore re-applies; it must outlive every backup (ADR 019 rule 8)',
        },
      },
      {
        field: 'supporter_id',
        subject: 'supporter',
        route: {
          kind: 'excluded',
          reason: 'the id a restore erases again by, without an address (ADR 019 rule 8)',
        },
      },
      {
        field: 'actor',
        subject: 'operator',
        route: {
          kind: 'excluded',
          reason:
            'who registered an erasure, by kind and id only, is part of the register (ADR 019 rule 8, ADR 035 rule 4)',
        },
      },
    ],
    retention: { kind: 'kept', why: 'permanent register (ADR 019 rule 8, ADR 032)' },
  },
  person_erasures: {
    category: 'erasure',
    owner: 'tenant',
    copies: [
      KEPT(
        'person_id',
        'person',
        'the id a restore or import erases again by, without a name (ADR 034 rule 2)'
      ),
      KEPT(
        'actor',
        'operator',
        'who registered an erasure, by kind and id only, is part of the register (ADR 034 rule 2, ADR 035 rule 4)'
      ),
    ],
    retention: { kind: 'kept', why: 'permanent register (ADR 034 rule 2)' },
  },
  outbox: {
    category: 'mail',
    owner: 'tenant',
    copies: [
      {
        field: 'props',
        subject: 'supporter',
        route: { kind: 'apply', does: 'scrubs the address and personalised mail bodies' },
      },
      {
        field: 'actor',
        subject: 'visitor',
        route: { kind: 'expires', why: 'the anonymous ipHash goes with the event at its term' },
      },
      ACTOR,
    ],
    retention: {
      kind: 'term',
      term: '30 days after processed_at; longer while an open mail.reconcile job reads the event; an event that never processed stays until ops retries it',
      by: 'retention.apply',
    },
  },
  jobs: {
    category: 'mail',
    owner: 'tenant',
    copies: [
      {
        field: 'payload',
        subject: 'supporter',
        route: { kind: 'apply', does: 'deletes a job whose payload carries an erased address' },
      },
    ],
    retention: {
      kind: 'term',
      term: '30 days after done (JOBS_RETENTION_DAYS); a job that exhausted its attempts stays until ops retries or closes it',
      by: 'jobs.retention',
    },
  },
  mail_sends: {
    category: 'mail',
    owner: 'tenant',
    copies: [
      {
        field: 'subscriber',
        subject: 'supporter',
        route: { kind: 'apply', does: 'deletes the intents of an erased event' },
      },
      {
        field: 'key',
        subject: 'supporter',
        route: {
          kind: 'apply',
          does: 'deletes the edition intents that name an erased supporter id in their key, and the welcome-series intents whose due event names it',
        },
      },
    ],
    retention: {
      kind: 'term',
      term: 'goes with its outbox event; an erasure finds an intent by that event, or an edition intent by the supporter id in its key',
      by: 'retention.apply',
    },
  },
  // A welcome series names a list and items, never a person (0082).
  mail_archives: { category: 'mail', owner: 'tenant', copies: [], retention: SITE_KEPT },
  mail_automations: { category: 'mail', owner: 'tenant', copies: [], retention: SITE_KEPT },
  mail_automation_steps: { category: 'mail', owner: 'tenant', copies: [], retention: SITE_KEPT },
  // A follow names a section and a form, an announcement an article and an edition (0097).
  mail_follows: { category: 'mail', owner: 'tenant', copies: [], retention: SITE_KEPT },
  mail_follow_announcements: {
    category: 'mail',
    owner: 'tenant',
    copies: [],
    retention: SITE_KEPT,
  },
  // The same for a podcast (0126).
  mail_podcast_follows: { category: 'mail', owner: 'tenant', copies: [], retention: SITE_KEPT },
  mail_podcast_follow_announcements: {
    category: 'mail',
    owner: 'tenant',
    copies: [],
    retention: SITE_KEPT,
  },
  site_visibility: { category: 'site', owner: 'tenant', copies: [], retention: SITE_KEPT },
  visit_connections: {
    category: 'connections',
    owner: 'tenant',
    copies: IDS_ONLY,
    retention: { kind: 'kept', why: 'until the platform disconnects the site' },
  },
  // Which examples a new site got, when, and when its first steps were done (0119, 0123); never who.
  site_starter: { category: 'site', owner: 'tenant', copies: [], retention: SITE_KEPT },
  // What a person decided per launch step (0085); the note is free text an administrator writes.
  launch_steps: {
    category: 'site',
    owner: 'tenant',
    copies: [FREE_TEXT('note', ['launch.step.update'])],
    retention: SITE_KEPT,
  },
  // Which result mails were made, by campaign (0108); who received one is in `mail_sends`.
  result_mails: {
    category: 'mail',
    owner: 'tenant',
    copies: [],
    retention: SITE_KEPT,
  },
  ...SENDING_STORAGE,
  mail_automation_runs: {
    category: 'mail',
    owner: 'tenant',
    copies: [
      {
        field: 'supporter_id',
        subject: 'supporter',
        route: { kind: 'apply', does: 'deletes the runs of the erased supporter' },
      },
    ],
    retention: SUPPORTER_KEPT,
  },
  mail_edition_schedules: {
    category: 'mail',
    owner: 'tenant',
    copies: [ACTOR],
    retention: SITE_KEPT,
  },
  // A drawing of a chart; its words are the published chart's (0107).
  mail_images: {
    category: 'mail',
    owner: 'tenant',
    copies: [
      KEPT(
        'alt',
        'anyone',
        'the chart of a sent mail in words; the mail is immutable (ADR 018 rule 4)'
      ),
    ],
    retention: SITE_KEPT,
  },
  mail_editions: {
    category: 'mail',
    owner: 'tenant',
    copies: [
      KEPT(
        'subject',
        'anyone',
        'the subject as it was sent; an edition is immutable (ADR 018 rule 4)'
      ),
      KEPT('html', 'anyone', 'the mail as it was sent; an edition is immutable (ADR 018 rule 4)'),
      KEPT(
        'text',
        'anyone',
        'the text part as it was sent; an edition is immutable (ADR 018 rule 4)'
      ),
    ],
    retention: SITE_KEPT,
  },
  ...ACCESS_STORAGE,
  erasure_backups: {
    category: 'erasure',
    owner: 'installation',
    copies: [
      {
        field: 'supporter_id',
        subject: 'supporter',
        route: {
          kind: 'excluded',
          reason: 'records which snapshot holds a registration; no address (ADR 019 rule 8)',
        },
      },
      {
        field: 'email_hash',
        subject: 'supporter',
        route: {
          kind: 'excluded',
          reason: 'the key of the registration row the snapshot holds (0058); a hash, no address',
        },
      },
    ],
    retention: { kind: 'kept', why: 'as long as the registration it secures' },
  },
  tenant_exports: {
    category: 'site',
    owner: 'tenant',
    copies: [
      {
        // The row stands for its archive, `exports/<tenant>/<id>.tar` in the blob store.
        field: 'id',
        subject: 'supporter',
        route: {
          kind: 'apply',
          does: 'expires every archive that may hold an erased person; the job deletes the file',
        },
      },
      {
        field: 'requested_by',
        subject: 'operator',
        route: { kind: 'expires', why: 'the row of an archive, kept for its term' },
      },
    ],
    retention: {
      kind: 'term',
      term: 'file 7 days (EXPORT_RETENTION_DAYS), row 365 days',
      by: 'tenant.export.expire',
    },
  },
} as const satisfies Record<keyof Database, StorageEntry>;

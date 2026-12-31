// Registering for an event (ADR 022 rule 3, amended 2026-12-31): an event page names a form of
// the site or a link elsewhere, and when registration closes. The server decides on a submission,
// whatever an old page still showed. Rejected: a signup campaign, which asks consent for a list,
// mails a confirmation and counts supporters; and a closing time on the form, which would leave
// the event itself not knowing who comes.
import { z } from 'zod';
import { UseCaseError, type Issue } from '../../errors.js';
import type { FormKind } from '../../forms/model.js';
import { t } from '../../i18n/index.js';
import type { TransactionContext } from '../../ports.js';
import { wallClock } from '../../util/time-zone.js';
import type { Block } from '../blocks.js';
import { LocalDateTime, type ContentDocument, type EventDetails } from '../model.js';
import type { ItemRecord } from '../ports.js';
import '../../forms/ports.js';

/**
 * The kinds of form an event can use: those that only keep an answer. A form that joins a list or
 * takes money has a confirmation or a payment of its own, which a closing time would cut through.
 */
export const REGISTRATION_KINDS: readonly FormKind[] = ['rsvp', 'contact', 'other'];

/** More events than this never name one form: a save refuses the second. */
const LOOKED_AT = 50;

/** The blocks an event page gets under its content; the first is what a link to it lands on. */
export const REGISTRATION_HEADING = 'event-registration';
const REGISTRATION_FORM = 'event-registration-form';

export const PublishedRegistration = z.object({
  kind: z.enum(['form', 'link']),
  /** Whether registration is over now, on the site's own clock. */
  closed: z.boolean(),
  /** The closing time the editor set; null when it closes as the event starts. */
  closesAt: LocalDateTime.nullable(),
  /** Where to register elsewhere; null for a form and once closed. */
  url: z.string().url().nullable(),
  /** The block to go to on this page; null for a link. */
  blockId: z.string().nullable(),
});
export type PublishedRegistration = z.infer<typeof PublishedRegistration>;

/** Without a time of its own, registration closes when the event starts. `now` is a wall clock. */
export function registrationClosed(event: EventDetails, now: string): boolean {
  const at = event.registration?.closesAt ?? event.startsAt;
  return at !== undefined && at <= now;
}

const eventOf = (doc: ContentDocument): EventDetails | undefined =>
  doc.type === 'page' && doc.profile === 'event' ? doc.event : undefined;

const formOf = (doc: ContentDocument): string | undefined => {
  const registration = eventOf(doc)?.registration;
  return registration?.kind === 'form' ? registration.formId : undefined;
};

/**
 * An event page's registration for its readers, and its blocks with the form under them unless
 * the editor placed that form in the text. A closed form stays in the blocks: the renderer says
 * there that registration is closed.
 */
export function withRegistration(
  doc: ContentDocument,
  blocks: readonly Block[],
  locale: string,
  now: string
): { blocks: Block[]; registration: PublishedRegistration | null } {
  const event = eventOf(doc);
  const registration = event?.registration;
  if (!event?.startsAt || !registration) return { blocks: [...blocks], registration: null };
  const closed = registrationClosed(event, now);
  const base = { closed, closesAt: registration.closesAt ?? null };
  if (registration.kind === 'link')
    return {
      blocks: [...blocks],
      registration: { ...base, kind: 'link', url: closed ? null : registration.url, blockId: null },
    };
  const { formId } = registration;
  const placed = blocks.find(
    (b) => (b.type === 'form' || b.type === 'signup-form') && b.props.formId === formId
  );
  return {
    blocks: placed
      ? [...blocks]
      : [
          ...blocks,
          {
            id: REGISTRATION_HEADING,
            type: 'heading',
            version: 1,
            props: { text: { [locale]: t(locale, 'content.event.registration') } },
          },
          { id: REGISTRATION_FORM, type: 'signup-form', version: 1, props: { formId } },
        ],
    registration: {
      ...base,
      kind: 'form',
      url: null,
      blockId: placed?.id ?? REGISTRATION_HEADING,
    },
  };
}

/** The event pages that name this form, in the latest or, with `live`, a published revision. */
async function eventsWith(ctx: TransactionContext, formId: string, live: boolean) {
  const page = await ctx.content.find(
    { ref: { type: 'form', id: formId }, live, type: 'page' },
    null,
    LOOKED_AT
  );
  return page.rows.map((row) => row.item).filter((item) => item.profile === 'event');
}

/** What an item publishes in `locale`, else in its default locale, else in any. */
async function publishedDocument(ctx: TransactionContext, item: ItemRecord, locale: string) {
  const live = item.publication.filter((s) => s.publishedRevisionId);
  const state =
    live.find((s) => s.locale === locale) ??
    live.find((s) => s.locale === item.defaultLocale) ??
    live[0];
  return state ? (await ctx.content.revision(item.id, state.publishedRevisionId!))?.document : null;
}

/**
 * Whether the form belongs to a published event, and whether that takes registrations now; null
 * for every other form. A draft closes nothing.
 */
export async function formRegistration(
  ctx: TransactionContext,
  formId: string,
  locale: string
): Promise<{ itemId: string; closed: boolean } | null> {
  for (const item of await eventsWith(ctx, formId, true)) {
    const doc = await publishedDocument(ctx, item, locale);
    const event = doc && eventOf(doc);
    if (!doc || !event || formOf(doc) !== formId) continue;
    const { timeZone } = (await ctx.siteSettings.general()).value;
    return {
      itemId: item.id,
      closed: registrationClosed(event, wallClock(ctx.clock.now(), timeZone)),
    };
  }
  return null;
}

/** Refuses a submission to an event that no longer takes registrations. */
export async function assertRegistrationOpen(
  ctx: TransactionContext,
  formId: string,
  locale: string
): Promise<void> {
  if ((await formRegistration(ctx, formId, locale))?.closed)
    throw new UseCaseError('conflict', 'registration for this event is closed', [
      { path: 'formId', message: 'event.registration-closed' },
    ]);
}

const PATH = 'event.registration.formId';

/** The form exists and is of a kind an event can use: checked on every save and publish. */
export async function registrationFormIssues(
  ctx: TransactionContext,
  doc: ContentDocument
): Promise<Issue[]> {
  const formId = formOf(doc);
  if (!formId) return [];
  const form = await ctx.forms.findById(formId);
  if (!form) return [{ path: PATH, message: 'content.event.registration-form-unknown' }];
  return REGISTRATION_KINDS.includes(form.kind)
    ? []
    : [{ path: PATH, message: 'content.event.registration-form-kind' }];
}

/**
 * One form belongs to one event, so the list of its submissions is that event's participants.
 * `itemId` is null for an item that is not stored yet. The form's row lock makes two saves wait
 * for each other.
 */
export async function assertOneEventPerForm(
  ctx: TransactionContext,
  doc: ContentDocument,
  itemId: string | null
): Promise<void> {
  const formId = formOf(doc);
  if (!formId) return;
  await ctx.forms.lock(formId);
  for (const live of [false, true])
    for (const item of await eventsWith(ctx, formId, live)) {
      if (item.id === itemId) continue;
      const revisions = live
        ? item.publication.flatMap((s) => s.publishedRevisionId ?? [])
        : [item.latestRevisionId];
      for (const id of new Set(revisions)) {
        const other = (await ctx.content.revision(item.id, id))?.document;
        if (other && formOf(other) === formId)
          throw new UseCaseError('invalid_input', 'another event uses this form', [
            {
              path: PATH,
              message: 'content.event.registration-form-taken',
              params: { title: item.title[item.defaultLocale] ?? item.slug },
            },
          ]);
      }
    }
}

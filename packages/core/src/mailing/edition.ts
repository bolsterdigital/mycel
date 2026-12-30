// Sending an article as a newsletter (ADR 010 rules 6 to 9, ADR 012 rule 5, ADR 018 rule 4).
// `mailing.edition.send` makes an edition: per locale asked for, the revision that is published
// in that locale now, rendered once through the `EmailRenderer` and stored as it is. From then on
// nothing reads the article again: every recipient gets the stored mail of their locale, and a
// correction on the site changes no edition. A second send of the same article is a new edition.
//
// The send itself only records and plans. It writes the edition, publishes `mailing.edition.sent`
// (ids only, with the edition's id as the event's, so the per-recipient intents of ADR 019 rule 6
// hang off one outbox event) and plans the delivery job in the same transaction. The job hands
// the recipients to the provider (edition-delivery.ts); consent is read there, per recipient, at
// the moment of sending (ADR 019 rule 5), not here.
//
// What can be sent is what a visitor can read: a published locale of an article with
// `delivery.email`, public (ADR 016: a restricted article is not mailed). `mailing.edition.get`
// shows exactly that mail without sending, and `mailing.edition.test` sends it to the operator's
// own address only. With an `editionId`, `get` shows a sent edition as it went out instead, and
// `mailing.edition.list` names an item's editions: when, to which list, to how many.
//
// `site` (name, root URL, default locale) comes from the caller, as for `mailing.email.get`: the
// admin derives it on the server from the tenant and its primary hostname, never from a form.
// Deriving it here would need the platform's URL mode in core for no gain on that path.
//
// Rejected: rendering per recipient at delivery (recipients of one send would get different mail
// when the article is corrected meanwhile, against rule 4), one edition per locale (a
// subscriber would then get the mail once per locale), and sending from inside the request (a
// list of thousands would hold the transaction, and a provider timeout would undo the edition).

import { z } from 'zod';
import { requireEntitled, withinLimit } from '../entitlements/guards.js';
import { notFound, UseCaseError } from '../errors.js';
import { Locale } from '../i18n/locale.js';
import { t } from '../i18n/index.js';
import { jobKey } from '../jobs/types.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { exampleId } from '../util/ids.js';
import { iso } from '../util/date.js';
import { statusOf } from '../content/lifecycle.js';
import { can } from '../principal.js';
import { assertPublishable, publishItem, unpublishItem } from '../content/service.js';
import type { ItemRecord } from '../content/ports.js';
import { emailDocument, EmailSite, UNSUBSCRIBE_PLACEHOLDER, withUnsubscribeUrl } from './email.js';
import { storedCharts } from './images.js';
import type { MailEditionLocale } from './ports.js';
import type { Overview } from '../content/published/overview.js';
import { resolveEditionOverviews } from './edition-overviews.js';
import { ensureArchiveAddresses } from './archive.js';
import { requireBulkSender } from './domain/service.js';
import { UNSUBSCRIBE_PATH } from './unsubscribe.js';
import '../content/ports.js';
import '../entitlements/ports.js';
import '../jobs/ports.js';
import '../operators/ports.js';
import '../supporters/ports.js';
import './ports.js';

/** The outbox event of a send; its id is the edition's id. Ids only, never an address. */
export const EDITION_SENT = 'mailing.edition.sent';
export interface EditionSentProps {
  editionId: string;
  itemId: string;
  list: string;
  locales: string[];
}

/** The outbox event of a test; the address is read from the member row when it is sent. */
export const EDITION_TEST_REQUESTED = 'mailing.edition.test_requested';
export interface EditionTestProps {
  itemId: string;
  locale: string;
  operatorId: string;
  revisionId?: string;
  site: EmailSite;
}

const refuse = (issue: string, message: string, params?: Record<string, string>) =>
  new UseCaseError('conflict', message, [
    { path: '', message: issue, ...(params ? { params } : {}) },
  ]);

/**
 * One locale of an item as the mail an edition would hold, with its list. Refuses what may not be
 * mailed: anything but an article with `delivery.email`, a locale that is not published, and
 * restricted content. With `store` the mail is made to go out: its charts get their stored image,
 * which writes, so a query and a check beforehand leave it out.
 */
export async function editionLocale(
  ctx: TransactionContext,
  item: ItemRecord,
  locale: string,
  site: EmailSite,
  options: {
    /** The revision of an edition; its latest one by default. */
    revisionId?: string | undefined;
    overviews?: ReadonlyMap<string, Overview> | undefined;
    store?: boolean;
  } = {}
): Promise<MailEditionLocale & { list: string }> {
  const state = item.publication.find((s) => s.locale === locale);
  let revisionId: string;
  if (item.profile === 'edition') {
    // An edition is composed and tested as a draft. Ordinary articles retain their
    // published-revision send contract.
    revisionId = options.revisionId ?? item.latestRevisionId;
  } else {
    if (!state || statusOf(state) !== 'published' || !state.publishedRevisionId)
      throw refuse('mailing.edition.not-published', `${locale} is not published`, { locale });
    revisionId = state.publishedRevisionId;
  }
  const revision = await ctx.content.revision(item.id, revisionId);
  if (!revision) throw notFound('revision');
  const doc = revision.document;
  if (doc.type !== 'article' || !doc.delivery.email?.listId)
    throw refuse('mailing.edition.no-delivery', 'the published article names no list to mail');
  if (doc.access.level !== 'public')
    throw refuse('mailing.edition.restricted', 'restricted content is not sent by e-mail');
  if (item.profile === 'edition') await assertPublishable(ctx, doc, locale);
  const email = await emailDocument(ctx, {
    item,
    doc,
    locale,
    site,
    unsubscribe: UNSUBSCRIBE_PLACEHOLDER,
    overviews: options.overviews,
    charts: options.store
      ? storedCharts(ctx, { itemId: item.id, revisionId, locale, siteUrl: site.url })
      : undefined,
  });
  if (!email.subject)
    throw refuse('mailing.edition.no-subject', `${locale} has no subject`, { locale });
  return {
    locale,
    revisionId: revision.id,
    subject: email.subject,
    ...ctx.emailRenderer.render(email),
    list: doc.delivery.email.listId,
  };
}

/** The mail as someone who is not a recipient sees it: the footer link leads to the plain page. */
const forViewing = (mail: { html: string; text: string }, site: EmailSite) =>
  withUnsubscribeUrl(mail, `${site.url}${UNSUBSCRIBE_PATH}`);

/** The confirmed members whose address is blocked: they are not in `recipients`. */
const Skipped = z.number().int().nonnegative();

const OneLocale = z.object({ itemId: z.string().guid(), locale: Locale, site: EmailSite }).strict();
const EXAMPLE_SITE = { name: 'Probe', url: 'https://probe.example.org', defaultLocale: 'nl' };

/** One locale of a sent edition of `itemId`, as it went out; not found for anything else. */
async function sentLocale(
  ctx: TransactionContext,
  itemId: string,
  editionId: string,
  locale: string
) {
  const edition = await ctx.mailEditions.get(editionId);
  const sent = edition?.itemId === itemId && edition.locales.find((l) => l.locale === locale);
  if (!edition || !sent) throw notFound('edition');
  return {
    ...sent,
    list: edition.list,
    recipients: edition.recipients,
    skipped: edition.skipped,
  };
}

export const getEdition = defineUseCase({
  name: 'mailing.edition.get',
  kind: 'query',
  description:
    'Read the newsletter a send would make of one published locale of an article, or the latest edition draft, without sending: subject, HTML (a chart as its table, without the image the sent mail has), text part, the list, how many confirmed subscribers would get it now (`recipients`) and how many are left out because their mail bounced or they reported one (`skipped`). Refuses a locale that is not published, an article without e-mail delivery and restricted content. With `editionId`, read that sent edition of the article instead, as it went out, with the number it went to.',
  requires: 'content:read',
  input: OneLocale.extend({ editionId: z.string().guid().optional() }).strict(),
  output: z.object({
    subject: z.string(),
    html: z.string(),
    text: z.string(),
    list: z.string(),
    recipients: z.number().int().nonnegative(),
    skipped: Skipped,
    revisionId: z.string().guid(),
  }),
  examples: [
    { input: { itemId: exampleId(0x1), locale: 'nl', site: EXAMPLE_SITE } },
    {
      input: {
        itemId: exampleId(0x1),
        locale: 'nl',
        site: EXAMPLE_SITE,
        editionId: exampleId(0x2),
      },
    },
  ],
  async handler(ctx, { itemId, locale, site, editionId }) {
    if (editionId) {
      const sent = await sentLocale(ctx, itemId, editionId, locale);
      return {
        subject: sent.subject,
        ...forViewing(sent, site),
        list: sent.list,
        recipients: sent.recipients,
        skipped: sent.skipped,
        revisionId: sent.revisionId,
      };
    }
    const item = await ctx.content.get(itemId);
    if (!item) throw notFound('content item');
    const made = await editionLocale(ctx, item, locale, site);
    return {
      subject: made.subject,
      ...forViewing(made, site),
      list: made.list,
      ...(await ctx.supporters.audience(made.list)),
      revisionId: made.revisionId,
    };
  },
});

export const listEditions = defineUseCase({
  name: 'mailing.edition.list',
  kind: 'query',
  description:
    'List the newsletter editions an article was sent as, newest first: when, to which list, to how many confirmed subscribers and how many were left out, in which locales with which subject, and whether delivery reached the end of the list. No mail and no recipients.',
  requires: 'content:read',
  input: z.object({ itemId: z.string().guid() }).strict(),
  output: z.object({
    schedule: z
      .object({
        at: z.string().datetime(),
        failure: z
          .enum(['late', 'authorization', 'suspended', 'readiness', 'limit', 'failed'])
          .nullable(),
      })
      .nullable(),
    editions: z.array(
      z.object({
        id: z.string().guid(),
        list: z.string(),
        recipients: z.number().int().nonnegative(),
        skipped: Skipped,
        sentAt: z.string().datetime(),
        completedAt: z.string().datetime().nullable(),
        locales: z.array(z.object({ locale: z.string(), subject: z.string() })),
      })
    ),
  }),
  examples: [{ input: { itemId: exampleId(0x1) } }],
  async handler(ctx, { itemId }) {
    const editions = await ctx.mailEditions.forItem(itemId);
    const plan = await ctx.mailEditions.schedule(itemId);
    return {
      schedule: plan ? { at: plan.at.toISOString(), failure: plan.failure } : null,
      editions: editions.map((e) => ({
        id: e.id,
        list: e.list,
        recipients: e.recipients,
        skipped: e.skipped,
        sentAt: e.sentAt.toISOString(),
        completedAt: iso(e.completedAt),
        locales: e.locales,
      })),
    };
  },
});

export const testEdition = defineUseCase({
  name: 'mailing.edition.test',
  kind: 'command',
  description:
    "Send the newsletter of one published locale of an article (or latest edition draft) to the operator's own address, as a test: the same mail a send would make, marked as a test in the subject, to nobody else and without making an edition.",
  requires: 'mailing:send',
  effect: 'send',
  // A test goes to the address of whoever asks; a key and an agent have none.
  actors: ['operator'],
  input: OneLocale,
  output: z.object({ status: z.literal('queued') }),
  examples: [{ input: { itemId: exampleId(0x1), locale: 'nl', site: EXAMPLE_SITE } }],
  async handler(ctx, { itemId, locale, site }) {
    const { principal } = ctx;
    requireEntitled(principal, 'mailing.enabled');
    if (principal.actor.kind !== 'operator')
      throw new UseCaseError('forbidden', 'only an operator has an address to test with');
    const item = await ctx.content.get(itemId);
    if (!item) throw notFound('content item');
    // Rendered here so a refusal is the operator's answer, not a silent job.
    await editionLocale(ctx, item, locale, site);
    const props: EditionTestProps = {
      itemId,
      locale,
      operatorId: principal.actor.operatorId,
      ...(item.profile === 'edition' ? { revisionId: item.latestRevisionId } : {}),
      site,
    };
    await ctx.events.publish({
      id: ctx.ids.next(),
      type: EDITION_TEST_REQUESTED,
      tenantId: principal.tenantId,
      occurredAt: ctx.clock.now(),
      actor: principal.actor,
      props: { ...props },
    });
    return { status: 'queued' as const };
  },
});

export const SendEditionInput = z
  .object({
    itemId: z.string().guid(),
    locales: z
      .array(Locale)
      .min(1)
      .max(20)
      .refine((l) => new Set(l).size === l.length, 'mailing.edition.locales.duplicate'),
    site: EmailSite,
    expectedRevisionId: z.string().guid().optional(),
  })
  .strict();

export const sendEdition = defineUseCase({
  name: 'mailing.edition.send',
  kind: 'command',
  description:
    "Send an article as a newsletter to every confirmed subscriber of its list, except those whose address bounced or who reported a mail (`skipped` in the answer): stores the edition (per locale the published revision and the mail made from it, unchangeable afterwards) and plans its delivery. A subscriber gets the locale they signed up in when it is among `locales`, else the site's default locale, else the first. Refuses a locale that is not published, restricted content, a send past the monthly mail limit, a site that has no verified sending domain where the installation asks for one, and every send where the installation sends no newsletters. Ordinary articles may send again; an edition profile needs the current expectedRevisionId and content:publish, sends once and publishes only when delivery.web is true.",
  requires: 'mailing:send',
  effect: 'send',
  consumes: 'mail.monthly_max',
  input: SendEditionInput,
  output: z.object({
    editionId: z.string().guid(),
    list: z.string(),
    recipients: z.number().int().nonnegative(),
    skipped: Skipped,
    locales: z.array(z.string()),
    sentAt: z.string().datetime(),
  }),
  examples: [{ input: { itemId: exampleId(0x1), locales: ['nl'], site: EXAMPLE_SITE } }],
  handler: (ctx, input) => sendEditionNow(ctx, input),
});

/** Shared atomic send for the confirmed request and the current scheduled plan. */
export async function sendEditionNow(
  ctx: TransactionContext,
  { itemId, locales, site, expectedRevisionId }: z.infer<typeof SendEditionInput>,
  scheduleId?: string
) {
  const { principal } = ctx;
  requireEntitled(principal, 'mailing.enabled');
  // Before anything is stored or published: a site that may not send bulk mail sends nothing.
  await requireBulkSender(ctx);
  const used = await ctx.usage.mailsThisMonth();
  // A tenant at its limit sends nothing, whatever the list holds; the exact count follows.
  withinLimit(ctx, 'mail.monthly_max', used);
  // Locked: two sends of one article serialise, and a publication cannot move between
  // reading the pointer and storing the edition.
  const item = await ctx.content.lock(itemId);
  if (!item) throw notFound('content item');
  if (item.profile === 'edition') {
    const schedule = await ctx.mailEditions.schedule(itemId);
    if (schedule && !schedule.failure && schedule.id !== scheduleId)
      throw refuse('mailing.edition.scheduled', 'withdraw the scheduled send first');
    // Sending an edition can publish it. Enforce the separate publication capability
    // inside the registry path, including API and MCP callers (ADR 018 rule 5).
    if (!can(principal, 'content:publish'))
      throw new UseCaseError('forbidden', 'missing capability content:publish');
    if ((await ctx.mailEditions.forItem(itemId)).length)
      throw refuse('mailing.edition.already-sent', 'duplicate the edition to send again');
    if (expectedRevisionId !== item.latestRevisionId)
      throw refuse('mailing.edition.changed', 'the edition changed after confirmation');
  }
  const revision =
    item.profile === 'edition' ? await ctx.content.revision(itemId, item.latestRevisionId) : null;
  if (revision?.document.type === 'article' && revision.document.delivery.email?.listId)
    await ensureArchiveAddresses(ctx, revision.document.delivery.email.listId, locales);
  const resolved = revision && (await resolveEditionOverviews(ctx, item, revision));
  const made = [];
  for (const locale of locales)
    made.push(
      await editionLocale(ctx, item, locale, site, {
        revisionId: resolved?.revision.id,
        overviews: resolved?.overviews.get(locale),
        store: true,
      })
    );
  const list = made[0]!.list;
  if (made.some((m) => m.list !== list))
    throw refuse('mailing.edition.lists-differ', 'the published locales name different lists');
  const { recipients, skipped } = await ctx.supporters.audience(list);
  withinLimit(ctx, 'mail.monthly_max', used, recipients);

  if (item.profile === 'edition') {
    if (!recipients) throw refuse('mailing.edition.no-recipients', 'the list has no recipients');
    if (!resolved || resolved.revision.document.type !== 'article') throw notFound('revision');
    // The item lock spans publication and the stored mail. A refusal rolls both back.
    if (resolved.revision.document.delivery.web) {
      for (const locale of locales)
        await publishItem.handler(ctx, { itemId, revisionId: resolved.revision.id, locale });
    } else {
      for (const state of item.publication)
        if (state.publishedRevisionId || state.scheduleId)
          await unpublishItem.handler(ctx, { itemId, locale: state.locale });
    }
  }

  const id = ctx.ids.next();
  const now = await storeEdition(ctx, {
    id,
    itemId,
    list,
    recipients,
    skipped,
    made: made.map(({ list: _list, ...locale }) => locale),
  });
  if (item.profile === 'edition') await ctx.mailEditions.clearSchedule(itemId);
  return { editionId: id, list, recipients, skipped, locales, sentAt: now.toISOString() };
}

/**
 * Store an edition, publish `mailing.edition.sent` with its id and plan its delivery, in the
 * caller's transaction: a send, and the announcement of a followed section or podcast (follow.ts),
 * which can leave out the members of another list.
 */
export async function storeEdition(
  ctx: TransactionContext,
  edition: {
    id: string;
    itemId: string;
    list: string;
    recipients: number;
    skipped: number;
    exceptList?: string | null;
    made: MailEditionLocale[];
  }
): Promise<Date> {
  const { id, itemId, list, recipients, skipped, exceptList = null, made } = edition;
  const now = ctx.clock.now();
  await ctx.mailEditions.insert({
    id,
    itemId,
    list,
    recipients,
    skipped,
    exceptList,
    sentAt: now,
    locales: made,
  });
  const props: EditionSentProps = {
    editionId: id,
    itemId,
    list,
    locales: made.map((m) => m.locale),
  };
  await ctx.events.publish({
    id,
    type: EDITION_SENT,
    tenantId: ctx.principal.tenantId,
    occurredAt: now,
    actor: ctx.principal.actor,
    props: { ...props },
  });
  await ctx.jobs.enqueue({
    type: 'mailing.edition.deliver',
    key: jobKey('mailing.edition.deliver', id),
    runAt: now,
    payload: { editionId: id },
  });
  return now;
}

/** The subject of a test mail, in the mail's own language. */
export const testSubject = (locale: string, subject: string): string =>
  t(locale, 'mail.edition.test.subject', { subject });

export { forViewing as editionForViewing };

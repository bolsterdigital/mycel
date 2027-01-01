// Following a section or a podcast by mail (ADR 010 rule 10), the second automation. Either can
// name a signup form; whoever joins that form's list hears of every article first published in
// the section, or every episode of the podcast, afterwards, in one short mail: section or podcast,
// title, image, lead and a button to the article. The article itself stays on the site, where the
// player and the support button are.
//
// The trigger is `content.item.first_published`. The subscriber `mailing.follow` reads the
// published revision, the follows of its podcast and its sections and their forms, records one
// announcement per article for each and stores it as an edition (ADR 018 rule 4) that the edition
// delivery sends: so throughput, each recipient's unsubscribe link, `mail.reconcile` and erasure
// are the newsletter's own, and the article's list of editions shows it. Everything happens in one
// transaction with the item locked, so whether an announcement is recorded decides "once":
//
// - a correction, a republication after unpublishing and a later translation send nothing;
// - an article first published before the follow was switched on sends nothing, so an archive
//   imported with its old dates is never mailed, and switching on is never retroactive;
// - a restricted article sends nothing (ADR 016, as for an edition and a welcome series);
// - past the monthly mail limit, to an empty list, or from a site that has no address to send
//   bulk mail from (domain/model.ts), the announcement is recorded as skipped;
// - news about a podcast is no episode and is not announced to its followers, nor is an episode
//   that appears while the podcast is off.
//
// An episode in a followed section, and an article in several, is announced to every list at that
// one moment, and to nobody twice: the podcast's followers first, then those of each section in the
// editor's order, each edition leaving out who is on a list that was told before it
// (`exceptLists`). When that leaves nobody, that section has no announcement.
//
// Switching a follow on is the send decision and needs `mailing:send` (ADR 018 rule 5): an
// editor who publishes with `content:publish` sends only to the list that someone with
// `mailing:send` named for that section or podcast, and only while it stays on.
//
// Rejected: a second delivery path beside the edition (a second throughput count and reconcile),
// rendering the whole article (the follower wants to know that there is something new; the
// newsletter is the edition of `delivery.email`), a list made per section automatically (a
// list is a consent scope with a text the editors write, ADR 010 rule 6), and announcing an episode
// to the podcast's followers alone (switching that on would silence the section's followers).

import { z } from 'zod';
import { entitled, enforcedLimit, requireEntitled } from '../entitlements/guards.js';
import { UseCaseError } from '../errors.js';
import { t } from '../i18n/index.js';
import type { DomainEvent, Subscriber, TransactionContext } from '../ports.js';
import { systemPrincipal } from '../principal.js';
import { defineUseCase } from '../registry.js';
import { iso } from '../util/date.js';
import { exampleId } from '../util/ids.js';
import { statusOf } from '../content/lifecycle.js';
import { articleProfile } from '../content/header/article-profile.js';
import type { ContentDocument } from '../content/model.js';
import type { ItemRecord } from '../content/ports.js';
import {
  CONTENT_FIRST_PUBLISHED,
  type ContentFirstPublishedProps,
} from '../content/publication/first-published.js';
import { siteUrl } from '../tenants/url.js';
import type { ConfirmationMailDeps } from './confirmation.js';
import { bulkRoute } from './domain/model.js';
import { newsletterTestSender } from './domain/sender.js';
import { storeEdition, testSubject } from './edition.js';
import type { EditionMailDeps } from './edition-delivery.js';
import {
  emailDocument,
  UNSUBSCRIBE_PLACEHOLDER,
  withUnsubscribeUrl,
  type EmailSite,
} from './email.js';
import type {
  FollowTarget,
  MailEditionLocale,
  MailFollow,
  MailFollowSkip,
  MailMessage,
} from './ports.js';
import { sendOnce, type MailSource } from './send-attempts.js';
import { UNSUBSCRIBE_PATH } from './unsubscribe.js';
import '../content/ports.js';
import '../entitlements/ports.js';
import '../forms/ports.js';
import '../supporters/ports.js';
import './ports.js';

/** Announces a newly published article to the followers of its sections and of its podcast. */
export const FOLLOW_SUBSCRIBER = 'mailing.follow';

/** An operator asked for the announcement of one article in their own inbox. */
export const FOLLOW_TEST_REQUESTED = 'mailing.follow.test_requested';
/** Sends one test announcement; the intent key is this name and the request's event id. */
export const FOLLOW_TEST_SUBSCRIBER = 'mailing.follow.test';
export interface FollowTestProps extends TargetIds {
  itemId: string;
  operatorId: string;
}

/** What is followed, as the interface names it: exactly one of the two. */
interface TargetIds {
  sectionId?: string | undefined;
  podcastId?: string | undefined;
}
const targetIds = {
  sectionId: z.string().guid().optional(),
  podcastId: z.string().guid().optional(),
};
const oneTarget = (ids: TargetIds) => !ids.sectionId !== !ids.podcastId;
const ONE_TARGET = 'mailing.follow.one-target';
const targetOf = ({ sectionId, podcastId }: TargetIds): FollowTarget =>
  podcastId ? { kind: 'podcast', id: podcastId } : { kind: 'section', id: sectionId! };
const idsOf = ({ kind, id }: FollowTarget) => ({
  sectionId: kind === 'section' ? id : null,
  podcastId: kind === 'podcast' ? id : null,
});

const refuse = (issue: string, message: string) =>
  new UseCaseError('conflict', message, [{ path: '', message: issue }]);

const FollowOut = z.object({
  /** What is followed: one of these two, the other is null. */
  sectionId: z.string().guid().nullable(),
  podcastId: z.string().guid().nullable(),
  formId: z.string().guid(),
  /** The list of the form, which the announcements go to; null when the form is gone. */
  list: z.string().nullable(),
  enabled: z.boolean(),
  enabledSince: z.string().datetime().nullable(),
  /** Confirmed members of the list now. */
  followers: z.number().int().nonnegative(),
  /** The latest article announced to these followers, sent or skipped. */
  latest: z
    .object({
      itemId: z.string().guid(),
      editionId: z.string().guid().nullable(),
      skipped: z.enum(['monthly_limit', 'no_recipients', 'no_sending_domain']).nullable(),
      at: z.string().datetime(),
    })
    .nullable(),
  updatedAt: z.string().datetime(),
});

async function view(ctx: TransactionContext, follow: MailFollow) {
  const form = await ctx.forms.findById(follow.formId);
  const latest = await ctx.mailFollows.latest(follow.target);
  return {
    ...idsOf(follow.target),
    formId: follow.formId,
    list: form?.list ?? null,
    enabled: follow.enabled,
    enabledSince: iso(follow.enabledSince),
    followers: form ? await ctx.supporters.countMembers(form.list) : 0,
    latest: latest && {
      itemId: latest.itemId,
      editionId: latest.editionId,
      skipped: latest.skipped,
      at: latest.announcedAt.toISOString(),
    },
    updatedAt: follow.updatedAt.toISOString(),
  };
}

export const listFollows = defineUseCase({
  name: 'mailing.follow.list',
  kind: 'query',
  description:
    'List the sections and podcasts that can be followed by mail: for each the signup form and its list, whether announcements are on and since when, how many confirmed followers there are and the latest article announced (or skipped, and why). No addresses.',
  requires: 'supporters:read',
  input: z.object({}).strict(),
  output: z.object({ follows: z.array(FollowOut) }),
  examples: [{ input: {} }],
  async handler(ctx) {
    const follows = [];
    for (const f of await ctx.mailFollows.list()) follows.push(await view(ctx, f));
    return { follows };
  },
});

export const updateFollow = defineUseCase({
  name: 'mailing.follow.update',
  kind: 'command',
  description:
    'Let people follow a section or a podcast by mail; give either sectionId or podcastId. Names the signup form shown on its page, whose list then gets one short mail (title, image, lead, link) for every article first published in the section, or every episode of the podcast (not its news), while this is on. Articles published before it was switched on are never mailed, nor restricted ones, nor episodes of a podcast that is off, nor any published while the site may send no newsletters (`route` of `mailing.domain.get`). Someone who follows more than one section of an article, or its podcast as well, gets one mail. Refuses an unknown section or podcast and a form that is not a signup form.',
  requires: 'mailing:send',
  input: z
    .object({ ...targetIds, formId: z.string().guid(), enabled: z.boolean() })
    .strict()
    .refine(oneTarget, ONE_TARGET),
  output: FollowOut,
  examples: [
    { input: { sectionId: exampleId(0x1), formId: exampleId(0x2), enabled: true } },
    { input: { podcastId: exampleId(0x3), formId: exampleId(0x2), enabled: true } },
  ],
  async handler(ctx, { formId, enabled, ...ids }) {
    requireEntitled(ctx.principal, 'mailing.enabled');
    const target = targetOf(ids);
    if (target.kind === 'section' && !(await ctx.sections.get(target.id)))
      throw refuse('mailing.follow.no-section', 'unknown section');
    if (target.kind === 'podcast' && !(await ctx.podcasts.get(target.id)))
      throw refuse('mailing.follow.no-podcast', 'unknown podcast');
    const form = await ctx.forms.findById(formId);
    if (!form || form.kind !== 'signup')
      throw refuse('mailing.follow.not-signup', 'the form is not a signup form');
    const now = ctx.clock.now();
    const existing = await ctx.mailFollows.get(target);
    const follow: MailFollow = {
      target,
      formId,
      enabled,
      // Since the latest switch from off to on: what was published while it was off stays unsent.
      enabledSince: enabled ? (existing?.enabled ? existing.enabledSince : now) : null,
      updatedAt: now,
    };
    await ctx.mailFollows.save(follow);
    return view(ctx, follow);
  },
});

export const testFollow = defineUseCase({
  name: 'mailing.follow.test',
  kind: 'command',
  description:
    "Send the announcement of one published article in a section, or one published episode of a podcast, to the operator's own address, as a test: the mail a follower would get, marked as a test in the subject, in the site's default locale where the article has it. Sends to nobody else and records nothing. Give either sectionId or podcastId. Refuses an article that is not in it or cannot be mailed.",
  requires: 'mailing:send',
  effect: 'send',
  // A test goes to the address of whoever asks; a key and an agent have none.
  actors: ['operator'],
  input: z
    .object({ ...targetIds, itemId: z.string().guid() })
    .strict()
    .refine(oneTarget, ONE_TARGET),
  output: z.object({ status: z.literal('queued') }),
  examples: [{ input: { sectionId: exampleId(0x1), itemId: exampleId(0x2) } }],
  async handler(ctx, { itemId, ...ids }) {
    const { principal } = ctx;
    requireEntitled(principal, 'mailing.enabled');
    if (principal.actor.kind !== 'operator')
      throw new UseCaseError('forbidden', 'only an operator has an address to test with');
    const item = await ctx.content.get(itemId);
    if (!item || !(await announceable(ctx, item, targetOf(ids))).length)
      throw refuse('mailing.follow.not-mailable', 'the article cannot be announced here');
    const props: FollowTestProps = { ...ids, itemId, operatorId: principal.actor.operatorId };
    await ctx.events.publish({
      id: ctx.ids.next(),
      type: FOLLOW_TEST_REQUESTED,
      tenantId: principal.tenantId,
      occurredAt: ctx.clock.now(),
      actor: principal.actor,
      props: { ...props },
    });
    return { status: 'queued' as const };
  },
});

type Announceable = { locale: string; revisionId: string; doc: ContentDocument };

/** Whether `doc` is what the followers of `target` asked to hear of. */
const concerns = (doc: ContentDocument, { kind, id }: FollowTarget): boolean =>
  doc.type === 'article' &&
  (kind === 'section'
    ? doc.sectionIds.includes(id)
    : doc.podcast?.kind === 'episode' && doc.podcast.podcastId === id);

/**
 * The published locales of `item` that may be announced to the followers of `target`: an article,
 * public, whose published revision stands in that section or is an episode of that podcast.
 */
async function announceable(
  ctx: TransactionContext,
  item: ItemRecord,
  target: FollowTarget
): Promise<Announceable[]> {
  if (item.type !== 'article' || item.profile === 'edition') return [];
  const out: Announceable[] = [];
  for (const state of item.publication) {
    if (statusOf(state) !== 'published' || !state.publishedRevisionId) continue;
    const revision = await ctx.content.revision(item.id, state.publishedRevisionId);
    const doc = revision?.document;
    if (!doc || !concerns(doc, target)) continue;
    if (doc.type !== 'article' || doc.access.level !== 'public') continue;
    out.push({ locale: state.locale, revisionId: revision.id, doc });
  }
  return out;
}

type MailTenant = { name: string; slug: string; defaultLocale: string };

async function emailSite(
  ctx: TransactionContext,
  deps: Pick<ConfirmationMailDeps, 'platform'>,
  tenant: MailTenant
): Promise<EmailSite> {
  const primaryHostname = (await ctx.hostnames.primary())?.hostname ?? null;
  return {
    name: tenant.name,
    url: siteUrl({ slug: tenant.slug, primaryHostname }, deps.platform, ''),
    defaultLocale: tenant.defaultLocale,
  };
}

/**
 * The announcement of one locale: the article's hero image, title and lead, and a panel naming
 * the section or podcast with one button to the article. The subject names it too.
 */
export async function followMail(
  ctx: TransactionContext,
  input: {
    item: ItemRecord;
    doc: ContentDocument;
    locale: string;
    site: EmailSite;
    target: FollowTarget;
  }
): Promise<{ subject: string; html: string; text: string }> {
  const { item, doc, locale, site, target } = input;
  const episode = target.kind === 'podcast';
  const followed = await (episode ? ctx.podcasts : ctx.sections).get(target.id);
  const name = followed
    ? (followed.title[locale] ?? followed.title[site.defaultLocale] ?? followed.slug)
    : site.name;
  const email = await emailDocument(ctx, {
    item,
    doc: { ...doc, blocks: [] },
    locale,
    site,
    unsubscribe: UNSUBSCRIBE_PLACEHOLDER,
  });
  const media = doc.type === 'article' && articleProfile(doc) === 'media';
  const subject = t(locale, 'mail.follow.subject', { name, title: email.title });
  return {
    subject,
    ...ctx.emailRenderer.render({
      ...email,
      subject,
      blocks: [
        {
          type: 'panel',
          tone: 'accent',
          label: null,
          title: t(locale, episode ? 'mail.follow.label.episode' : 'mail.follow.label', { name }),
          body: null,
          image: null,
          actions: [
            {
              label: t(
                locale,
                episode ? 'mail.follow.episode' : media ? 'mail.follow.watch' : 'mail.follow.read'
              ),
              href: email.webUrl,
            },
          ],
        },
      ],
    }),
  };
}

/**
 * Announce an article to the followers of its podcast and of its sections when this is the moment:
 * see the header for the conditions. Runs in the subscriber's transaction with the item locked.
 */
async function announce(
  ctx: TransactionContext,
  deps: Pick<ConfirmationMailDeps, 'platform'>,
  tenant: MailTenant,
  event: ContentFirstPublishedProps
): Promise<void> {
  const item = await ctx.content.lock(event.itemId);
  if (!item || item.type !== 'article') return;
  // Taken offline again before this ran: nothing is announced for it.
  const pinned = item.publication.find((s) => s.locale === event.locale)?.publishedRevisionId;
  if (!pinned) return;
  const doc = (await ctx.content.revision(item.id, pinned))?.document;
  if (doc?.type !== 'article') return;
  // One moment per article: a later locale tells nobody else, wherever the article stands by then.
  if (await ctx.mailFollows.announced(item.id)) return;
  const told: Told = { lists: [], recipients: 0 };
  if (doc.podcast?.kind === 'episode') {
    const podcast = await ctx.podcasts.get(doc.podcast.podcastId);
    if (podcast?.enabled)
      await tell(ctx, deps, tenant, event, item, { kind: 'podcast', id: podcast.id }, told);
  }
  for (const id of doc.sectionIds)
    await tell(ctx, deps, tenant, event, item, { kind: 'section', id }, told);
}

/** What the editions of this moment reach so far: each next one leaves those lists out. */
type Told = { lists: string[]; recipients: number };

/** The announcement to the followers of one target; an edition it stores is added to `told`. */
async function tell(
  ctx: TransactionContext,
  deps: Pick<ConfirmationMailDeps, 'platform'>,
  tenant: MailTenant,
  event: ContentFirstPublishedProps,
  item: ItemRecord,
  target: FollowTarget,
  told: Told
): Promise<void> {
  const follow = await ctx.mailFollows.get(target);
  if (!follow?.enabled || !follow.enabledSince) return;
  // Strictly after switching on: a publication in the same instant was not meant for it.
  if (new Date(event.firstPublishedAt).getTime() <= follow.enabledSince.getTime()) return;
  const form = await ctx.forms.findById(follow.formId);
  if (!form || form.kind !== 'signup') return;
  const locales = await announceable(ctx, item, target);
  if (!locales.length) return;

  const now = ctx.clock.now();
  const exceptLists = [...told.lists];
  const { recipients, skipped: blocked } = await ctx.supporters.audience(form.list, exceptLists);
  // Everyone here is told already: that is no announcement, and no empty list either.
  if (!recipients && (await ctx.supporters.audience(form.list)).recipients) return;
  // The month counts what was sent, so the editions stored a moment ago are not in it yet.
  const used = (await ctx.usage.mailsThisMonth()) + told.recipients;
  const route = bulkRoute(ctx.bulkMail, await ctx.sendingDomain.get());
  const skipped: MailFollowSkip | null =
    route === 'none'
      ? 'no_sending_domain'
      : !recipients
        ? 'no_recipients'
        : used + recipients > enforcedLimit(ctx.principal, 'mail.monthly_max')
          ? 'monthly_limit'
          : null;
  const editionId = skipped ? null : ctx.ids.next();
  const recorded = await ctx.mailFollows.announce({
    itemId: item.id,
    target,
    editionId,
    skipped,
    announcedAt: now,
  });
  if (!recorded || !editionId) return;

  const site = await emailSite(ctx, deps, tenant);
  const made: MailEditionLocale[] = [];
  for (const { locale, revisionId, doc } of locales)
    made.push({
      locale,
      revisionId,
      ...(await followMail(ctx, { item, doc, locale, site, target })),
    });
  await storeEdition(ctx, {
    id: editionId,
    itemId: item.id,
    list: form.list,
    recipients,
    skipped: blocked,
    exceptLists,
    made,
  });
  told.lists.push(form.list);
  told.recipients += recipients;
}

/** Announces a newly published article in a followed section or podcast, from the outbox. */
export function followSubscriber(
  deps: Pick<ConfirmationMailDeps, 'platform' | 'tenants'> & Pick<EditionMailDeps, 'uow' | 'access'>
): Subscriber {
  return {
    name: FOLLOW_SUBSCRIBER,
    types: [CONTENT_FIRST_PUBLISHED],
    async handle(event: DomainEvent) {
      const access = await deps.access(event.tenantId);
      const principal = systemPrincipal(event.tenantId, FOLLOW_SUBSCRIBER, access);
      if (access.status === 'suspended' || !entitled(principal, 'mailing.enabled')) return;
      const tenant = await deps.tenants.findById(event.tenantId);
      if (!tenant) throw new Error(`tenant ${event.tenantId} not found`);
      const props = event.props as unknown as ContentFirstPublishedProps;
      await deps.uow.run(principal, (ctx) => announce(ctx, deps, tenant, props));
    },
  };
}

/**
 * The test announcement of `mailing.follow.test`, rendered when it is sent, to the operator who
 * asked: the default locale when the article has it, else its first announceable one. The footer
 * link leads to the plain unsubscribe page, as in a newsletter test.
 */
export function followTestMailSource(
  deps: ConfirmationMailDeps & Pick<EditionMailDeps, 'access'>
): MailSource {
  return async (event) => {
    if (event.type !== FOLLOW_TEST_REQUESTED) return null;
    const p = event.props as unknown as FollowTestProps;
    const access = await deps.access(event.tenantId);
    const principal = systemPrincipal(event.tenantId, FOLLOW_TEST_SUBSCRIBER, access);
    if (access.status === 'suspended' || !entitled(principal, 'mailing.enabled')) return null;
    const tenant = await deps.tenants.findById(event.tenantId);
    if (!tenant) throw new Error(`tenant ${event.tenantId} not found`);
    return deps.uow.run(principal, async (ctx): Promise<MailMessage | null> => {
      const member = await ctx.members.get(p.operatorId);
      const item = await ctx.content.get(p.itemId);
      if (!member || !item) return null;
      const target = targetOf(p);
      const locales = await announceable(ctx, item, target);
      const one = locales.find((l) => l.locale === tenant.defaultLocale) ?? locales[0];
      if (!one) return null;
      const site = await emailSite(ctx, deps, tenant);
      const { doc, locale } = one;
      const mail = await followMail(ctx, { item, doc, locale, site, target });
      return {
        ...(await newsletterTestSender(ctx, deps.from, tenant)),
        to: { email: member.email },
        subject: testSubject(one.locale, mail.subject),
        ...withUnsubscribeUrl(mail, `${site.url}${UNSUBSCRIBE_PATH}`),
        stream: 'transactional',
      };
    });
  };
}

/** Sends a test announcement after commit, from the outbox, once per request (`sendOnce`). */
export function followTestMailSubscriber(
  deps: ConfirmationMailDeps & Pick<EditionMailDeps, 'access'>
): Subscriber {
  const source = followTestMailSource(deps);
  return {
    name: FOLLOW_TEST_SUBSCRIBER,
    types: [FOLLOW_TEST_REQUESTED],
    async handle(event) {
      const message = await source(event);
      if (message) await sendOnce(deps, event, FOLLOW_TEST_SUBSCRIBER, message);
    },
  };
}

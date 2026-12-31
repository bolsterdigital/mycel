// The use cases of the announcement bar (ADR 045 rules 8 and 12). A draft needs `content:write`;
// switching a bar on or off, and changing or deleting one that is on, needs `content:publish`,
// because visitors see it (ADR 018 rule 5). A save names the version it was made on and an older
// one is refused; the row is locked first, then the item it leads to (rule 9).
//
// Rejected: `publishedAt` as a field of `update`, which would let a draft go live from a form that
// only meant to change a word, and merging two saves (ADR 026) for three short fields.

import { z } from 'zod';
import { notFound, UseCaseError } from '../errors.js';
import { Locale } from '../i18n/locale.js';
import type { ItemRecord } from '../content/ports.js';
import type { TransactionContext } from '../ports.js';
import { can } from '../principal.js';
import { defineUseCase } from '../registry.js';
import { exampleId } from '../util/ids.js';
import { MAX_PAGE_SIZE } from '../util/page-size.js';
import { followedOf, isOver } from './hold.js';
import {
  Announcement,
  ANNOUNCEMENT_DEFAULT_DAYS,
  AnnouncementAction,
  AnnouncementEnd,
  AnnouncementLabel,
  AnnouncementTarget,
  AnnouncementText,
  beginOf,
} from './model.js';
import {
  AnnouncementStanding,
  InheritedText,
  placeAnnouncements,
  ResolvedAnnouncement,
  targetEnd,
  type AnnouncementFacts,
} from './resolve.js';
import './ports.js';
import '../campaigns/ports.js';
import '../content/ports.js';
import '../navigation/ports.js';
import '../theme/ports.js';

const AnnouncementId = z.string().guid();
const At = z.string().datetime({ offset: true });
const DAY = 24 * 60 * 60 * 1000;

const refuse = (
  code: 'conflict' | 'invalid_input' | 'forbidden',
  path: string,
  rule: string,
  params?: Record<string, string>
) => {
  const message = `site.announcement.${rule}`;
  return new UseCaseError(code, message, [{ path, message, ...(params ? { params } : {}) }]);
};

const stamp = (at: string | Date) => new Date(at).toISOString();

/** The locked bar the caller read, or a refusal: gone, or changed since. */
async function lockOnBase(ctx: TransactionContext, id: string, baseVersion: number) {
  const bar = await ctx.announcements.lock(id);
  if (!bar) throw notFound('announcement');
  if (bar.version !== baseVersion) throw refuse('conflict', 'baseVersion', 'conflict');
  return bar;
}

/** Changing what visitors see needs the right to publish; a draft does not. */
function requireRightTo(ctx: TransactionContext, bar: Announcement) {
  if (bar.publishedAt && !can(ctx.principal, 'content:publish'))
    throw refuse('forbidden', '', 'forbidden.content-publish');
}

/** The item a bar leads to, null for an address; locked for one that is on or goes on. */
async function targetItem(
  ctx: TransactionContext,
  target: AnnouncementTarget,
  read: 'get' | 'lock'
): Promise<ItemRecord | null> {
  if (target.kind === 'url') return null;
  const item = await ctx.content[read](target.itemId);
  if (!item || item.profile === 'zone')
    throw refuse('invalid_input', 'target.itemId', 'target.unknown', { itemId: target.itemId });
  return item;
}

/** Rule 4: an end that is there to follow, or a moment after the begin. */
async function checkEnd(ctx: TransactionContext, bar: Announcement, item: ItemRecord | null) {
  if (bar.end.kind === 'target') {
    if (!item || !(await followedOf(ctx, item)))
      throw refuse('invalid_input', 'end', 'end.required');
    return;
  }
  const begin = beginOf(bar);
  if (begin && Date.parse(bar.end.at) <= Date.parse(begin))
    throw refuse('invalid_input', 'end', 'end.before-begin');
}

/** What a bar needs before visitors may see it: an address has no title to take the text from. */
function checkText(bar: Announcement) {
  if (bar.target.kind === 'url' && !Object.keys(bar.text).length)
    throw refuse('invalid_input', 'text', 'text.required');
}

/** The end of a new bar that names none: its target's while that is still ahead, else a moment. */
async function defaultEnd(
  ctx: TransactionContext,
  item: ItemRecord | null,
  begin: string
): Promise<AnnouncementEnd> {
  const followed = item && (await followedOf(ctx, item));
  if (followed && !targetEnd(followed.campaign, followed.eventStart, ctx.clock.now()).over)
    return { kind: 'target' };
  return { kind: 'at', at: stamp(new Date(Date.parse(begin) + ANNOUNCEMENT_DEFAULT_DAYS * DAY)) };
}

async function save(ctx: TransactionContext, bar: Announcement): Promise<Announcement> {
  const next = { ...bar, version: bar.version + 1, updatedAt: stamp(ctx.clock.now()) };
  await ctx.announcements.update(next);
  return next;
}

/** What a caller may write; times are kept as UTC, so both stores give the same text back. */
const Fields = {
  target: AnnouncementTarget,
  label: AnnouncementLabel,
  text: AnnouncementText,
  action: AnnouncementAction,
  startsAt: At.transform(stamp).nullable(),
  end: AnnouncementEnd.transform((end) =>
    end.kind === 'at' ? { ...end, at: stamp(end.at) } : end
  ),
};

/** A bar with where it stands in the locale that was asked for. */
const AnnouncementView = Announcement.extend({ standing: AnnouncementStanding });

/** What placing `bars` in one locale takes, in one read of each kind. */
async function factsOf(
  ctx: TransactionContext,
  bars: readonly Announcement[],
  locale: string,
  now: Date
): Promise<AnnouncementFacts> {
  const targets = bars.flatMap(({ target }) => (target.kind === 'content' ? target.itemId : []));
  const ids = [...new Set(targets)];
  return {
    locale,
    now,
    timeZone: (await ctx.siteSettings.general()).value.timeZone,
    // Bars that followed something that has ended are still among these, and a site keeps getting
    // more of them: read as little of each as decides that.
    targets: await ctx.navigation.publishedTargets(ids, locale, { anchors: false }),
    campaigns: await ctx.campaigns.byLandingItems(ids),
  };
}

/** `bars` with `also` among them, each once and as `also` has it. */
const together = (bars: readonly Announcement[], also: readonly Announcement[]) => [
  ...new Map([...bars, ...also].map((bar) => [bar.id, bar])).values(),
];

/** Every running bar of the site, and `also`, placed in one locale at one moment. */
async function placedIn(
  ctx: TransactionContext,
  locale: string,
  also: readonly Announcement[] = []
): Promise<ReturnType<typeof placeAnnouncements>> {
  const now = ctx.clock.now();
  const bars = together(await ctx.announcements.running(now), also);
  if (!bars.length) return new Map();
  return placeAnnouncements(bars, await factsOf(ctx, bars, locale, now));
}

/**
 * The bar visitors see now in a locale, or null. Apart from its use case, so a page reads it in the
 * transaction that reads its menus: every page of a site asks for both.
 */
export async function shownAnnouncement(
  ctx: TransactionContext,
  locale: string
): Promise<ResolvedAnnouncement | null> {
  const placed = [...(await placedIn(ctx, locale)).values()];
  return placed.find((p) => p.standing.state === 'showing')?.resolved ?? null;
}

async function views(ctx: TransactionContext, bars: readonly Announcement[], locale: string) {
  const placed = await placedIn(ctx, locale, bars);
  return bars.map((bar) => ({ ...bar, standing: placed.get(bar.id)!.standing }));
}

export const listAnnouncements = defineUseCase({
  name: 'site.announcement.list',
  kind: 'query',
  requires: 'content:read',
  description:
    'List the announcement bars of this site, newest first, each with where it stands in one locale: a draft, planned, showing, waiting behind the one that shows, hidden because its target is not published there, or over; and in `turns` when visitors see it from now on.',
  input: z
    .object({
      locale: Locale,
      offset: z.number().int().nonnegative().max(100_000).default(0),
      limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
    })
    .strict(),
  output: z.object({
    announcements: z.array(AnnouncementView),
    nextOffset: z.number().int().nullable(),
  }),
  examples: [{ input: { locale: 'nl' } }],
  async handler(ctx, { locale, offset, limit }) {
    const rows = await ctx.announcements.list(offset, limit + 1);
    return {
      announcements: await views(ctx, rows.slice(0, limit), locale),
      nextOffset: rows.length > limit ? offset + limit : null,
    };
  },
});

export const getAnnouncement = defineUseCase({
  name: 'site.announcement.get',
  kind: 'query',
  requires: 'content:read',
  description:
    'Read one announcement bar: its target, its own words, begin and end, whether it is on, where it stands in one locale and when visitors see it there from now on.',
  input: z.object({ announcementId: AnnouncementId, locale: Locale }).strict(),
  output: AnnouncementView,
  examples: [{ input: { announcementId: exampleId(0xb1), locale: 'nl' } }],
  async handler(ctx, { announcementId, locale }) {
    const bar = await ctx.announcements.get(announcementId);
    if (!bar) throw notFound('announcement');
    return (await views(ctx, [bar], locale))[0]!;
  },
});

export const resolveAnnouncement = defineUseCase({
  name: 'site.announcement.resolve',
  kind: 'query',
  requires: 'content:read',
  description:
    'The one announcement bar visitors see now in a locale, with its own or inherited words and its target, or null when there is none.',
  input: z.object({ locale: Locale }).strict(),
  output: z.object({ announcement: ResolvedAnnouncement.nullable() }),
  examples: [{ input: { locale: 'nl' } }],
  handler: async (ctx, { locale }) => ({ announcement: await shownAnnouncement(ctx, locale) }),
});

/** A bar as it is made: a target, and what it does not take from it. */
const NewAnnouncement = z
  .object({
    target: Fields.target,
    label: Fields.label.default({}),
    text: Fields.text.default({}),
    action: Fields.action.default({}),
    startsAt: Fields.startsAt.default(null),
    end: Fields.end.optional(),
  })
  .strict();

/** What a bar would be if it were on now, and what that does to the one visitors see. */
export const AnnouncementCheck = z.object({
  /** As visitors get it when it first shows; null when it has nothing to show in this locale. */
  announcement: ResolvedAnnouncement.nullable(),
  standing: AnnouncementStanding,
  defaults: AnnouncementStanding.pick({ endsAt: true, follows: true }).extend({
    /** Null where the target lends no title: an address, or an item not published here. */
    text: InheritedText.nullable(),
    end: AnnouncementEnd,
  }),
  showing: z
    .object({ id: AnnouncementId, text: z.string(), standing: AnnouncementStanding })
    .nullable(),
});
export type AnnouncementCheck = z.infer<typeof AnnouncementCheck>;

export const checkAnnouncement = defineUseCase({
  name: 'site.announcement.check',
  kind: 'query',
  requires: 'content:read',
  description:
    'What an announcement bar with these fields would be in one locale if it were on now, without storing anything: the bar visitors would get, when it would show, and in `defaults` the title and the end it gets without its own. `showing` is another bar that visitors see at this moment, with where that one would stand then. `announcementId` names the bar the fields are a change of. A period in which it can never show is no refusal: it has no `turns`.',
  input: NewAnnouncement.extend({ locale: Locale, announcementId: AnnouncementId.optional() }),
  output: AnnouncementCheck,
  examples: [
    {
      input: {
        locale: 'nl',
        target: { kind: 'url', href: '/steun-ons' },
        text: { nl: 'Help ons het jaar goed te beginnen' },
        startsAt: '2027-01-10T08:00:00.000Z',
      },
      note: 'When a bar that begins later would take the place of the one that shows now.',
    },
    {
      input: { locale: 'nl', target: { kind: 'content', itemId: exampleId(0x1) } },
      note: 'The words and the end that a page, article or campaign page gives its bar.',
    },
  ],
  async handler(ctx, { locale, announcementId, target, label, text, action, startsAt, end }) {
    const now = ctx.clock.now();
    const stored = announcementId ? await ctx.announcements.get(announcementId) : null;
    if (announcementId && !stored) throw notFound('announcement');
    const item = await targetItem(ctx, target, 'get');
    const publishedAt = stored?.publishedAt ?? stamp(now);
    const byItself = await defaultEnd(ctx, item, startsAt ?? publishedAt);
    // An end that has nothing (any more) to follow is no end, and the bar gets the one of a new one.
    const follows = end?.kind !== 'target' || (item && (await followedOf(ctx, item)));
    const bar: Announcement = {
      id: stored?.id ?? ctx.ids.next(),
      ...{ target, label, text, action, startsAt, publishedAt },
      end: (follows && end) || byItself,
      version: stored?.version ?? 1,
      createdAt: stored?.createdAt ?? stamp(now),
      updatedAt: stamp(now),
    };

    const running = await ctx.announcements.running(now);
    const bars = together(running, [bar]);
    // The stored target of the bar as well as the one it would get: `today` needs the first.
    const facts = await factsOf(ctx, [...running, bar], locale, now);
    const then = placeAnnouncements(bars, facts);
    const today = placeAnnouncements(running, facts);
    const plain = placeAnnouncements([{ ...bar, end: byItself }], facts).get(bar.id)!;
    const front = running.find(({ id }) => today.get(id)?.standing.state === 'showing');
    return {
      announcement: then.get(bar.id)!.resolved,
      standing: then.get(bar.id)!.standing,
      defaults: {
        text: plain.inherited,
        end: byItself,
        endsAt: plain.standing.endsAt,
        follows: plain.standing.follows,
      },
      showing:
        front && front.id !== bar.id
          ? {
              id: front.id,
              text: today.get(front.id)!.resolved!.text,
              standing: then.get(front.id)!.standing,
            }
          : null,
    };
  },
});

export const createAnnouncement = defineUseCase({
  name: 'site.announcement.create',
  kind: 'command',
  requires: 'content:write',
  consumes: null,
  description:
    'Make an announcement bar as a draft: a page, article or address it leads to and, per locale, an optional label, text and action words (the rest comes from the target). Without an end it follows a campaign or event, or runs fourteen days. Nothing shows until it is switched on.',
  input: NewAnnouncement,
  output: Announcement,
  examples: [
    {
      input: {
        target: { kind: 'url', href: '/steun-ons' },
        text: { nl: 'Help ons het jaar goed te beginnen' },
      },
      note: 'A draft that leads to an address, which needs a text of its own; it ends after fourteen days.',
    },
    {
      input: {
        target: { kind: 'content', itemId: exampleId(0x1) },
        startsAt: '2027-01-10T08:00:00.000Z',
      },
      note: 'A page, article or campaign page gives the bar its title, and a campaign or event its end.',
    },
  ],
  async handler(ctx, { target, label, text, action, startsAt, end }) {
    const now = stamp(ctx.clock.now());
    const item = await targetItem(ctx, target, 'get');
    const bar: Announcement = {
      id: ctx.ids.next(),
      target,
      label,
      text,
      action,
      startsAt,
      end: end ?? (await defaultEnd(ctx, item, startsAt ?? now)),
      publishedAt: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    await checkEnd(ctx, bar, item);
    await ctx.announcements.insert(bar);
    return bar;
  },
});

export const updateAnnouncement = defineUseCase({
  name: 'site.announcement.update',
  kind: 'command',
  requires: 'content:write',
  description:
    'Change the target, words, begin or end of an announcement bar on the version read by the caller; what is left out stays as it is. Changing one that is on also requires publishing permission.',
  input: z
    .object({
      announcementId: AnnouncementId,
      baseVersion: Announcement.shape.version,
      target: Fields.target.optional(),
      label: Fields.label.optional(),
      text: Fields.text.optional(),
      action: Fields.action.optional(),
      startsAt: Fields.startsAt.optional(),
      end: Fields.end.optional(),
    })
    .strict(),
  output: Announcement,
  examples: [
    {
      input: {
        announcementId: exampleId(0xb1),
        baseVersion: 1,
        text: { nl: 'Nog één week om te tekenen' },
      },
    },
  ],
  async handler(ctx, { announcementId, baseVersion, ...given }) {
    const current = await lockOnBase(ctx, announcementId, baseVersion);
    requireRightTo(ctx, current);
    const next: Announcement = {
      ...current,
      target: given.target ?? current.target,
      label: given.label ?? current.label,
      text: given.text ?? current.text,
      action: given.action ?? current.action,
      startsAt: given.startsAt === undefined ? current.startsAt : given.startsAt,
      end: given.end ?? current.end,
    };
    await checkEnd(
      ctx,
      next,
      await targetItem(ctx, next.target, next.publishedAt ? 'lock' : 'get')
    );
    if (next.publishedAt) checkText(next);
    return save(ctx, next);
  },
});

const Named = z
  .object({ announcementId: AnnouncementId, baseVersion: Announcement.shape.version })
  .strict();
const named = { input: { announcementId: exampleId(0xb1), baseVersion: 1 } };

export const publishAnnouncement = defineUseCase({
  name: 'site.announcement.publish',
  kind: 'command',
  requires: 'content:publish',
  effect: 'publish',
  description:
    'Switch an announcement bar on. It shows from its begin, or from now when it has none, while it is the one that began last; refused when it would be over at once.',
  input: Named,
  output: Announcement,
  examples: [named],
  async handler(ctx, { announcementId, baseVersion }) {
    const current = await lockOnBase(ctx, announcementId, baseVersion);
    if (current.publishedAt) return current;
    const now = ctx.clock.now();
    const next = { ...current, publishedAt: stamp(now) };
    const item = await targetItem(ctx, next.target, 'lock');
    if (isOver(next, item && (await followedOf(ctx, item)), now))
      throw refuse('conflict', 'end', 'over');
    await checkEnd(ctx, next, item);
    checkText(next);
    return save(ctx, next);
  },
});

export const unpublishAnnouncement = defineUseCase({
  name: 'site.announcement.unpublish',
  kind: 'command',
  requires: 'content:publish',
  effect: 'publish',
  description:
    'Switch an announcement bar off. It stays as a draft and can be switched on again; the bar that began before it shows instead, if there is one.',
  input: Named,
  output: Announcement,
  examples: [named],
  async handler(ctx, { announcementId, baseVersion }) {
    const current = await lockOnBase(ctx, announcementId, baseVersion);
    return current.publishedAt ? save(ctx, { ...current, publishedAt: null }) : current;
  },
});

export const deleteAnnouncement = defineUseCase({
  name: 'site.announcement.delete',
  kind: 'command',
  requires: 'content:write',
  description:
    'Delete an announcement bar for good; what it leads to stays. Deleting one that is on also requires publishing permission.',
  input: Named,
  output: z.object({ id: AnnouncementId }),
  examples: [named],
  async handler(ctx, { announcementId, baseVersion }) {
    requireRightTo(ctx, await lockOnBase(ctx, announcementId, baseVersion));
    await ctx.announcements.remove(announcementId);
    return { id: announcementId };
  },
});

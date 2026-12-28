// An announcement (ADR 045): one bar above the site header that says what is going on now and
// leads there. A row of its own with a target, words per locale, a begin, an end and whether it is
// on. Everything a visitor sees of it is worked out when a page is read (`resolve.ts`).
//
// Rejected: a stored state ("running", "over") that a job keeps up to date (a late worker would
// show a closed petition), and a copy of the target's title on the row (it would go stale; the
// words left empty here follow the page).

import { z } from 'zod';
import { Locale } from '../i18n/locale.js';
import { SiteHref } from '../theme/settings.js';

/** The longest words of its own, so the bar stays one line that fits a phone (rule 3). */
export const ANNOUNCEMENT_LIMITS = { label: 24, text: 80, action: 24 } as const;

/** How long a new bar runs when its target has no end to follow and none is given (rule 4). */
export const ANNOUNCEMENT_DEFAULT_DAYS = 14;

const At = z.string().datetime({ offset: true });
/** Words per locale; a locale without any inherits (rule 3). */
const words = (max: number) => z.record(Locale, z.string().trim().min(1).max(max));

/** What a bar leads to. A campaign is reached through its landing page (rule 2). */
export const AnnouncementTarget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('content'), itemId: z.string().guid() }).strict(),
  z.object({ kind: z.literal('url'), href: SiteHref }).strict(),
]);
export type AnnouncementTarget = z.infer<typeof AnnouncementTarget>;

/** `target`: while its campaign is open, or until its event starts; `at`: a moment of its own. */
export const AnnouncementEnd = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('target') }).strict(),
  z.object({ kind: z.literal('at'), at: At }).strict(),
]);
export type AnnouncementEnd = z.infer<typeof AnnouncementEnd>;

export const AnnouncementLabel = words(ANNOUNCEMENT_LIMITS.label);
export const AnnouncementText = words(ANNOUNCEMENT_LIMITS.text);
export const AnnouncementAction = words(ANNOUNCEMENT_LIMITS.action);

export const Announcement = z.object({
  id: z.string().guid(),
  target: AnnouncementTarget,
  label: AnnouncementLabel,
  text: AnnouncementText,
  action: AnnouncementAction,
  /** Null: it begins when it is switched on. */
  startsAt: At.nullable(),
  end: AnnouncementEnd,
  /** When it was switched on; null while it is a draft. */
  publishedAt: At.nullable(),
  /** What a save names as its base; every write makes it one higher. */
  version: z.number().int().positive(),
  createdAt: At,
  updatedAt: At,
});
export type Announcement = z.infer<typeof Announcement>;

/** When a bar begins: the moment it was given, else when it was switched on; null for neither. */
export const beginOf = (bar: Announcement): string | null => bar.startsAt ?? bar.publishedAt;

/** Whether an end of its own has passed; false for a bar that follows its target. */
export const pastOwnEnd = (bar: Announcement, now: Date): boolean =>
  bar.end.kind === 'at' && Date.parse(bar.end.at) <= now.getTime();

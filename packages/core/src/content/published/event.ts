// An event page's when and where in one locale (brief events-profile), as every public representation carries it:
// the item's own read (`public.ts`) and the cards of an agenda (`overview.ts`). In a module of its
// own so both can import it without importing each other.

import { dateLocale } from '../../i18n/locale.js';
import { z } from 'zod';
import { LocalDateTime, type ContentDocument } from '../model.js';

export const PublishedEvent = z.object({
  startsAt: LocalDateTime,
  endsAt: LocalDateTime.nullable(),
  location: z.string().nullable(),
  onlineUrl: z.string().url().nullable(),
  timeZone: z.string(),
});
export type PublishedEvent = z.infer<typeof PublishedEvent>;

/** The event of a document in one locale; null unless it is an event page with a start. */
export function projectEvent(
  doc: ContentDocument,
  locale: string,
  timeZone: string
): PublishedEvent | null {
  if (doc.type !== 'page' || doc.profile !== 'event' || !doc.event?.startsAt) return null;
  const { startsAt, endsAt, location, onlineUrl } = doc.event;
  return {
    startsAt,
    endsAt: endsAt ?? null,
    location: location?.[locale] ?? null,
    onlineUrl: onlineUrl ?? null,
    timeZone,
  };
}

/** One wall-clock moment, as the range below writes its start. */
export const formatEventMoment = (at: string, locale: string): string =>
  formatEventRange({ startsAt: at, endsAt: null }, locale);

/** The site's event wall clock is already local. Format the range without shifting its dates. */
export function formatEventRange(
  event: Pick<PublishedEvent, 'startsAt' | 'endsAt'>,
  locale: string,
  dateStyle: 'full' | 'medium' = 'full'
): string {
  const at = (value: string) => new Date(`${value}:00Z`);
  const format = new Intl.DateTimeFormat(dateLocale(locale), {
    dateStyle,
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  return event.endsAt && event.endsAt !== event.startsAt
    ? format.formatRange(at(event.startsAt), at(event.endsAt))
    : format.format(at(event.startsAt));
}

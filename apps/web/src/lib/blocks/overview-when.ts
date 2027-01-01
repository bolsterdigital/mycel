// The time a card shows, for every list of cards on the site. Apart from `resolve.ts`, which
// stands at its size ceiling. Rejected: a date formatted in the browser, which needs a script and
// shifts the page after load.
import { longDate, type Overview } from '@mycel/core';
import { renderEvent } from './event/render.js';

/**
 * The time an overview card shows: an event's when (as its own header writes it) and place,
 * else the first publication as a date. `event` says which of the two it is: a card that
 * names its campaign in place of the date still says when an event takes place.
 */
export function overviewWhen(
  e: Pick<Overview['entries'][number], 'date' | 'event'>,
  locale: string,
  tz: string
) {
  if (e.event) {
    const { when, where, online } = renderEvent(e.event, locale);
    return {
      date: { iso: when.iso, label: when.label },
      place: where?.text ?? online?.text ?? null,
      event: true,
    };
  }
  const at = new Date(e.date);
  return {
    date: {
      iso: new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(at),
      label: longDate(at, locale, tz),
    },
    place: null,
    event: false,
  };
}

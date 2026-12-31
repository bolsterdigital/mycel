// An event's facts as its page header and an agenda show them: when, where, online and how to
// register. Rejected: formatting in the components, which Markdown and the cards do not use.
import {
  blockAnchor,
  formatEventMoment,
  formatEventRange,
  type PublishedRegistration,
} from '@mycel/core';
import { ui } from '../../../i18n/index.js';
import type { RenderEvent } from '../model.js';

export function renderEvent(
  event: {
    startsAt: string;
    endsAt: string | null;
    location: string | null;
    onlineUrl: string | null;
    registration?: PublishedRegistration | undefined;
  },
  locale: string
): RenderEvent {
  const t = ui(locale);
  const label = formatEventRange(event, locale);
  return {
    when: { iso: event.startsAt, label, term: t('block.event.when') },
    where: event.location ? { text: event.location, term: t('block.event.where') } : null,
    online: event.onlineUrl
      ? {
          href: event.onlineUrl,
          text: new URL(event.onlineUrl).host,
          term: t('block.event.online'),
        }
      : null,
    registration: event.registration ? renderRegistration(event.registration, locale) : null,
  };
}

/** An event's registration in its header: the closing time or that it closed, and the button. */
function renderRegistration(
  registration: PublishedRegistration,
  locale: string
): NonNullable<RenderEvent['registration']> {
  const t = ui(locale);
  const { closed, closesAt, url, blockId } = registration;
  const href = url ?? (blockId ? `#${blockAnchor(blockId)}` : null);
  return {
    term: t('block.event.registration'),
    text: closed
      ? t('block.event.registrationClosed')
      : closesAt
        ? t('block.event.registrationUntil').replace('{when}', formatEventMoment(closesAt, locale))
        : null,
    action: closed || !href ? null : { label: t('block.event.register'), href },
  };
}

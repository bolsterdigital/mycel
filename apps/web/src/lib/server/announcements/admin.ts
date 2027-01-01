// The server side of the announcement bar's screens (ADR 045 rule 12): the form's fields as the
// input of the use cases, the one answer to "what would this bar be", and the steps the list and
// the form share. The form's first render and its preview ask that answer here, so the sentences
// beside the fields are the same with and without a script.
//
// An empty field means what the target or the system gives, and stays empty: nothing of a default
// is filled in or stored as the editor's own, except the end, which every bar has to have.
// Rejected: a choice "by itself or at a moment" per date (two controls for what an empty field
// already says) and a JSON route for the preview's sentences (a second read of the same answer).

import {
  AnnouncementTarget,
  can,
  isUuid,
  useCases,
  type Announcement,
  type AnnouncementCheck,
  type Principal,
} from '@mycel/core';
import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { barFacts, type BarFacts } from '#lib/admin/announcements/words.js';
import { formatFull } from '#lib/admin/format.js';
import { ui, type UiKey } from '../../../i18n/index.js';
import { failureOf, text, type ActionCopy } from '../admin/admin-actions.js';
import { adminTimeZone, requireTenantPrincipal } from '../admin/admin.js';
import { fromLocalInput, localInput } from '../content/content-admin-publication.js';
import { contentLocale, localizedEdit } from '../content/content-locale.js';
import { refusalOf } from '../http/refuse.js';
import { targetItems, type TargetOption } from '../navigation/admin.js';
import { runtime } from '../runtime.js';

/** What the form posts and its preview asks with, as the text of each field. */
const BAR_FIELDS = ['target', 'url', 'label', 'text', 'action', 'startsAt', 'endsAt'] as const;
export type BarField = (typeof BAR_FIELDS)[number];
export type BarValues = Record<BarField, string>;

/** The fields a form or an address holds; one it leaves out is empty. */
export const readBar = (read: (field: BarField) => string | null): BarValues =>
  Object.fromEntries(BAR_FIELDS.map((field) => [field, read(field) ?? ''])) as BarValues;

/** The fields of a stored bar in one locale, its moments in the zone the form reads them in. */
export function barValues(bar: Announcement, locale: string, zone: string): BarValues {
  const { target, end, startsAt } = bar;
  return {
    target: target.kind === 'content' ? target.itemId : 'url',
    url: target.kind === 'url' ? target.href : '',
    label: bar.label[locale] ?? '',
    text: bar.text[locale] ?? '',
    action: bar.action[locale] ?? '',
    startsAt: startsAt ? localInput(new Date(startsAt), zone) : '',
    endsAt: end.kind === 'at' ? localInput(new Date(end.at), zone) : '',
  };
}

type BarInput = Pick<Announcement, 'target' | 'label' | 'text' | 'action' | 'startsAt'> &
  Partial<Pick<Announcement, 'end'>>;

/** Which field a refusal is about, so the form can mark it. */
const FIELD_OF: Partial<Record<UiKey, BarField>> = {
  'admin.announcement.error.target': 'target',
  'admin.navigation.error.address': 'target',
  'admin.navigation.error.targetGone': 'target',
  'admin.announcement.error.text': 'text',
  'admin.announcement.error.begin': 'startsAt',
  'admin.announcement.error.end': 'endsAt',
  'admin.announcement.error.endBeforeBegin': 'endsAt',
  'admin.announcement.error.endRequired': 'endsAt',
  'admin.announcement.error.over': 'endsAt',
};
const barFieldOf = (error: UiKey): BarField | null => FIELD_OF[error] ?? null;

/** The instant a date field means: null when it is empty, undefined when it cannot be read. */
const moment = (value: string, zone: string): string | null | undefined =>
  value ? fromLocalInput(value, zone)?.toISOString() : null;

/**
 * The fields as a bar, with the words of `current` in other languages kept, or the sentence that
 * says which one cannot be read. Without an end of its own it has none here, and core gives it one.
 */
export function barInput(
  values: BarValues,
  { locale, zone, current }: { locale: string; zone: string; current: Announcement | null }
): BarInput | UiKey {
  const address = values.url.trim();
  const isAddress = values.target === 'url' || (!values.target && !!address);
  if (!isAddress && !values.target) return 'admin.announcement.error.target';
  const target = AnnouncementTarget.safeParse(
    isAddress ? { kind: 'url', href: address } : { kind: 'content', itemId: values.target }
  );
  if (!target.success)
    return isAddress ? 'admin.navigation.error.address' : 'admin.announcement.error.target';
  const startsAt = moment(values.startsAt, zone);
  if (startsAt === undefined) return 'admin.announcement.error.begin';
  const endsAt = moment(values.endsAt, zone);
  if (endsAt === undefined) return 'admin.announcement.error.end';
  return {
    target: target.data,
    label: localizedEdit(current?.label, locale, values.label),
    text: localizedEdit(current?.text, locale, values.text),
    action: localizedEdit(current?.action, locale, values.action),
    startsAt,
    ...(endsAt ? { end: { kind: 'at' as const, at: endsAt } } : {}),
  };
}

const COPY: ActionCopy = {
  conflict: 'admin.announcement.error.conflict',
  notFound: 'admin.announcement.error.gone',
  issues: {
    'site.announcement.target.unknown': 'admin.navigation.error.targetGone',
    'site.announcement.end.required': 'admin.announcement.error.endRequired',
    'site.announcement.end.before-begin': 'admin.announcement.error.endBeforeBegin',
    'site.announcement.text.required': 'admin.announcement.error.text',
    'site.announcement.over': 'admin.announcement.error.over',
  },
};

/** The bar to ask about: its fields, and the stored one they are a change of. */
export interface AskedBar {
  values: BarValues;
  current: Announcement | null;
  /** The language of its words. */
  locale: string;
}

/**
 * What visitors would get if the fields were saved and switched on, and what the form says about
 * them. Fields that cannot be read yet are no failure here: the sentence takes the warning's place.
 */
export async function askBar(
  principal: Principal,
  { values, current, locale }: AskedBar,
  { lang, zone, now = new Date() }: { lang: string; zone: string; now?: Date }
): Promise<{ announcement: AnnouncementCheck['announcement']; facts: BarFacts }> {
  const input = barInput(values, { locale, zone, current });
  const t = ui(lang);
  const speaker = {
    t,
    at: (iso: string) => formatFull(iso, { locale: lang, zone, weekday: true }),
    now,
  };
  let check: AnnouncementCheck | null = null;
  // An empty form is not wrong yet: it says so when it is saved.
  let refused: UiKey | null =
    typeof input === 'string' && input !== 'admin.announcement.error.target' ? input : null;
  if (typeof input !== 'string')
    try {
      check = await runtime().invoker.run(useCases.checkAnnouncement, principal, {
        ...input,
        locale,
        ...(current ? { announcementId: current.id } : {}),
      });
    } catch (e) {
      refused = failureOf(refusalOf(e), 'check', COPY).body.error;
    }
  const facts = barFacts(speaker, check, {
    address: typeof input !== 'string' && input.target.kind === 'url',
    on: !!current?.publishedAt,
    locale,
  });
  return {
    announcement: check?.announcement ?? null,
    facts: refused ? { ...facts, warning: t(refused) } : facts,
  };
}

/**
 * What a bar can lead to, by name: the newest items, and every one in `used`. A draft holds
 * nothing (ADR 045 rule 9), so what it leads to can be in the trash; the list says that and not
 * the id a menu line shows there.
 */
export async function barTargets(
  principal: Principal,
  used: readonly string[],
  locale: string,
  lang: string
): Promise<TargetOption[]> {
  const items = await targetItems(principal, used, locale);
  const label = ui(lang)('admin.announcement.trashed');
  return items.map((item) => (item.label === item.id ? { ...item, label } : item));
}

/** Why a bar that was saved is not on the site, as the address of its form carries it. */
const REFUSED = {
  over: 'admin.announcement.error.over',
  text: 'admin.announcement.error.text',
  end: 'admin.announcement.error.endRequired',
  period: 'admin.announcement.error.endBeforeBegin',
  target: 'admin.navigation.error.targetGone',
  changed: 'admin.announcement.error.conflict',
  suspended: 'admin.error.suspended',
  no: 'admin.error.forbidden',
} as const satisfies Record<string, UiKey>;
const codeOf = (error: UiKey) =>
  Object.entries(REFUSED).find(([, key]) => key === error)?.[0] ?? 'no';
/** The reason an address carries, as its sentence and the field it is about. */
export function refusedReason(
  code: string | null
): { error: UiKey; field: BarField | null } | null {
  if (!code || !Object.hasOwn(REFUSED, code)) return null;
  const error = REFUSED[code as keyof typeof REFUSED];
  return { error, field: barFieldOf(error) };
}

type BarEvent = RequestEvent<{ tenant: string; id?: string }>;

/** Who posted what, and the screens' addresses; every step below starts with it. */
async function posted(event: BarEvent) {
  const { principal, tenant } = await requireTenantPrincipal(
    event.locals,
    event.url,
    event.params.tenant
  );
  const data = await event.request.formData();
  return { principal, tenant, data, list: `/admin/${tenant.slug}/announcements` };
}

/** Switches a bar on; the way to its form with the reason when that is refused, else null. */
async function switchOn(principal: Principal, list: string, id: string, baseVersion: number) {
  try {
    await runtime().invoker.run(useCases.publishAnnouncement, principal, {
      announcementId: id,
      baseVersion,
    });
    return null;
  } catch (e) {
    const { error } = failureOf(refusalOf(e), 'publish', COPY).body;
    return `${list}/${id}?refused=${codeOf(error)}`;
  }
}

/**
 * Saves the form, and with `publish` switches the bar on. A new bar has an address of its own from
 * here on, also when switching it on is refused, so a second try never makes a second bar.
 */
export async function saveBar(event: BarEvent, publish: boolean) {
  const { principal, tenant, data, list } = await posted(event);
  const { invoker } = runtime();
  const values = readBar((field) => text(data, field));
  const locale = contentLocale(event.cookies, tenant, text(data, 'contentLocale'));
  const { zone } = await adminTimeZone(event.locals);
  const announcementId = event.params.id && isUuid(event.params.id) ? event.params.id : null;
  let saved: Announcement;
  try {
    const current = announcementId
      ? await invoker.run(useCases.getAnnouncement, principal, { announcementId, locale })
      : null;
    const input = barInput(values, { locale, zone, current });
    if (typeof input === 'string')
      return fail(400, { action: 'save', error: input, field: barFieldOf(input), values });
    if (current) {
      // Emptied, the end is the one a new bar would get.
      const end =
        input.end ??
        (
          await invoker.run(useCases.checkAnnouncement, principal, {
            ...input,
            locale,
            announcementId: current.id,
          })
        ).defaults.end;
      saved = await invoker.run(useCases.updateAnnouncement, principal, {
        ...input,
        end,
        announcementId: current.id,
        baseVersion: Number(text(data, 'baseVersion')),
      });
    } else saved = await invoker.run(useCases.createAnnouncement, principal, input);
  } catch (e) {
    const { status, body } = failureOf(refusalOf(e), 'save', COPY);
    // After a conflict the form shows what is saved now, and what this editor typed only beside
    // it: refilled, a second save would replace the other editor's bar without either seeing it.
    if (status === 409) return fail(status, { ...body, mine: values });
    return fail(status, { ...body, field: barFieldOf(body.error), values });
  }
  if (!publish) redirect(303, `${list}/${saved.id}?saved=1`);
  redirect(303, (await switchOn(principal, list, saved.id, saved.version)) ?? `${list}?on=1`);
}

/** One step on a stored bar, from its row in the list or from under its form. */
export async function stepBar(event: BarEvent, step: 'publish' | 'unpublish' | 'delete') {
  const { principal, data, list } = await posted(event);
  const announcementId = event.params.id ?? text(data, 'id');
  const baseVersion = Number(text(data, 'version'));
  if (step === 'publish')
    redirect(303, (await switchOn(principal, list, announcementId, baseVersion)) ?? `${list}?on=1`);
  const useCase = step === 'delete' ? useCases.deleteAnnouncement : useCases.unpublishAnnouncement;
  try {
    await runtime().invoker.run(useCase, principal, { announcementId, baseVersion });
  } catch (e) {
    const { status, body } = failureOf(refusalOf(e), step, COPY);
    return fail(status, body);
  }
  redirect(303, step === 'delete' ? `${list}?deleted=1` : `${event.url.pathname}?off=1`);
}

/** Whether this member may change the bar as it is: one that is on is a change of the site. */
export const mayEdit = (principal: Principal, bar: Announcement | null) =>
  can(principal, 'content:write') && (!bar?.publishedAt || can(principal, 'content:publish'));

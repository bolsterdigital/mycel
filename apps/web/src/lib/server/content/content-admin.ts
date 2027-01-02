// The document fields of the content admin (TODO #11, brief content-editor § A1) as plain form
// values and back. The edit page posts these fields only; `documentFrom` takes the revision the
// form was opened on and replaces exactly those fields, so the blocks travel along unchanged and
// a save never drops what the form does not show (ADR 020 rule 5). Both directions are pure, so a
// round trip is a unit test, and a failed post re-renders from the posted values without a read.
//
// A field left empty in a locale removes that locale's key: an empty string is not a translation.
// Taking a locale off the document removes its values everywhere in the document, blocks
// included; the revision history keeps them.
//
// The edit screen shows one locale at a time (#66 PR 4, ADR 020 rule 5): `documentFrom` with an
// `editing` locale reads only that locale's values from the form and keeps every other locale of
// every localised field exactly as the base revision has it. That is the merge which makes a
// form of one locale safe; content-admin.test.ts proves it as a property. Rejected: posting the
// other locales as hidden fields (a stale tab would write them back over a newer translation). Rejected: refusing to remove a locale that still has
// text (until #11 B there is no way to clear a block's text in the admin), and keeping the values
// (core rejects a value for a locale the document does not have).
//
// Authors and sections are picked from a bounded page of the site's directory, which need not
// hold what the document already has. So the edit page lists the document's
// own authors first, in its order, resolved one by one, and its sections even when the page lacks
// one (`withAssigned`); and `documentFrom` keeps the order of those that stay, adding new ones
// after them. A save that only changes the title then keeps both. Rejected: a hidden field
// with the ids the form did not show (a second source of truth that a stale form gets wrong too),
// and loading the whole directory (unbounded).

import {
  ARTICLE_OPTIONS,
  ARTICLE_PROFILES,
  canonicalTag,
  localizedFields,
  withFirstSection,
  type Actor,
  type ContentDocument,
  type EventDetails,
  type EventRegistration,
  type ContentDocumentInput,
} from '@mycel/core';
import { ui } from '../../../i18n/index.js';
import { LIST_FIELDS } from '../../editor/form/list-fields.js';
import { placementFrom, placementValues } from '../../admin/header-fields/placement-fields.js';
import { podcastFrom, podcastValues } from './podcast/article-link.js';

/** Form values: one string per field, a list for checkboxes and multi-selects. */
export type FormValues = Record<string, string | string[]>;

/** The values a form post carries, in the shape `valuesOf` gives. */
export function valuesFromForm(data: FormData): FormValues {
  const out: FormValues = {};
  for (const key of new Set(data.keys())) {
    const all = data.getAll(key).filter((v): v is string => typeof v === 'string');
    out[key] = LIST_FIELDS.has(key) ? all : (all[0] ?? '');
  }
  for (const key of LIST_FIELDS) out[key] ??= [];
  // A new item's title is a stand-in the field shows as placeholder (P185-79); left empty, it stays
  // what is stored instead of refusing a save that only added a block.
  const untitled = out.untitled;
  if (typeof untitled === 'string' && untitled && !String(out[`title.${untitled}`] ?? '').trim())
    out[`title.${untitled}`] = ui(untitled)('admin.content.untitled');
  return out;
}

const one = (v: FormValues, key: string): string => {
  const x = v[key];
  return typeof x === 'string' ? x : '';
};
const many = (v: FormValues, key: string): string[] => {
  const x = v[key];
  return Array.isArray(x) ? x : typeof x === 'string' && x ? [x] : [];
};

/**
 * `{ nl: 'x' }` from `title.nl` and friends; empty values are left out. With `editing`, only that
 * locale comes from the form and every other locale of `locales` keeps what `kept` has.
 */
function localized(
  v: FormValues,
  prefix: string,
  locales: readonly string[],
  editing?: { locale: string | null; kept: Partial<Record<string, string>> | undefined }
) {
  const out: Record<string, string> = {};
  for (const l of locales) {
    if (editing && l !== editing.locale) {
      const kept = editing.kept?.[l];
      if (kept !== undefined) out[l] = kept;
      continue;
    }
    const text = one(v, `${prefix}.${l}`).trim();
    if (text) out[l] = text;
  }
  return out;
}
const optional = (m: Record<string, string>) => (Object.keys(m).length ? m : undefined);

/**
 * A media picker's value: the posted id, '' for "no image", and the document's own value when
 * the form has no such field at all (a form that does not show the picker keeps the image).
 */
const image = (v: FormValues, key: string, kept: string | undefined): string | undefined =>
  key in v ? one(v, key) || undefined : kept;

/**
 * How to register, from one choice: nothing, a form by its id, or a link. The address is read
 * only beside the link it belongs to; the closing time beside either.
 */
function registrationFrom(
  v: FormValues,
  kept: EventRegistration | undefined
): EventRegistration | undefined {
  if (!('eventRegistration' in v)) return kept;
  const choice = one(v, 'eventRegistration');
  if (!choice) return undefined;
  const closesAt = one(v, 'eventRegistrationClosesAt').trim();
  const closes = closesAt ? { closesAt } : {};
  return choice === 'link'
    ? { kind: 'link', url: one(v, 'eventRegistrationUrl').trim(), ...closes }
    : { kind: 'form', formId: choice, ...closes };
}

/**
 * An event page's when and where from the form: read where the form showed the fields
 * (`eventStartsAt` posted), kept otherwise; empty fields are absent, and nothing at all is no
 * `event`. The times are the `datetime-local` values as typed: the site's wall clock.
 */
function eventFrom(
  doc: ContentDocument,
  v: FormValues,
  pick: (
    prefix: string,
    kept: Partial<Record<string, string>> | undefined
  ) => Record<string, string>
): EventDetails | undefined {
  if (doc.type !== 'page' || doc.profile !== 'event') return undefined;
  if (!('eventStartsAt' in v)) return doc.event;
  const startsAt = one(v, 'eventStartsAt').trim();
  const endsAt = one(v, 'eventEndsAt').trim();
  const location = optional(pick('eventLocation', doc.event?.location));
  const onlineUrl = one(v, 'eventOnlineUrl').trim();
  const registration = registrationFrom(v, doc.event?.registration);
  const event: EventDetails = {
    ...(startsAt ? { startsAt } : {}),
    ...(endsAt ? { endsAt } : {}),
    ...(location ? { location } : {}),
    ...(onlineUrl ? { onlineUrl } : {}),
    ...(registration ? { registration } : {}),
  };
  return Object.keys(event).length ? event : undefined;
}

type PagePresentation = NonNullable<Extract<ContentDocument, { type: 'page' }>['presentation']>;

/**
 * A page's header and layout from the form (ADR 025, amended 2026-11-23 and 2026-12-24): each read
 * where the form showed the choice, kept otherwise; `standard` and `reading` are stored as absent,
 * as on an older revision. The button only beside `split`; a text without a target or a target without a text is sent on, so the
 * save refuses it by name instead of dropping what the editor typed.
 */
function pagePresentationFrom(
  doc: ContentDocument,
  v: FormValues,
  pick: (
    prefix: string,
    kept: Partial<Record<string, string>> | undefined
  ) => Record<string, string>
): PagePresentation | undefined {
  if (doc.type !== 'page') return undefined;
  const { layout: stored, ...kept } = doc.presentation ?? {};
  const layout = 'pageLayout' in v ? one(v, 'pageLayout') : stored;
  const presentation: PagePresentation = {
    ...('headerLayout' in v ? headerFrom(kept, v, pick) : kept),
    ...(layout === 'frame' ? { layout } : {}),
  };
  return Object.keys(presentation).length ? presentation : undefined;
}

/** The header the form chose, with a split header's button. */
function headerFrom(
  stored: Pick<PagePresentation, 'action'>,
  v: FormValues,
  pick: Parameters<typeof pagePresentationFrom>[2]
): PagePresentation {
  const header = one(v, 'headerLayout');
  if (header !== 'cover' && header !== 'split') return {};
  if (header === 'cover') return { header };
  const label = optional(pick('headerActionLabel', stored.action?.label));
  const chosen = one(v, 'headerActionTarget');
  const url = one(v, 'headerActionUrl').trim();
  const target =
    chosen === 'url' || (!chosen && url)
      ? url
        ? { kind: 'url' as const, url }
        : undefined
      : chosen
        ? { kind: 'item' as const, itemId: chosen }
        : undefined;
  if (!label && !target) return { header };
  return { header, action: { label: label ?? {}, target } as PagePresentation['action'] };
}

/** The form values of a document's fields, for a fresh edit page. */
export function valuesOf(doc: ContentDocument): FormValues {
  const v: FormValues = { locales: [...doc.locales] };
  const put = (prefix: string, m: Partial<Record<string, string>> | undefined) => {
    for (const [l, text] of Object.entries(m ?? {}))
      if (text !== undefined) v[`${prefix}.${l}`] = text;
  };
  put('title', doc.title);
  put('seoTitle', doc.seo.title);
  put('seoDescription', doc.seo.description);
  if (doc.seo.noindex) v.noindex = 'on';
  if (doc.prefooter === false) v.noPrefooter = 'on';
  if (doc.announcement === false) v.noAnnouncement = 'on';
  v.dossierIds = (doc.dossiers ?? []).map((d) => d.itemId);
  if (doc.showDossier === false) v.noDossierBox = 'on';
  v.canonical = doc.seo.canonical ?? '';
  put('lead', doc.lead);
  v.heroImageId = doc.heroImageId ?? '';
  put('heroAlt', doc.heroAlt);
  v.featuredImageId = doc.featuredImageId ?? '';
  Object.assign(
    v,
    placementValues('heroPlacement', doc.heroPlacement),
    placementValues('featuredPlacement', doc.featuredPlacement)
  );
  put('featuredTitle', doc.featured?.title);
  put('featuredDescription', doc.featured?.description);
  v.shareImageId = doc.seo.imageId ?? '';
  put('shareImageAlt', doc.seo.imageAlt);
  v.level = doc.access.level;
  v.tierIds = [...(doc.access.tierIds ?? [])];
  const teaser = doc.access.teaser;
  v.teaser = typeof teaser === 'object' ? 'blocks' : teaser;
  v.teaserBlocks = typeof teaser === 'object' ? String(teaser.blocks) : '';
  if (doc.type === 'page') {
    const presentation = doc.presentation;
    v.headerLayout = presentation?.header ?? 'standard';
    v.pageLayout = presentation?.layout ?? 'reading';
    put('headerActionLabel', presentation?.action?.label);
    const target = presentation?.action?.target;
    v.headerActionTarget = target ? (target.kind === 'item' ? target.itemId : 'url') : '';
    v.headerActionUrl = target?.kind === 'url' ? target.url : '';
  }
  if (doc.type === 'page' && doc.vacancy) {
    const vacancy = doc.vacancy;
    for (const key of [
      'closesOn',
      'contract',
      'workplace',
      'country',
      'organisationId',
      'education',
      'region',
    ] as const)
      v['vacancy.' + key] = vacancy[key] ?? '';
    for (let i = 0; i < 3; i++) v['vacancy.sector' + i] = vacancy.sectors?.[i] ?? '';
    put('vacancy.location', vacancy.location);
    put('vacancy.salaryNote', vacancy.salaryNote);
    const apply = vacancy.apply;
    v['vacancy.applyUrl'] = apply && 'url' in apply ? apply.url : '';
    v['vacancy.applyEmail'] = apply && 'email' in apply ? apply.email : '';
    v['vacancy.period'] = vacancy.salary?.period ?? '';
    for (const bound of ['min', 'max'] as const) {
      const suffix = bound === 'min' ? 'Min' : 'Max';
      const salary = vacancy.salary?.[bound];
      v['vacancy.salary' + suffix] = salary === undefined ? '' : String(salary / 100);
      v['vacancy.hours' + suffix] = String(vacancy.hours?.[bound] ?? '');
    }
  }
  if (doc.type === 'page' && doc.profile === 'event') {
    v.eventStartsAt = doc.event?.startsAt ?? '';
    v.eventEndsAt = doc.event?.endsAt ?? '';
    put('eventLocation', doc.event?.location);
    v.eventOnlineUrl = doc.event?.onlineUrl ?? '';
    const registration = doc.event?.registration;
    v.eventRegistration =
      registration?.kind === 'form' ? registration.formId : (registration?.kind ?? '');
    v.eventRegistrationUrl = registration?.kind === 'link' ? registration.url : '';
    v.eventRegistrationClosesAt = registration?.closesAt ?? '';
  }
  if (doc.type === 'article') {
    put('series', doc.series);
    v.articleProfile = doc.presentation?.profile ?? '';
    for (const profile of ARTICLE_PROFILES)
      for (const key of Object.keys(ARTICLE_OPTIONS) as (keyof typeof ARTICLE_OPTIONS)[])
        v[`profile.${profile}.${key}`] = doc.presentation?.overrides?.[profile]?.[key] ?? '';
    v.headerLayout = doc.presentation?.header ?? 'standard';
    v.authorIds = [...doc.authorIds];
    v.sectionId = doc.sectionIds[0] ?? '';
    v.alsoSectionIds = doc.sectionIds.slice(1);
    Object.assign(v, podcastValues(doc));
    v.tags = doc.tags.join(', ');
    if (doc.delivery.email) {
      v.emailOn = 'on';
      v.emailList = doc.delivery.email.listId;
      put('emailSubject', doc.delivery.email.subject);
    }
  }
  return v;
}

/**
 * An article's `delivery` from the newsletter panel: read where the form showed it
 * (`emailShown`), kept otherwise. Off is no `email`; on needs a list. An empty subject in the
 * shown locale is that locale's title, as the field starts out.
 */
function deliveryFrom(
  doc: Extract<ContentDocument, { type: 'article' }>,
  v: FormValues,
  subject: Record<string, string>,
  title: Partial<Record<string, string>>,
  shown: string | null | undefined
): Extract<ContentDocument, { type: 'article' }>['delivery'] {
  if (!('emailShown' in v)) return doc.delivery;
  const { email: _email, ...delivery } = doc.delivery;
  const listId = one(v, 'emailList') || doc.delivery.email?.listId;
  if (one(v, 'emailOn') !== 'on' || !listId) return delivery;
  const filled = { ...subject };
  const named = shown ? title[shown] : undefined;
  if (shown && !filled[shown] && named) filled[shown] = named.slice(0, 200);
  return { ...delivery, email: { ...doc.delivery.email, listId, subject: filled } };
}

/**
 * `base` with the form's fields put in; the result goes to `content.item.update`, which
 * validates it. `today` dates a new correction when the form gives no date. `editing` is the one
 * locale the form shows (#66 PR 4): every other locale keeps the base's values; `null` reads no
 * locale at all (a form opened on a locale the document does not have yet); left out, the form
 * carries every locale of the document.
 */
export function documentFrom(
  base: ContentDocument,
  v: FormValues,
  today: string,
  editing?: string | null
): ContentDocumentInput {
  const chosen = many(v, 'locales');
  const locales = chosen.length ? chosen : [...base.locales];
  const doc = withoutLocales(base, locales);
  // The locale the form shows, if the document (still) has it; a locale taken off is not read.
  const shown =
    editing === undefined ? undefined : editing && locales.includes(editing) ? editing : null;
  /** The localised map under `prefix`, merged with `kept` when the form shows one locale. */
  const pick = (prefix: string, kept: Partial<Record<string, string>> | undefined) =>
    localized(v, prefix, locales, shown === undefined ? undefined : { locale: shown, kept });
  const teaser = one(v, 'teaser');
  const level = one(v, 'level') as ContentDocument['access']['level'];
  const seo: ContentDocumentInput['seo'] = { noindex: one(v, 'noindex') === 'on' };
  const seoTitle = optional(pick('seoTitle', doc.seo.title));
  const seoDescription = optional(pick('seoDescription', doc.seo.description));
  const canonical = one(v, 'canonical').trim();
  if (seoTitle) seo.title = seoTitle;
  if (seoDescription) seo.description = seoDescription;
  if (canonical) seo.canonical = canonical;
  const shareImage = image(v, 'shareImageId', doc.seo.imageId);
  if (shareImage) seo.imageId = shareImage;
  // The share image's alt (`og:image:alt`) goes with the image: no image, no alt.
  const shareImageAlt = shareImage ? optional(pick('shareImageAlt', doc.seo.imageAlt)) : undefined;
  if (shareImageAlt) seo.imageAlt = shareImageAlt;
  const heroImageId = image(v, 'heroImageId', doc.heroImageId);
  // The alt belongs to the hero (#99): read where the form showed it (`heroAltShown`), kept
  // otherwise, gone with the image. Empty means decorative (#158, Jaap 2026-11-03): no text in any
  // locale reads as no alt, because the description line now says so before and after saving. That
  // reverses sending `{}` for core to refuse (#99), which guarded a state nobody could see; core
  // still refuses `{}` from the API and MCP. `heroDecorative` is the box that removes the text of
  // every locale. A different image keeps no stored description (it described the old picture, in
  // every locale): only text typed over it counts, and without that the new image is decorative
  // until someone describes it (MY-110 B3).
  const replaced = !!heroImageId && heroImageId !== doc.heroImageId;
  const retyped = (alt: Partial<Record<string, string>>) => {
    const typed = Object.entries(alt).filter(([l, text]) => text && text !== doc.heroAlt?.[l]);
    return typed.length ? Object.fromEntries(typed) : undefined;
  };
  const heroAlt = !heroImageId
    ? undefined
    : 'heroAltShown' in v
      ? one(v, 'heroDecorative') === 'on'
        ? undefined
        : replaced
          ? retyped(pick('heroAlt', undefined))
          : optional(pick('heroAlt', doc.heroAlt))
      : replaced
        ? undefined
        : doc.heroAlt;
  const featuredImageId = image(v, 'featuredImageId', doc.featuredImageId);
  const read = (key: string) => one(v, key);
  const heroPlacement = placementFrom(read, 'heroPlacement', heroImageId, doc.heroPlacement);
  // A site-default image may be used when neither explicit document image is set. The resolver
  // also checks this binding against the effective image on every read.
  const featuredPlacement = placementFrom(
    read,
    'featuredPlacement',
    featuredImageId ??
      heroImageId ??
      (!doc.featuredImageId && !doc.heroImageId
        ? read('featuredPlacement.mediaId') || doc.featuredPlacement?.mediaId
        : undefined),
    doc.featuredPlacement
  );
  const featured = {
    title: optional(pick('featuredTitle', doc.featured?.title)),
    description: optional(pick('featuredDescription', doc.featured?.description)),
  };
  // The tier boxes are read where the form showed them (`tiersShown`), kept otherwise; none
  // ticked is no `tierIds`, which core refuses for a tier item by name.
  const tiers = 'tiersShown' in v ? many(v, 'tierIds') : (doc.access.tierIds ?? []);
  const tierIds = (level || doc.access.level) === 'tier' && tiers.length ? tiers : undefined;
  const {
    heroImageId: _hero,
    heroAlt: _heroAlt,
    featuredImageId: _featured,
    heroPlacement: _heroPlacement,
    featuredPlacement: _featuredPlacement,
    featured: _featuredTexts,
    lead: _lead,
    prefooter: _prefooter,
    announcement: _announcement,
    dossiers: _dossiers,
    showDossier: _showDossier,
    ...rest
  } = doc;
  // Read where the form showed the box (`prefooterShown`), kept otherwise.
  const noPrefooter =
    'prefooterShown' in v ? one(v, 'noPrefooter') === 'on' : doc.prefooter === false;
  const noAnnouncement =
    'announcementShown' in v ? one(v, 'noAnnouncement') === 'on' : doc.announcement === false;
  const lead = optional(pick('lead', doc.lead));
  const event = eventFrom(doc, v, pick);
  const dossiers = dossiersFrom(doc, v);
  const common = {
    ...rest,
    ...(heroImageId ? { heroImageId } : {}),
    ...(heroAlt ? { heroAlt } : {}),
    ...(featuredImageId ? { featuredImageId } : {}),
    ...(heroPlacement ? { heroPlacement } : {}),
    ...(featuredPlacement ? { featuredPlacement } : {}),
    // Absent rather than `{}` when both are empty: a stored document parses byte for byte.
    ...(featured.title || featured.description
      ? {
          featured: {
            ...(featured.title ? { title: featured.title } : {}),
            ...(featured.description ? { description: featured.description } : {}),
          },
        }
      : {}),
    ...(lead ? { lead } : {}),
    ...(noPrefooter ? { prefooter: false as const } : {}),
    ...(noAnnouncement ? { announcement: false as const } : {}),
    ...dossiers,
    locales,
    title: pick('title', doc.title),
    seo,
    // A form without the access fields (a bulk edit, an older post) keeps the document's access
    // as it is.
    access:
      'level' in v
        ? {
            level: level || doc.access.level,
            ...(tierIds ? { tierIds } : {}),
            teaser:
              teaser === 'blocks'
                ? { blocks: Number.parseInt(one(v, 'teaserBlocks'), 10) || 0 }
                : teaser === 'marker'
                  ? ('marker' as const)
                  : ('lead' as const),
          }
        : doc.access,
  };
  if (doc.type !== 'article') {
    const {
      event: _event,
      presentation: _p,
      ...page
    } = common as typeof common & {
      event?: unknown;
      presentation?: unknown;
    };
    const posted = (key: string) => one(v, 'vacancy.' + key).trim() || undefined;
    const number = (key: string, factor: number) => {
      const value = posted(key);
      if (value === undefined) return undefined;
      return factor === 100 ? Math.round(Number(value) * factor) : Number(value);
    };
    const vacancy =
      doc.profile === 'vacancy' && 'vacancy.closesOn' in v
        ? {
            sectors: [0, 1, 2].flatMap((i) => posted('sector' + i) ?? []),
            region: posted('region'),
            education: posted('education'),
            country: posted('country')?.toUpperCase(),
            closesOn: posted('closesOn'),
            contract: posted('contract'),
            workplace: posted('workplace'),
            organisationId: posted('organisationId'),
            location: optional(pick('vacancy.location', doc.vacancy?.location)),
            salaryNote: optional(pick('vacancy.salaryNote', doc.vacancy?.salaryNote)),
            hours:
              posted('hoursMin') || posted('hoursMax')
                ? { min: number('hoursMin', 1), max: number('hoursMax', 1) }
                : undefined,
            salary:
              posted('period') || posted('salaryMin') || posted('salaryMax')
                ? {
                    period: posted('period'),
                    min: number('salaryMin', 100),
                    max: number('salaryMax', 100),
                  }
                : undefined,
            apply:
              posted('applyUrl') || posted('applyEmail')
                ? {
                    ...(posted('applyUrl') ? { url: posted('applyUrl') } : {}),
                    ...(posted('applyEmail') ? { email: posted('applyEmail') } : {}),
                  }
                : undefined,
          }
        : doc.vacancy;
    const presentation = pagePresentationFrom(doc, v, pick);
    return {
      ...page,
      ...(vacancy ? { vacancy } : {}),
      ...(event ? { event } : {}),
      ...(presentation ? { presentation } : {}),
    } as ContentDocumentInput;
  }

  // A new correction is written in the locale the form shows; the stored ones stay as they are.
  const correction = localized(
    v,
    'correctionText',
    shown === undefined ? locales : shown ? [shown] : []
  );
  // A form without the choice keeps it; the default is stored as absent, as on an older revision.
  const {
    presentation: _presentation,
    series: _series,
    podcast: _podcast,
    paywall,
    ...article
  } = common as typeof common & {
    presentation?: { header?: 'standard' | 'cover' };
    series?: Partial<Record<string, string>>;
    podcast?: unknown;
    paywall?: false;
  };
  const header = 'headerLayout' in v ? one(v, 'headerLayout') : doc.presentation?.header;
  const profile = 'articleProfile' in v ? one(v, 'articleProfile') : doc.presentation?.profile;
  let presentation = doc.presentation;
  if (profile) {
    const overrides: Record<string, Record<string, string>> = {};
    for (const id of ARTICLE_PROFILES) {
      const options: Record<string, string> = {};
      for (const key of Object.keys(ARTICLE_OPTIONS) as (keyof typeof ARTICLE_OPTIONS)[]) {
        const name = `profile.${id}.${key}`;
        const value = name in v ? one(v, name) : doc.presentation?.overrides?.[id]?.[key];
        if (value) options[key] = value;
      }
      if (Object.keys(options).length) overrides[id] = options;
    }
    presentation = {
      profile: profile as (typeof ARTICLE_PROFILES)[number],
      ...(Object.keys(overrides).length ? { overrides } : {}),
    };
  } else if (
    header !== doc.presentation?.header &&
    !(header === 'standard' && !doc.presentation?.header)
  ) {
    presentation = header === 'cover' ? { header } : undefined;
  }
  const series = locales.some((locale) => `series.${locale}` in v)
    ? optional(pick('series', doc.series))
    : optional(doc.series ?? {});
  const subject = pick('emailSubject', doc.delivery.email?.subject);
  return {
    ...article,
    delivery: deliveryFrom(doc, v, subject, common.title, shown),
    ...(presentation ? { presentation } : {}),
    type: 'article',
    ...(series ? { series } : {}),
    // Only an open article stays out of the paywall message (ADR 050 rule 4): closing it here drops
    // the choice, which this form does not show and could not explain.
    ...(paywall === false && article.access.level === 'public' ? { paywall } : {}),
    authorIds: keepOrder(doc.authorIds, many(v, 'authorIds')),
    sectionIds: sectionsFrom(doc.sectionIds, v),
    ...podcastFrom(doc.podcast, v),
    tags: one(v, 'tags')
      .split(',')
      .map(canonicalTag)
      .filter((t) => t),
    corrections: Object.keys(correction).length
      ? [...doc.corrections, { date: one(v, 'correctionDate') || today, text: correction }]
      : doc.corrections,
  } as ContentDocumentInput;
}

/**
 * The chosen section first, then the ticked ones in the order they had, new ones after them. A
 * form without the boxes (`alsoSectionsShown`, a site with one section) replaces the first and
 * keeps the ones an import or the API wrote. Without a first one the ticked ones move up.
 */
function sectionsFrom(before: readonly string[], v: FormValues): string[] {
  const first = one(v, 'sectionId') || null;
  if (!('alsoSectionsShown' in v)) return withFirstSection(before, first);
  const also = keepOrder(before, many(v, 'alsoSectionIds')).filter((id) => id !== first);
  return first ? [first, ...also] : also;
}

/**
 * The dossiers and the box switch, read where the form showed them (`dossiersShown`), kept
 * otherwise. `dropDossier` is the remove button of a dossier that is no longer one: that one id
 * leaves, everything else on the form is saved as with the save button. Absent rather than empty,
 * as a stored document parses byte for byte.
 */
function dossiersFrom(
  doc: ContentDocument,
  v: FormValues
): Pick<ContentDocumentInput, 'dossiers' | 'showDossier'> {
  if (!('dossiersShown' in v))
    return {
      ...(doc.dossiers ? { dossiers: doc.dossiers } : {}),
      ...(doc.showDossier === false ? { showDossier: false as const } : {}),
    };
  const drop = one(v, 'dropDossier');
  const ids = keepOrder(
    (doc.dossiers ?? []).map((d) => d.itemId),
    many(v, 'dossierIds').filter((id) => id !== drop)
  );
  return {
    ...(ids.length ? { dossiers: ids.map((itemId) => ({ itemId })) } : {}),
    ...(one(v, 'noDossierBox') === 'on' ? { showDossier: false as const } : {}),
  };
}

/** The posted ids with those of `before` first, in `before`'s order; new ones follow as posted. */
export function keepOrder(before: readonly string[], posted: readonly string[]): string[] {
  const chosen = new Set(posted);
  const kept = before.filter((id) => chosen.has(id));
  return [...new Set([...kept, ...posted])];
}

/**
 * The choices of a picker: the document's own entries first and in its order, each from `page`
 * when the page has it or from `resolve` otherwise (`null` for one that no longer exists, shown
 * by its id so a save keeps it), then the rest of `page`.
 */
export async function withAssigned<T extends { id: string }>(
  assigned: readonly string[],
  page: readonly T[],
  resolve: (id: string) => Promise<T | null>,
  missing: (id: string) => T
): Promise<T[]> {
  const byId = new Map(page.map((x) => [x.id, x]));
  const own = await Promise.all(
    assigned.map(async (id) => byId.get(id) ?? (await resolve(id)) ?? missing(id))
  );
  const mine = new Set(assigned);
  return [...own, ...page.filter((x) => !mine.has(x.id))];
}

/** A copy of `doc` without any value for a locale outside `keep` (see the top of this file). */
export function withoutLocales(doc: ContentDocument, keep: readonly string[]): ContentDocument {
  const copy = structuredClone(doc);
  // `localizedFields` hands out the maps of `copy` itself, so deleting from them edits the copy.
  for (const field of localizedFields(copy))
    for (const l of Object.keys(field.value)) if (!keep.includes(l)) delete field.value[l];
  for (const block of copy.blocks) {
    if (!block.name) continue;
    for (const locale of Object.keys(block.name))
      if (!keep.includes(locale)) delete block.name[locale];
    if (!Object.keys(block.name).length) delete block.name;
  }
  return copy;
}

/**
 * A copy of `doc` with `to` among its locales: empty, or with every localised value of `from`
 * copied (#66 PR 4, "start the translation from nl"). Nothing else changes, so the copy is an
 * ordinary save; readiness then holds the new locale to the same fields as the others.
 */
export function withLocale(doc: ContentDocument, to: string, from: string | null): ContentDocument {
  const copy = structuredClone(doc);
  if (!copy.locales.includes(to)) copy.locales = [...copy.locales, to];
  if (from && from !== to && doc.locales.includes(from))
    for (const field of localizedFields(copy))
      if (field.value[from] !== undefined && field.value[to] === undefined)
        field.value[to] = structuredClone(field.value[from]);
  return copy;
}

/**
 * The names of the current members by operator id, and the words for an id that is not among
 * them (`actorNames` in lib/server/admin/admin.ts loads both).
 */
export interface ActorNames {
  byId: Readonly<Record<string, string>>;
  teamMember: string;
}

/**
 * Who saved a revision, in a few words. An operator is named through the current members; a
 * stored actor holds the id only (ADR 035 rule 4), so a former or erased member shows as a team
 * member, never as an address. A key shows the end of its id: a UUIDv7 starts with the time, so
 * the first characters are the same for keys made within the same minute.
 * Rejected: the key's name, which only `tenant:admin` may list and this label reaches every reader.
 */
export function actorLabel(actor: Actor, names: ActorNames): string {
  switch (actor.kind) {
    case 'operator':
      return names.byId[actor.operatorId] ?? names.teamMember;
    case 'api-key':
      return `API key ${actor.keyId.slice(-8)}`;
    case 'agent':
      return `MCP ${actor.keyId.slice(-8)}`;
    case 'system':
      return actor.job;
    default:
      return actor.kind;
  }
}

/** The rows of a diff table: short JSON per value, never a whole document. */
export function diffRows(
  changes: readonly { path: string; before?: unknown; after?: unknown }[]
): { path: string; before: string; after: string }[] {
  const show = (v: unknown): string => {
    if (v === undefined) return '';
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    return s.length > 200 ? `${s.slice(0, 199)}…` : s;
  };
  return changes.map((c) => ({ path: c.path, before: show(c.before), after: show(c.after) }));
}

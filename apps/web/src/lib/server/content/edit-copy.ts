// The edit screen's outcomes as admin copy: the notice after an action (`done` of its redirect)
// and core's issue keys on a save, a publication and a new slug. Apart from the route because
// they are tables, not behaviour. Rejected: one catalogue per front in core, which holds no copy.

import type { UiKey } from '../../../i18n/index.js';

/** The notice after a publication action, by the `done` parameter of its redirect. */
export const DONE: Record<string, UiKey> = {
  blockMoved: 'admin.block.done.moved',
  blockDuplicated: 'admin.block.done.duplicated',
  blockRemoved: 'admin.block.done.removed',
  blockRestored: 'admin.block.done.restored',
  versionRestored: 'admin.content.revisions.done',
  patternInserted: 'admin.pattern.done.inserted',
  patternSaved: 'admin.pattern.done.saved',
  heroConverted: 'admin.content.heroConversion.done',
  publish: 'admin.content.publication.done.publish',
  unpublish: 'admin.content.publication.done.unpublish',
  schedule: 'admin.content.publication.done.schedule',
  repin: 'admin.content.publication.done.schedule',
  unschedule: 'admin.content.publication.done.unschedule',
  offer: 'admin.content.review.done.offer',
  withdrawOffer: 'admin.content.review.done.withdraw',
  translationApproved: 'admin.assist.approved',
  oldAddressRemoved: 'admin.content.slug.oldRemoved',
};

/** Core's readiness and reference issues as admin copy; unknown keys get the generic line. */
export const ISSUE_COPY: Record<string, UiKey> = {
  'content.image.placement-invalid': 'admin.placement.invalid',
  'content.publish.locale-not-in-document': 'admin.content.issue.localeNotInDocument',
  'content.publish.locale-not-in-item': 'admin.content.issue.localeNotInDocument',
  'content.publish.missing-translation': 'admin.content.issue.missingTranslation',
  'content.publish.machine-translation-unreviewed': 'admin.assist.unreviewed',
  'content.publish.teaser-lead-required': 'admin.content.issue.teaserLeadRequired',
  'content.publish.episode-recording-required': 'admin.podcast.article.recordingRequired',
  'content.publish.event-start-required': 'admin.content.issue.eventStartRequired',
  'content.publish.edition-delivery-required': 'admin.content.issue.editionDeliveryRequired',
  'content.publish.alt-missing': 'admin.content.issue.altMissing',
  'content.row.few-beside-image': 'admin.block.row.fewBesideImage',
  'content.row.few-beside-title': 'admin.block.row.fewBesideTitle',
  'content.row.many-beside-image': 'admin.block.row.manyBesideImage',
  'content.reference.author-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.author-organisation': 'admin.content.issue.authorOrganisation',
  'content.reference.section-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.podcast-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.episode-audio-unknown': 'admin.podcast.audio.gone',
  'content.reference.tier-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.item-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.form-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.campaign-unknown': 'admin.content.issue.referenceUnknown',
  'content.event.registration-url-invalid': 'admin.content.error.registrationUrl',
  'content.event.registration-form-required': 'admin.content.error.registrationForm',
  'content.event.registration-form-unknown': 'admin.content.error.registrationForm',
  'content.event.registration-form-kind': 'admin.content.error.registrationForm',
  'content.event.registration-form-taken': 'admin.content.error.registrationTaken',
  'content.vacancy.unknown-facet': 'admin.content.issue.referenceUnknown',
  'content.vacancy.organisation': 'admin.content.issue.referenceUnknown',
  'content.dossier.not-a-dossier': 'admin.content.error.dossierUnavailable',
  'content.reference.media-unknown': 'admin.content.issue.referenceUnknown',
  'content.reference.media-not-image': 'admin.content.issue.mediaNotImage',
  'content.reference.media-not-document': 'admin.content.issue.mediaNotDocument',
  'content.reference.media-not-audio': 'admin.content.issue.mediaNotAudio',
  'content.schedule.not-in-future': 'admin.content.issue.notInFuture',
  'admin.content.publication.time-invalid': 'admin.content.issue.timeInvalid',
  'content.review.nothing-new': 'admin.content.issue.reviewNothingNew',
};
export const issueCopy = (message: string): UiKey =>
  ISSUE_COPY[message] ?? 'admin.content.issue.other';

/** Core's issue keys on a save, as admin copy; anything else is the generic invalid message. */
export const ISSUES: Record<string, UiKey> = {
  'content.overview.opening-pin': 'admin.block.opening.chooseOne',
  'content.overview.opening-article': 'admin.block.opening.article',
  'content.overview.opening-settings': 'admin.block.opening.settings',
  'content.vacancy.range': 'vacancy.rangeError',
  'i18n.default-not-in-locales': 'admin.content.error.defaultLocale',
  'content.sections.too-many': 'admin.content.error.sectionsTooMany',
  'content.seo.canonical.invalid': 'admin.content.error.canonical',
  'content.tag.invalid': 'admin.content.error.tag',
  'content.access.marker-needs-one-paywall': 'admin.content.error.marker',
  'content.access.paywall-without-marker': 'admin.content.error.paywallWithoutMarker',
  'content.access.teaser-too-long': 'admin.content.error.teaserTooLong',
  'content.access.tier-ids-required': 'admin.content.error.tier',
  'content.image.alt-required': 'admin.block.issue.altRequired',
  'content.image.alt-empty': 'admin.block.issue.altRequired',
  'content.event.date-invalid': 'admin.content.error.eventDate',
  'content.event.end-without-start': 'admin.content.error.eventEndWithoutStart',
  'content.event.ends-before-start': 'admin.content.error.eventEndsBeforeStart',
  'content.event.online-url-invalid': 'admin.content.error.eventOnlineUrl',
  'content.event.registration-url-invalid': 'admin.content.error.registrationUrl',
  'content.event.registration-form-required': 'admin.content.error.registrationForm',
  'content.event.registration-form-unknown': 'admin.content.error.registrationForm',
  'content.event.registration-form-kind': 'admin.content.error.registrationForm',
  'content.event.registration-form-taken': 'admin.content.error.registrationTaken',
  'content.vacancy.unknown-facet': 'admin.content.issue.referenceUnknown',
  'content.vacancy.organisation': 'admin.content.issue.referenceUnknown',
  'content.dossier.not-a-dossier': 'admin.content.error.dossierUnavailable',
  'content.dossier.too-many': 'admin.content.error.dossierTooMany',
};

/** Core's refusals of a new slug, as admin copy. */
export const SLUG_ISSUES: Record<string, UiKey> = {
  'content.slug.invalid': 'admin.content.error.slugInvalid',
  'content.slug.reserved': 'admin.content.error.slugReserved',
  'content.slug.taken': 'admin.content.error.slugTaken',
};

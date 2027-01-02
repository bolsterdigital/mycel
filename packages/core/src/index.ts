// Public surface of the domain core. Adapters and fronts import from here only (plus
// `@mycel/core/testing` for in-memory ports in tests, `@mycel/core/fake-text-model` for the
// deterministic assist model).
export * from './ports.js';
export * from './connections/ports.js';
export * from './connections/service.js';
export * from './connections/rules.js';
export * from './campaigns/model.js';
export * from './campaigns/ports.js';
export * from './campaigns/service.js';
export * from './campaigns/participants.js';
export * from './campaigns/result.js';
export * from './campaigns/arrivals.js';
export * from './campaigns/compose.js';
export * from './campaigns/card.js';
export * from './campaigns/live.js';
export * from './money/model.js';
export * from './money/ports.js';
export { dispatchRefund } from './money/refunds.js';
export { OPEN_REFUND_STATUSES, RefundAttempt, type RefundRefusal } from './money/refund-model.js';
export * from './money/service.js';
export * from './money/subscription-model.js';
export * from './money/subscriptions.js';
export * from './money/reporting/summary.js';
export * from './money/webhook.js';
export * from './money/self-service-model.js';
export * from './money/self-service.js';
export * from './money/giving-mail.js';
export * from './analytics/model.js';
export * from './analytics/arrival.js';
export * from './analytics/arrival-class.js';
export * from './analytics/eligibility.js';
export * from './analytics/ports.js';
export * from './analytics/service.js';
export * from './analytics/visits.js';
export * from './integrations/model.js';
export * from './integrations/decision.js';
export * from './integrations/ports.js';
export * from './integrations/service.js';
export * from './money/membership.js';
export * from './money/member-signin.js';
export * from './assist/ports.js';
export * from './assist/model.js';
export * from './assist/service.js';
export * from './assist/worker.js';
export * from './assist/translation.js';
export * from './assist/lead.js';
export * from './assist/headline.js';
export * from './assist/section.js';
export * from './assist/framing.js';
export * from './assist/framing-service.js';
export * from './assist/framing-worker.js';
export * from './principal.js';
export * from './registry.js';
export * from './registry-rules.js';
export * from './json-schema.js';
export * from './errors.js';
export * from './invoke.js';
export * from './use-cases.js';
export * from './i18n/index.js';
export * from './tenants/ports.js';
export * from './tenants/model.js';
export * from './tenants/url.js';
export * from './tenants/service.js';
export * from './tenants/exports.js';
export * from './tenants/platform.js';
export * from './tenants/portability.js';
export * from './tenants/removal.js';
export * from './jobs/types.js';
export * from './jobs/ports.js';
export * from './jobs/handlers.js';
export * from './content/rich-text.js';
export * from './content/markdown.js';
export * from './content/blocks.js';
export * from './content/model.js';
export { startSlug } from './content/address/slugs.js';
export * from './content/header/effective.js';
export * from './content/header/article-profile.js';
export * from './content/lifecycle.js';
export * from './content/listing.js';
export * from './content/ports.js';
export * from './content/diff.js';
export * from './content/merge/merge.js';
export * from './content/merge/save.js';
export * from './content/service.js';
export * from './content/review/review.js';
export * from './content/operations.js';
export * from './content/header/hero-conversion.js';
export * from './content/entities.js';
export * from './content/public.js';
export * from './content/published/list.js';
export * from './content/published/overview.js';
export * from './content/published/stories.js';
export * from './content/vacancy/filters.js';
export * from './content/published/event.js';
export * from './content/registration/registration.js';
export { publishedVacancy } from './content/published/vacancy.js';
export * from './content/published/dossier.js';
export * from './content/published/feed.js';
export * from './content/podcast/model.js';
export * from './content/podcast/featured.js';
export type { PodcastFeed } from './content/podcast/feed.js';
export {
  PODCAST_COVER_MIN,
  planMissingPodcastCovers,
  renderPodcastCover,
} from './content/podcast/cover.js';
export {
  EPISODE_AUDIO_PART_BYTES,
  MAX_EPISODE_AUDIO_BYTES,
  episodeAudioBlob,
  episodeAudioKeys,
  episodeAudioVersion,
  type EpisodeAudio,
  type EpisodeAudioRepository,
} from './content/podcast/episode-audio.js';
export {
  PODCAST_FILES,
  episodeEmbed,
  podcastCoverFile,
  podcastFile,
  type PodcastFile,
  type PodcastFileName,
} from './content/podcast/episodes.js';
export {
  grantEpisodeAudio,
  grantedEpisodeAudio,
  type EpisodeAudioGrant,
} from './content/podcast/play.js';
export {
  personalPodcast,
  personalPodcastFile,
  type PersonalFeed,
} from './content/podcast/personal.js';
export * from './content/published/share-card.js';
export * from './content/blocks/overview.js';
export * from './content/blocks/stories.js';
export {
  ROW_WORDS,
  rowLength,
  rowLengthWarnings,
  type RowLengthMessage,
} from './content/blocks/row.js';
export { GALLERY_ROWS } from './content/media/gallery-block.js';
export { socialConversationLinks } from './content/blocks/social-conversation.js';
export {
  CHART_SHAPES,
  CHART_SLOTS,
  CHART_TYPES,
  chartSpec,
  defaultSlot,
  seriesOf,
  type ChartTableProps,
  type ChartType,
} from './content/blocks/chart.js';
export * from './content/published/search.js';
export * from './content/published/search-facets.js';
export * from './content/patterns.js';
export * from './theme/model.js';
export * from './theme/fonts.js';
export * from './theme/contrast.js';
export * from './theme/chart-palette.js';
export * from './theme/chart-image.js';
export {
  bandBackground,
  captionForeground,
  kickerForeground,
  mixColours,
  readingPair,
} from './theme/colour.js';
export * from './theme/ports.js';
export * from './theme/presets.js';
export * from './theme/service.js';
export * from './theme/settings.js';
export * from './theme/ai-use.js';
export * from './navigation/check.js';
export * from './navigation/model.js';
export * from './navigation/prefooter.js';
export * from './navigation/ports.js';
export * from './navigation/resolve.js';
export * from './navigation/service.js';
export * from './announcements/model.js';
export * from './announcements/ports.js';
export * from './announcements/resolve.js';
export * from './announcements/service.js';
export * from './theme/assets.js';
export * from './theme/site-fonts.js';
export * from './util/page-size.js';
export { exampleId, isUuid } from './util/ids.js';
export * from './forms/model.js';
export * from './forms/confirmation/placement.js';
export * from './forms/ports.js';
export * from './forms/events.js';
export * from './forms/spam.js';
export * from './forms/proof.js';
export * from './forms/service.js';
export * from './supporters/events.js';
export * from './supporters/model.js';
export * from './supporters/ports.js';
export * from './supporters/service.js';
export * from './supporters/listing.js';
export * from './supporters/export.js';
export * from './supporters/record/model.js';
export * from './supporters/record/ports.js';
export * from './supporters/record/export.js';
export * from './supporters/timeline.js';
export * from './supporters/activity.js';
export * from './supporters/erasure.js';
export * from './supporters/erase.js';
export * from './supporters/access.js';
export * from './content/access/model.js';
export * from './content/access/service.js';
export * from './content/access/projection.js';
export * from './content/paywall/model.js';
export * from './content/paywall/service.js';
export { paywallNewsletter, paywallOffers, type PaywallOffers } from './content/paywall/offers.js';
export * from './supporters/email-key.js';
export * from './readers/model.js';
export * from './readers/ports.js';
export * from './readers/service.js';
export * from './readers/mail.js';
export * from './readers/account.js';
export * from './mailing/ports.js';
export * from './mailing/confirmation.js';
export * from './mailing/send-attempts.js';
export * from './mailing/refused/pausing-mailer.js';
export * from './mailing/refused/split-mailer.js';
export * from './mailing/service.js';
export * from './mailing/archive/reading.js';
export * from './mailing/email.js';
export * from './mailing/unsubscribe.js';
export * from './mailing/edition.js';
export * from './mailing/edition-schedule.js';
export * from './mailing/edition-delivery.js';
export * from './mailing/automation.js';
export * from './mailing/follow.js';
export * from './mailing/images.js';
export * from './mailing/outcomes/service.js';
export * from './mailing/domain/model.js';
export * from './mailing/domain/ports.js';
export * from './mailing/domain/sender.js';
export * from './mailing/domain/service.js';
export * from './content/publication/first-published.js';
export * from './operators/model.js';
export * from './operators/ports.js';
export * from './operators/service.js';
export * from './operators/mail.js';
export * from './operators/open-invitations.js';
export * from './operators/hoster-keys.js';
export * from './operators/erasure.js';
export * from './operators/session.js';
export * from './operators/authenticate.js';
export * from './operators/preferences.js';
export * from './operators/roles.js';
export * from './util/time-zone.js';
export * from './util/email.js';
export * from './util/token.js';
export * from './entitlements/model.js';
export * from './entitlements/guards.js';
export * from './entitlements/ports.js';
export * from './entitlements/service.js';
export * from './media/model.js';
export * from './media/placement.js';
export * from './media/listing.js';
export * from './media/ports.js';
export * from './media/signed-paths.js';
export * from './media/service.js';
export * from './util/bytes.js';
export * from './util/scrub.js';
export * from './util/log.js';
export * from './util/canonical-json.js';
export * from './util/csv.js';
export * from './util/csv-pages.js';
export * from './audit/model.js';
export * from './audit/ports.js';
export * from './audit/service.js';
export * from './ops/model.js';
export * from './ops/retention.js';
export * from './ops/ports.js';
export * from './ops/service.js';
export * from './ops/well-known.js';

export * from './connections/intents.js';
export * from './connections/dispatch.js';
export * from './connections/destination.js';
export * from './connections/synthetic.js';
export * from './connections/stand.js';
export * from './attention/model.js';
export * from './attention/ports.js';
export * from './attention/service.js';
export * from './results/model.js';
export * from './results/ports.js';
export * from './results/service.js';
export * from './results/closing.js';
export * from './results/milestone.js';
export * from './results/month.js';
export * from './results/report.js';
export * from './visibility/model.js';
export * from './visibility/ports.js';
export * from './visibility/service.js';
export * from './visibility/pass.js';
export * from './launch/steps.js';
export * from './launch/model.js';
export * from './launch/evaluate.js';
export * from './launch/ports.js';
export * from './launch/service.js';
export * from './starter/examples.js';
export * from './starter/model.js';
export * from './starter/ports.js';
export * from './starter/service.js';
export * from './starter/standing.js';

export * from './content/presence/model.js';
export { type PresenceView } from './content/presence/service.js';
export * from './content/bulk/model.js';
export * from './content/bulk/service.js';
export * from './content/bulk/execution.js';

export * from './forms/mail-model.js';
export * from './forms/mail-planning.js';
export * from './forms/mail-delivery.js';
export * from './content/people/model.js';
export * from './content/people/service.js';

export * from './forms/feed/model.js';
export * from './forms/feed/delivery.js';
export * from './content/people/public.js';

export * from './content/people/grid.js';
export * from './content/people/grid-block.js';

export * from './content/people/credit.js';
export * from './content/people/erasure.js';
export * from './content/people/erase.js';

export type { FieldPredicate } from './forms/fields.js';
export {
  predicateMatches,
  fieldPattern,
  URL_MAX_LENGTH,
  CUSTOM_AMOUNT_CHOICE,
  customAmountName,
} from './forms/fields.js';

export * from './connections/mailchimp/ports.js';
export * from './connections/mailchimp/service.js';
export * from './connections/mailchimp/observations.js';
export * from './connections/mailchimp/callback.js';
export * from './connections/mailchimp/destination.js';

export * from './supporters/lifecycle.js';

export { transcriptTokens } from './content/published/search.js';
export { MAX_TRANSCRIPT, type Chapter, type TranscriptCue } from './media/transcript.js';
export { VideoMetadata, videoSourceKey, type VideoUploadState } from './media/video-model.js';
export type { VideoRecord, VideoUpload } from './media/video-model.js';
export type { VideoRepository, VideoProvider, VideoProviderStatus } from './media/ports.js';
export { runVideoCreate } from './media/video-service.js';
export type {
  AudioExtractor,
  ExtractedAudio,
  VideoAudio,
  VideoAudioRepository,
} from './media/ports.js';
export {
  AUDIO_PROFILE,
  deriveVideoAudio,
  planMissingAudio,
  readyAudio,
  videoAudioFile,
  videoAudioKey,
} from './media/video-audio.js';
export {
  VideoPlacement,
  TrackKind,
  videoPresentation,
  grantVideo,
  readVideoAudio,
  readVideoTrack,
} from './media/video-playback.js';
export { LICENCE_CODES } from './media/model.js';

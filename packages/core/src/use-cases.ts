import { getMailchimpCallback } from './connections/mailchimp/callback.js';
import { inspectMailchimpAccount } from './connections/mailchimp/service.js';
import { listForms, getFormForAuthoring, createForm, updateForm } from './forms/authoring.js';
import { sendFormMailTest } from './forms/mail-test.js';
import {
  listFormSubmissions,
  getFormSubmission,
  exportFormSubmissions,
  withdrawNameConsent,
} from './forms/submissions/submissions.js';
// Every use case in the system, in one list (ADR 009). Fronts call `buildRegistry()`; nothing
// registers itself as an import side effect, so what is exposed is exactly what is listed here.

import { getFormFeeds, updateFormFeeds, testFormFeed } from './forms/feed/service.js';

import {
  getFormMailSettings,
  updateFormMailSettings,
  previewFormMail,
  getFormMailStatus,
  replayFormMail,
} from './forms/mail-service.js';

import {
  createPersonGroup,
  updatePersonGroup,
  getPersonGroup,
  listPersonGroups,
} from './content/people/service.js';

import {
  getConnectionIntent,
  listConnectionIntents,
  replayConnectionIntent,
  resolveConnectionIntent,
  testConnection,
} from './connections/intents.js';
import { resumeBulk, withdrawBulk, checkBulk } from './content/bulk/execution.js';
import { createBulk, getBulk } from './content/bulk/service.js';
import { deleteItem, listContentTrash, restoreItem } from './content/trash/service.js';
import { listAudit } from './audit/service.js';
import {
  archiveCampaign,
  closeCampaign,
  createCampaign,
  getCampaign,
  getLandingCampaign,
  listCampaigns,
  openCampaign,
  updateCampaign,
  withdrawParticipation,
} from './campaigns/service.js';
import { exportParticipations, listParticipations } from './campaigns/participants.js';
import { getCampaignArrivals } from './campaigns/arrivals.js';
import { getCampaignResult } from './campaigns/result.js';
import { composeCampaign } from './campaigns/compose.js';
import { getCampaignCard } from './campaigns/card.js';
import { getLiveCampaign } from './campaigns/live.js';
import {
  checkDonation,
  checkDonationReturn,
  createDonation,
  getDonation,
  listDonations,
} from './money/service.js';
import {
  cancelSubscription,
  getSubscription,
  listSubscriptions,
  updateSubscription,
  requestSubscriptionLink,
} from './money/subscriptions.js';
import { requestRefund } from './money/refunds.js';
import { exportDonations } from './money/reporting/export.js';
import { getDonationSummary } from './money/reporting/summary.js';
import { getOwnGifts, requestOwnGiftsLink, updateOwnGift } from './money/self-service.js';
import { requestMemberSignin } from './money/member-signin.js';
import {
  createConnection,
  disconnectConnection,
  getConnection,
  listConnections,
  pauseConnection,
  replaceConnectionCredential,
  resumeConnection,
  updateConnection,
} from './connections/service.js';
import {
  acceptSuggestion,
  dismissSuggestion,
  getAssistSettings,
  getSuggestion,
  listSuggestions,
  suggestAlt,
  suggestHeadline,
  suggestLead,
  suggestSection,
  suggestTranslation,
  updateAssistSettings,
} from './assist/service.js';
import {
  acceptPortrait,
  suggestFraming,
  suggestPortrait,
  updateVisionConsent,
} from './assist/framing-service.js';
import {
  createPerson,
  createPattern,
  deletePattern,
  createSection,
  getPerson,
  getPattern,
  getSection,
  listPeople,
  listPatterns,
  listSections,
  updatePerson,
  updatePattern,
  updateSection,
} from './content/entities.js';
import {
  findItems,
  insertBlock,
  insertPattern,
  moveBlock,
  removeBlock,
  setBlockProps,
  splitInsertBlock,
} from './content/operations.js';
import { restoreItemRevision } from './content/revisions/restore.js';
import { convertHero, getHeroConversion } from './content/header/hero-conversion.js';
import { getPublished } from './content/public.js';
import { deleteRedirect, listRedirects, resolveRedirect } from './content/address/redirects.js';
import { getPublicSection, listPublicSections } from './content/published/section.js';
import { listPublished } from './content/published/list.js';
import { getOverview } from './content/published/overview.js';
import { getFeed } from './content/published/feed.js';
import { getPublicPodcast, listPublicPodcasts } from './content/podcast/published.js';
import {
  createEpisodeAudio,
  deleteEpisodeAudio,
  getEpisodeAudio,
  uploadEpisodeAudio,
} from './content/podcast/episode-audio.js';
import { getPodcastFeed } from './content/podcast/feed.js';
import {
  createPodcast,
  deletePodcast,
  getPodcast,
  listPodcasts,
  publishPodcast,
  unpublishPodcast,
  updatePodcast,
} from './content/podcast/service.js';
import { getShareCard } from './content/published/share-card.js';
import { findPublished } from './content/published/search.js';
import { getPublicPerson, listPublicPeople } from './content/people/public.js';
import {
  approveTranslation,
  createItem,
  diffRevisions,
  getItem,
  listItems,
  listRevisions,
  publishItem,
  scheduleItem,
  unpublishItem,
  unscheduleItem,
  updateItem,
  updateSlug,
} from './content/service.js';
import { getPaywall, updatePaywall } from './content/paywall/service.js';
import { duplicateItem } from './content/duplicate/service.js';
import { listPresence, updatePresence } from './content/presence/service.js';
import { requestContentReview, withdrawContentReview } from './content/review/review.js';
import { getEntitlements, getUsage } from './entitlements/service.js';
import { getForm, submitForm } from './forms/service.js';
import { confirmSubscription, previewConfirmation } from './mailing/service.js';
import { getEmail } from './mailing/email.js';
import { confirmOptOut, previewOptOut } from './mailing/unsubscribe.js';
import { getEdition, listEditions, sendEdition, testEdition } from './mailing/edition.js';
import { scheduleEdition, unscheduleEdition } from './mailing/edition-schedule.js';
import { getArchive } from './mailing/archive.js';
import { getMailImage } from './mailing/images.js';
import { previousEditionPieces } from './mailing/edition-overviews.js';
import { getTranscript, saveTranscript, publishTranscript } from './media/transcript-service.js';
import {
  createVideo,
  checkVideo,
  resumeVideo,
  listVideos,
  deleteVideo,
} from './media/video-service.js';
import { getWatchPage, updateWatchPage } from './media/watch-page.js';
import { listAutomations, testAutomation, updateAutomation } from './mailing/automation.js';
import { listFollows, testFollow, updateFollow } from './mailing/follow.js';
import {
  addSendingDomain,
  getSendingDomain,
  removeSendingDomain,
  verifySendingDomainUseCase,
} from './mailing/domain/service.js';
import { getMailSender, updateMailSender } from './mailing/domain/sender.js';
import {
  bulkDeleteMedia,
  deleteMedia,
  getMedia,
  listMedia,
  listMediaTrash,
  restoreMedia,
  updateMedia,
  uploadMedia,
} from './media/service.js';
import {
  createKey,
  inviteMember,
  listKeys,
  listMemberNames,
  listMembers,
  removeMember,
  resendInvitation,
  revokeKey,
  updateMember,
} from './operators/service.js';
import { closeJob, getOpsStatus, retryJob, retryMail } from './ops/service.js';
import { getAttentionSummary, listAttention, updateAttentionSeenAt } from './attention/service.js';
import { getLaunchChecklist, updateLaunchStep } from './launch/service.js';
import { getResultMails, updateResultMails } from './results/service.js';
import { UseCaseRegistry, type UseCase } from './registry.js';
import { changeSupporterEmail, getSupporter } from './supporters/service.js';
import { listSupporters } from './supporters/listing.js';
import { exportSupporters } from './supporters/export.js';
import { exportSupporterRecord } from './supporters/record/export.js';
import { getSupporterTimeline } from './supporters/timeline.js';
import { getSupporterActivity } from './supporters/activity.js';
import { createAccessGrant, revokeAccessGrant } from './supporters/access.js';
import { getReaderAccount, withdrawReaderSubscription } from './readers/account.js';
import {
  createReaderPodcastFeed,
  deleteReaderPodcastFeed,
  listReaderPodcastFeeds,
} from './readers/podcast-feeds.js';
import {
  completeSignin,
  getReaderSession,
  requestSignin,
  signoutReader,
} from './readers/service.js';
import {
  createAccessTier,
  getAccessTier,
  listAccessTiers,
  updateAccessTier,
} from './content/access/service.js';
import { eraseSupporter, getSupporterErasure } from './supporters/erase.js';
import { erasePeople } from './content/people/erase.js';
import { checkThemeUseCase } from './theme/service.js';
import { getBrandAsset, putBrandAsset, removeBrandAsset } from './theme/assets.js';
import { deleteSiteFont, listSiteFonts, uploadSiteFont } from './theme/site-fonts.js';
import {
  getSiteTheme,
  updateSiteTheme,
  getSiteChrome,
  updateSiteChrome,
  getSiteGeneral,
  updateSiteGeneral,
  getSiteImages,
  updateSiteImages,
  getSiteRetention,
  updateSiteRetention,
} from './theme/settings.js';
import {
  getAnalyticsSettings,
  getAnalyticsTracker,
  updateAnalyticsSettings,
} from './analytics/service.js';
import { getSiteVisits } from './analytics/visits.js';
import {
  getIntegrationPlacement,
  getIntegrationSettings,
  updateIntegrationSettings,
} from './integrations/service.js';
import {
  addHostname,
  listHostnames,
  removeHostname,
  setPrimaryHostname,
  verifyHostnameUseCase,
} from './tenants/service.js';
import { getSiteVisibility, updateSiteVisibility } from './visibility/service.js';
import { deleteExamples, listExamples } from './starter/examples.js';
import { completeFirstSteps, listFirstSteps, updateFirstSteps } from './starter/steps.js';
import { listExports, requestExport } from './tenants/exports.js';
import {
  checkNavigationUseCase,
  getNavigation,
  publishNavigation,
  resolveNavigationUseCase,
  restoreNavigation,
  unpublishNavigation,
  updateNavigation,
} from './navigation/service.js';
import { getPrefooter } from './navigation/prefooter.js';
import {
  checkAnnouncement,
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncement,
  listAnnouncements,
  publishAnnouncement,
  resolveAnnouncement,
  unpublishAnnouncement,
  updateAnnouncement,
} from './announcements/service.js';

// The declaration of this list writes out every schema in it, up to a million characters. Over that
// the build stops with TS7056: give the largest schema that many use cases share a type with a
// name, as `ContentDocumentSchema` has.
export const useCases = {
  getMailchimpCallback,
  inspectMailchimpAccount,
  listForms,
  getFormForAuthoring,
  createForm,
  updateForm,
  listFormSubmissions,
  getFormSubmission,
  exportFormSubmissions,
  withdrawNameConsent,
  getFormFeeds,
  updateFormFeeds,
  testFormFeed,
  getFormMailSettings,
  updateFormMailSettings,
  previewFormMail,
  getFormMailStatus,
  replayFormMail,
  sendFormMailTest,
  createBulk,
  resumeBulk,
  withdrawBulk,
  checkBulk,
  getBulk,
  getConnectionIntent,
  listConnectionIntents,
  replayConnectionIntent,
  resolveConnectionIntent,
  testConnection,
  listConnections,
  getConnection,
  createConnection,
  updateConnection,
  pauseConnection,
  resumeConnection,
  disconnectConnection,
  replaceConnectionCredential,
  getAssistSettings,
  updateAssistSettings,
  suggestAlt,
  suggestTranslation,
  suggestLead,
  suggestHeadline,
  suggestFraming,
  suggestPortrait,
  acceptPortrait,
  updateVisionConsent,
  suggestSection,
  approveTranslation,
  getSuggestion,
  listSuggestions,
  dismissSuggestion,
  acceptSuggestion,
  getPublished,
  listPublished,
  getOverview,
  getFeed,
  createPodcast,
  updatePodcast,
  publishPodcast,
  unpublishPodcast,
  deletePodcast,
  getPodcast,
  listPodcasts,
  createEpisodeAudio,
  uploadEpisodeAudio,
  getEpisodeAudio,
  deleteEpisodeAudio,
  getPodcastFeed,
  getPublicPodcast,
  listPublicPodcasts,
  getShareCard,
  findPublished,
  getPublicPerson,
  listPublicPeople,
  getPublicSection,
  listPublicSections,
  createItem,
  duplicateItem,
  updateItem,
  getItem,
  listItems,
  listPresence,
  updatePresence,
  listRevisions,
  diffRevisions,
  restoreItemRevision,
  publishItem,
  unpublishItem,
  scheduleItem,
  unscheduleItem,
  requestContentReview,
  withdrawContentReview,
  updateSlug,
  resolveRedirect,
  listRedirects,
  deleteRedirect,
  insertBlock,
  insertPattern,
  moveBlock,
  removeBlock,
  setBlockProps,
  splitInsertBlock,
  convertHero,
  getHeroConversion,
  findItems,
  createCampaign,
  composeCampaign,
  updateCampaign,
  openCampaign,
  closeCampaign,
  archiveCampaign,
  getCampaign,
  getLandingCampaign,
  getCampaignCard,
  getLiveCampaign,
  createDonation,
  checkDonation,
  checkDonationReturn,
  getDonation,
  listDonations,
  getDonationSummary,
  exportDonations,
  requestRefund,
  getSubscription,
  listSubscriptions,
  cancelSubscription,
  updateSubscription,
  requestSubscriptionLink,
  getOwnGifts,
  updateOwnGift,
  requestMemberSignin,
  requestOwnGiftsLink,
  listCampaigns,
  withdrawParticipation,
  listParticipations,
  exportParticipations,
  getCampaignResult,
  getCampaignArrivals,
  createPersonGroup,
  updatePersonGroup,
  getPersonGroup,
  listPersonGroups,
  createPerson,
  updatePerson,
  getPerson,
  listPeople,
  createSection,
  updateSection,
  getSection,
  listSections,
  createPattern,
  updatePattern,
  deletePattern,
  getPattern,
  listPatterns,
  getForm,
  submitForm,
  confirmSubscription,
  previewConfirmation,
  confirmOptOut,
  previewOptOut,
  getEmail,
  getEdition,
  getArchive,
  getMailImage,
  listEditions,
  previousEditionPieces,
  testEdition,
  sendEdition,
  scheduleEdition,
  unscheduleEdition,
  listAutomations,
  updateAutomation,
  listFollows,
  updateFollow,
  testFollow,
  getSendingDomain,
  addSendingDomain,
  verifySendingDomainUseCase,
  removeSendingDomain,
  getMailSender,
  updateMailSender,
  getPaywall,
  updatePaywall,
  testAutomation,
  getSupporter,
  listSupporters,
  exportSupporters,
  exportSupporterRecord,
  getSupporterTimeline,
  getSupporterActivity,
  changeSupporterEmail,
  eraseSupporter,
  getSupporterErasure,
  createAccessGrant,
  revokeAccessGrant,
  createAccessTier,
  updateAccessTier,
  getAccessTier,
  listAccessTiers,
  requestSignin,
  completeSignin,
  getReaderSession,
  signoutReader,
  getReaderAccount,
  withdrawReaderSubscription,
  listReaderPodcastFeeds,
  createReaderPodcastFeed,
  deleteReaderPodcastFeed,
  erasePeople,
  listMembers,
  listMemberNames,
  inviteMember,
  resendInvitation,
  updateMember,
  removeMember,
  listKeys,
  createKey,
  revokeKey,
  listHostnames,
  addHostname,
  verifyHostname: verifyHostnameUseCase,
  setPrimaryHostname,
  removeHostname,
  getSiteVisibility,
  updateSiteVisibility,
  requestExport,
  listExports,
  getUsage,
  getEntitlements,
  uploadMedia,
  createVideo,
  checkVideo,
  resumeVideo,
  getTranscript,
  saveTranscript,
  publishTranscript,
  listVideos,
  deleteVideo,
  getWatchPage,
  updateWatchPage,
  getMedia,
  listMedia,
  updateMedia,
  deleteItem,
  restoreItem,
  listContentTrash,
  listExamples,
  deleteExamples,
  deleteMedia,
  bulkDeleteMedia,
  restoreMedia,
  listMediaTrash,
  listAudit,
  getOpsStatus,
  retryJob,
  closeJob,
  retryMail,
  checkTheme: checkThemeUseCase,
  getSiteTheme,
  updateSiteTheme,
  getSiteChrome,
  updateSiteChrome,
  getNavigation,
  updateNavigation,
  restoreNavigation,
  publishNavigation,
  unpublishNavigation,
  resolveNavigation: resolveNavigationUseCase,
  checkNavigation: checkNavigationUseCase,
  getPrefooter,
  getSiteGeneral,
  updateSiteGeneral,
  getSiteImages,
  updateSiteImages,
  getSiteRetention,
  updateSiteRetention,
  getAnalyticsSettings,
  updateAnalyticsSettings,
  getAnalyticsTracker,
  getSiteVisits,
  getIntegrationSettings,
  updateIntegrationSettings,
  getIntegrationPlacement,
  getBrandAsset,
  putBrandAsset,
  removeBrandAsset,
  listSiteFonts,
  uploadSiteFont,
  deleteSiteFont,
  getAttentionSummary,
  listAttention,
  updateAttentionSeenAt,
  getLaunchChecklist,
  updateLaunchStep,
  getResultMails,
  updateResultMails,
  listFirstSteps,
  completeFirstSteps,
  updateFirstSteps,
  listAnnouncements,
  getAnnouncement,
  createAnnouncement,
  updateAnnouncement,
  publishAnnouncement,
  unpublishAnnouncement,
  deleteAnnouncement,
  resolveAnnouncement,
  checkAnnouncement,
} as const;

export function buildRegistry(): UseCaseRegistry {
  const registry = new UseCaseRegistry();
  for (const useCase of Object.values(useCases)) registry.register(useCase as unknown as UseCase);
  return registry;
}

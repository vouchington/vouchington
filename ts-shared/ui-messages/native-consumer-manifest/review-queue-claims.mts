import type { NativeConsumerManifestEntry } from './types.mts'

export const REVIEW_QUEUE_CLAIMS = [
  { key: 'native.swift.moderationReports.reviewQueueAdministratorMessage', consumers: ['swift'] },
  { key: 'native.swift.moderationReports.reviewQueueAdministratorRequired', consumers: ['swift'] },
  { key: 'native.swift.moderationReports.reviewQueueAnonymous', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueueApprove', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueueAuthor', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueueCheckAgain', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.moderationReports.reviewQueueCheckExposure',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.moderationReports.reviewQueueCooldownPrompt',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.moderationReports.reviewQueueCreated', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueueEmpty', consumers: ['swift'] },
  { key: 'native.swift.moderationReports.reviewQueueEmptyMessage', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.moderationReports.reviewQueueExposureStale',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.moderationReports.reviewQueueLoadFailed', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.moderationReports.reviewQueueLoadMoreFailed',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.moderationReports.reviewQueueLoading', consumers: ['swift'] },
  {
    key: 'native.swift.moderationReports.reviewQueueMarkForReview',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.moderationReports.reviewQueueNoPreview', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueuePostType', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueueRefresh', consumers: ['swift'] },
  { key: 'native.swift.moderationReports.reviewQueueReject', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueueRetry', consumers: ['swift'] },
  { key: 'native.swift.moderationReports.reviewQueueReveal', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueueRootThread', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.moderationReports.reviewQueueSensitiveMediaHidden',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.moderationReports.reviewQueueSignInMessage', consumers: ['swift'] },
  { key: 'native.swift.moderationReports.reviewQueueTryAgain', consumers: ['swift'] },
  { key: 'native.swift.moderationReports.reviewQueueUnavailable', consumers: ['swift'] },
  {
    key: 'native.swift.moderationReports.reviewQueueUnsupportedStatus',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.moderationReports.reviewQueueUntitledPost', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationReports.reviewQueueUpdateFailed', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]

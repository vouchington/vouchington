import type { NativeConsumerManifestEntry } from './types.mts'

export const COPYRIGHT_NOTIFICATIONS_CLAIMS = [
  { key: 'notifications.kind.copyright_ai_assisted', consumers: ['dotnet', 'swift'] },
  {
    key: 'notifications.kind.copyright_claimant_decision_notice.body.eu',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_claimant_decision_notice.body.other',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_claimant_decision_notice.body.us',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_claimant_decision_notice.title',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'notifications.kind.copyright_claimant_receipt.body', consumers: ['dotnet', 'swift'] },
  { key: 'notifications.kind.copyright_claimant_receipt.title', consumers: ['dotnet', 'swift'] },
  {
    key: 'notifications.kind.copyright_owner_information_notice.body',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_owner_information_notice.title',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_poster_restoration_notice.body',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_poster_restoration_notice.title',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_poster_restriction_notice.body',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_poster_restriction_notice.title',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'notifications.kind.copyright_poster_review_notice.body', consumers: ['dotnet', 'swift'] },
  {
    key: 'notifications.kind.copyright_poster_review_notice.title',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_redress_decision_notice.body',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.copyright_redress_decision_notice.title',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'notifications.kind.copyright_status_update.body', consumers: ['dotnet', 'swift'] },
  { key: 'notifications.kind.copyright_status_update.title', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]

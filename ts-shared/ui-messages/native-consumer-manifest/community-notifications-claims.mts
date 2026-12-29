import type { NativeConsumerManifestEntry } from './types.mts'

export const COMMUNITY_NOTIFICATIONS_CLAIMS = [
  { key: 'notifications.kind.community_activity_digest.body', consumers: ['dotnet', 'swift'] },
  {
    key: 'notifications.kind.community_activity_digest.bodyWithTop',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.community_activity_digest.communities.one',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.community_activity_digest.communities.other',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'notifications.kind.community_activity_digest.title', consumers: ['dotnet', 'swift'] },
  { key: 'notifications.kind.community_activity_digest.top', consumers: ['dotnet', 'swift'] },
  { key: 'notifications.kind.community_application_approved.body', consumers: ['dotnet', 'swift'] },
  {
    key: 'notifications.kind.community_application_approved.title',
    consumers: ['dotnet', 'swift'],
  },
  // Both apps now pass community to the application title and body despite the pending flags.
  {
    key: 'notifications.kind.community_application_received.body',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'notifications.kind.community_application_received.title',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'notifications.kind.community_application_rejected.body', consumers: ['dotnet', 'swift'] },
  {
    key: 'notifications.kind.community_application_rejected.bodyWithReason',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.community_application_rejected.title',
    consumers: ['dotnet', 'swift'],
  },
  // Both renderers now pass community to the ban title. The body takes no parameters.
  { key: 'notifications.kind.community_ban.body', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'notifications.kind.community_ban.title', consumers: ['dotnet', 'swift'], pending: true },
  {
    key: 'notifications.kind.community_invitation.fallback',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'notifications.kind.community_invitation.title',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'notifications.kind.community_ownership_received.body', consumers: ['dotnet', 'swift'] },
  { key: 'notifications.kind.community_ownership_received.title', consumers: ['dotnet', 'swift'] },
  {
    key: 'notifications.kind.community_ownership_transferred_away.body',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.community_ownership_transferred_away.title',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'notifications.kind.community_role_changed.body', consumers: ['dotnet', 'swift'] },
  { key: 'notifications.kind.community_role_changed.title', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]

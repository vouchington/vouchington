import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_50_HOUSEHOLD_INVITATION_NOTIFICATION = [
  {
    key: 'notifications.kind.household_invitation.body',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'notifications.kind.household_invitation.title',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'extracted.communities.invitation.join', consumers: ['dotnet', 'swift'], pending: true },
  {
    key: 'extracted.communities.invitation.linkNotice',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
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
] as const satisfies readonly NativeConsumerManifestEntry[]

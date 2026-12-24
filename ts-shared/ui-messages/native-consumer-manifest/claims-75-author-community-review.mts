import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * What an author sees on their own community post while it waits for approval or automod holds it
 * (vouchington-clients#1068).
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_75_AUTHOR_COMMUNITY_REVIEW = [
  {
    key: 'moderation.notices.communityAutomodHeld.description',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'moderation.notices.communityAutomodHeld.title',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'moderation.notices.communityPendingApproval.description',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'moderation.notices.communityPendingApproval.title',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]

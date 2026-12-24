import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Why a post removed from their community is read-only to a community moderator
 * (vouchington-clients#1103).
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_77_MODERATOR_REMOVED_POST = [
  {
    key: 'moderation.notices.communityRemoved.description',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'moderation.notices.communityRemoved.title',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]

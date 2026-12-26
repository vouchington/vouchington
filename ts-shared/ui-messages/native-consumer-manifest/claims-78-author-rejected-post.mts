import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * What an author sees on their own community post after a community moderator rejects it,
 * plus the moderator form hint explaining the author will see the reason (#9995).
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_78_AUTHOR_REJECTED_POST = [
  {
    key: 'moderation.notices.communityRejected.description',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'moderation.notices.communityRejected.reasonLabel',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'moderation.notices.communityRejected.title',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'moderation.rejectPost.authorSeesReason',
    consumers: ['dotnet', 'swift'],
  },
] as const satisfies readonly NativeConsumerManifestEntry[]

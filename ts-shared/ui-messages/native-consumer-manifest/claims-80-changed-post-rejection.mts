import type { NativeConsumerManifestEntry } from './types.mts'

/** What a community moderator is told when a rejection is refused because the post changed (#10084). */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_80_CHANGED_POST_REJECTION = [
  {
    key: 'moderation.rejectPost.changedNotRejected',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]

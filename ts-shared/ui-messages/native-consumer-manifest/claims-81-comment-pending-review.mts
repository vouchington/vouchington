import type { NativeConsumerManifestEntry } from './types.mts'

/** Label for comments awaiting clearance (vouchington-clients#1125). */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_81_COMMENT_PENDING_REVIEW = [
  {
    key: 'extracted.comments.commentNodeContent.pendingReview_f1c45f3f',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'shared.comments.blocked', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.comments.muted', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.comments.show', consumers: ['dotnet', 'swift'], pending: true },
] as const satisfies readonly NativeConsumerManifestEntry[]

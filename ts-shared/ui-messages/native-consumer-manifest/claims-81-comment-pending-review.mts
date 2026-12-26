import type { NativeConsumerManifestEntry } from './types.mts'

/** Label for comments awaiting clearance (vouchington-clients#1125). */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_81_COMMENT_PENDING_REVIEW = [
  {
    key: 'extracted.comments.commentNodeContent.pendingReview_f1c45f3f',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]

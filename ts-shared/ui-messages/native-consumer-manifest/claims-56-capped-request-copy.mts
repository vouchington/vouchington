import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Cap and capped-count copy for vouchington-clients#741, #737 and #683: post image limits, the
 * moderation exposure count with its N+ form, the email cap, and membership grant conflicts.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_56_CAPPED_REQUEST_COPY = [
  'native.moderation.exposureReviewedCount',
  'native.moderation.exposureReviewedCountCapped',
  'settings.emailLimit',
  'shared.membershipGrantConflict',
  'shared.membershipGrantPaidConflict',
  'shared.membershipGrantStaffConflict',
  'shared.postImageLimit',
  'shared.postImageLimitMax',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
})) satisfies readonly NativeConsumerManifestEntry[]

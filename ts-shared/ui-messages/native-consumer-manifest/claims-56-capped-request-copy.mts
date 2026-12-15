import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Cap and capped-count copy for vouchington-clients#741, #737 and #683: post image limits, the
 * moderation exposure count with its N+ form, email, passkey and refund caps, and
 * membership grant conflicts.
 * Adoption is pending for the passkey cap, refund cap and membership grant conflicts.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_56_CAPPED_REQUEST_COPY = [
  ...[
    'native.moderation.exposureReviewedCount',
    'native.moderation.exposureReviewedCountCapped',
    'settings.emailLimit',
    'shared.postImageLimit',
    'shared.postImageLimitMax',
  ].map(key => ({ key, consumers: ['dotnet', 'swift'] })),
  ...[
    'settings.passkeyLimit',
    'shared.membershipGrantConflict',
    'shared.membershipGrantPaidConflict',
    'shared.membershipGrantStaffConflict',
    'shared.membershipRefundLimit',
  ].map(key => ({ key, consumers: ['dotnet', 'swift'], pending: true })),
] as readonly NativeConsumerManifestEntry[]

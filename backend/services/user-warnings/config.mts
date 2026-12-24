import type { UserWarning } from '@voucha/types/entities/user-warning'

// Relocated to @voucha/types (pure config data, no service dependencies) so that
// backend/test-helpers can use this type without creating a
// test-helpers -> services workspace cycle. Re-exported here for call-site stability.
export type { UserWarning } from '@voucha/types/entities/user-warning'

/** A warning as issuing returns it. `is_from_report` is for masking and is not sent in responses. */
export type CreatedUserWarning = UserWarning & { is_from_report: boolean }

export const USER_WARNING_REASON_MAX_LENGTH = 1000
export const USER_WARNING_PUBLIC_MESSAGE_MAX_LENGTH = 2000

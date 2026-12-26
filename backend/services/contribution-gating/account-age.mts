import { getDateFromUuidv7 } from '@modules/utils/ids'
import type { BasicUser } from '@voucha/types/entities/user'
import { CONTRIBUTION_GATE_ACCOUNT_AGE_MS } from './config.mts'

export type AccountAgeSubject = Pick<BasicUser, 'id' | 'verification_status'>

/**
 * When the new-account wait ends, or null when no wait applies. Verifying your identity ends it.
 * The contribution gate and the limit tiers both use this, so they cannot disagree.
 */
export function getNewAccountWaitEnd(user: AccountAgeSubject, now = Date.now()): Date | null {
  if (user.verification_status === 'verified') return null
  // Only UUIDv7 ids carry a creation time. Every production user has one.
  const createdAt = getDateFromUuidv7(user.id)
  if (!createdAt) return null
  const waitEnd = createdAt.getTime() + CONTRIBUTION_GATE_ACCOUNT_AGE_MS
  return now < waitEnd ? new Date(waitEnd) : null
}

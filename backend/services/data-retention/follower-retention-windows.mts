import { readDataRetentionField } from './config.mts'

/**
 * The privacy policy says a note is kept for at least this long. It also clears the 24-hour send
 * limit and delivery retries, so the setting cannot go below it.
 */
export const FOLLOWER_DELIVERY_RETENTION_MIN_DAYS = 7

export function getFollowerDeliveryRetentionDays(): number {
  return Math.max(
    FOLLOWER_DELIVERY_RETENTION_MIN_DAYS,
    readDataRetentionField('follower_delivery_retention_days'),
  )
}

export function getProfileShareRetentionDays(): number {
  return Math.max(
    getFollowerDeliveryRetentionDays(),
    readDataRetentionField('profile_share_retention_days'),
  )
}

export function getPrunedSendNoteRetentionDays(): number {
  return Math.max(
    getFollowerDeliveryRetentionDays(),
    readDataRetentionField('pruned_send_note_retention_days'),
  )
}

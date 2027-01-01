import { readDataRetentionField } from './config.mts'

export const FOLLOWER_DELIVERY_RETENTION_DAYS = 7

export function getProfileShareRetentionDays(): number {
  return Math.max(
    FOLLOWER_DELIVERY_RETENTION_DAYS,
    readDataRetentionField('profile_share_retention_days'),
  )
}

export function getPrunedSendNoteRetentionDays(): number {
  return Math.max(
    FOLLOWER_DELIVERY_RETENTION_DAYS,
    readDataRetentionField('pruned_send_note_retention_days'),
  )
}

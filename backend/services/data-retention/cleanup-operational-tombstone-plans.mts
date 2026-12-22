import type { GenericFamily } from './cleanup-operational-tombstone-candidates.mts'
import { getRetentionCutoffDate } from './cleanup-options.mts'

export type Family = GenericFamily | 'deleted_conversations'
type Plan =
  | { retentionDays: number; retentionMonths?: never }
  | { retentionMonths: number; retentionDays?: never }

export function getPlanCutoffDate(plan: Plan, now = new Date()): Date {
  if (plan.retentionMonths === undefined) return getRetentionCutoffDate(plan.retentionDays, now)
  const cutoff = new Date(now)
  const day = cutoff.getUTCDate()
  cutoff.setUTCDate(1)
  cutoff.setUTCMonth(cutoff.getUTCMonth() - plan.retentionMonths)
  const lastDay = new Date(
    Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0),
  ).getUTCDate()
  cutoff.setUTCDate(Math.min(day, lastDay))
  return cutoff
}

export const RETENTION: Record<GenericFamily, Plan> = {
  activitypub_post_likes: {
    retentionDays: 30,
  },
  remote_actors: {
    retentionDays: 90,
  },
  feed_hostname_blocks: {
    retentionDays: 30,
  },
  other_hostname_blocks: {
    retentionMonths: 24,
  },
  app_attestation_keys: {
    retentionDays: 180,
  },
}

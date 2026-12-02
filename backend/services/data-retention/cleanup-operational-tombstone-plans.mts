import { getRetentionCutoffDate } from './cleanup-options.mts'

export type Family =
  | 'activitypub_post_likes'
  | 'remote_actors'
  | 'feed_hostname_blocks'
  | 'other_hostname_blocks'
  | 'deleted_conversations'
  | 'app_attestation_keys'
export type GenericFamily = Exclude<Family, 'deleted_conversations'>
export type OperationalTombstoneTable =
  | 'activitypub_post_likes'
  | 'remote_actors'
  | 'url_hostname_blocks'
  | 'app_attestation_keys'
export type Plan = {
  table: OperationalTombstoneTable
} & (
  | { retentionDays: number; retentionMonths?: never }
  | { retentionMonths: number; retentionDays?: never }
)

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

export const PLANS: Record<GenericFamily, Plan> = {
  activitypub_post_likes: {
    table: 'activitypub_post_likes',
    retentionDays: 30,
  },
  remote_actors: {
    table: 'remote_actors',
    retentionDays: 90,
  },
  feed_hostname_blocks: {
    table: 'url_hostname_blocks',
    retentionDays: 30,
  },
  other_hostname_blocks: {
    table: 'url_hostname_blocks',
    retentionMonths: 24,
  },
  app_attestation_keys: {
    table: 'app_attestation_keys',
    retentionDays: 180,
  },
}

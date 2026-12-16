export const QUEUE_NAME = 'community-ban-reconciliation'
export const RECONCILE_COMMUNITY_BAN_JOB = 'reconcileCommunityBan'
export const RECONCILE_COMMUNITY_BAN_OPTIONS = {
  priority: 0,
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 1000 },
  removeOnComplete: true,
  removeOnFail: true,
}

export type CommunityBanReconciliationData = { id?: string }

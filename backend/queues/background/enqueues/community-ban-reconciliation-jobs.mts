import { PRIORITY_DISPATCH, PRIORITY_TASK } from '../config.mts'
import { defineBackgroundDomain, defineBackgroundJob } from './define-job.mts'

export const COMMUNITY_BAN_DOMAIN = defineBackgroundDomain({
  domain: 'community-ban-reconciliation',
  deferral: 'job',
  workerConcurrency: 1,
})

// The sweep consumes an event itself. Both paths must share the singleton lane.
const options = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 1000 },
  removeOnComplete: true,
  removeOnFail: true,
}
export const RECONCILE_COMMUNITY_BAN_JOB = defineBackgroundJob<{ id: string }>(
  COMMUNITY_BAN_DOMAIN,
  {
    ...options,
    name: 'reconcileCommunityBan',
    priority: PRIORITY_TASK,
  },
)
export const COMMUNITY_BAN_SWEEP_JOB = defineBackgroundJob(COMMUNITY_BAN_DOMAIN, {
  ...options,
  name: 'sweepCommunityBans',
  priority: PRIORITY_DISPATCH,
})

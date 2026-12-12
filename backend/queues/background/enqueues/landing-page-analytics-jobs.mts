import { PRIORITY_TASK } from '../config.mts'
import { defineBackgroundDomain, defineBackgroundJob } from './define-job.mts'

export type ComputeLandingPageAnalyticsData = { landingPageId: string }

// Each job runs one Athena query on a worker; the lane caps how many run across every worker.
export const LANDING_PAGE_ANALYTICS_DOMAIN = defineBackgroundDomain({
  domain: 'landing-page-analytics',
  workerConcurrency: 2,
})

export const LANDING_PAGE_ANALYTICS_COMPUTE_JOB =
  defineBackgroundJob<ComputeLandingPageAnalyticsData>(LANDING_PAGE_ANALYTICS_DOMAIN, {
    name: 'compute',
    priority: PRIORITY_TASK,
    // The Athena wait is capped at 240 seconds (dynamic config); the lease outlasts it plus the
    // Postgres enrichment so a slow query is not treated as stalled and run twice.
    lockDuration: 300_000,
    timeout: 270_000,
    attempts: 2,
    backoff: { type: 'exponential', delay: 5_000, jitter: 0.5 },
    // Finished jobs are removed so the next cache miss can enqueue the same page again.
    removeOnComplete: true,
    removeOnFail: true,
  })

export const LANDING_PAGE_ANALYTICS_JOBS = [LANDING_PAGE_ANALYTICS_COMPUTE_JOB] as const

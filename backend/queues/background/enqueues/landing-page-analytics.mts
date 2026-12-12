import { createBackgroundEnqueue } from '../enqueues.mts'
import { LANDING_PAGE_ANALYTICS_COMPUTE_JOB } from './landing-page-analytics-jobs.mts'

const enqueueCompute = createBackgroundEnqueue(LANDING_PAGE_ANALYTICS_COMPUTE_JOB)

/** One job per page: a job id already waiting, delayed or active drops the duplicate enqueue. */
export function landingPageAnalyticsComputeJobId(landingPageId: string): string {
  return `${LANDING_PAGE_ANALYTICS_COMPUTE_JOB.name}__${landingPageId}`
}

export function enqueueComputeLandingPageAnalytics(landingPageId: string): Promise<unknown> {
  return enqueueCompute(
    { landingPageId },
    { jobId: landingPageAnalyticsComputeJobId(landingPageId) },
  )
}

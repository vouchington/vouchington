import { backgroundDataHandler } from '@queues/background/enqueues/define-handler'
import { LANDING_PAGE_ANALYTICS_COMPUTE_JOB } from '@queues/background/enqueues/landing-page-analytics-jobs'
import { refreshLandingPageAnalytics } from '@services/landing-page-analytics/compute-analytics'

export const landingPageAnalyticsHandlers = [
  backgroundDataHandler(LANDING_PAGE_ANALYTICS_COMPUTE_JOB, async data => {
    await refreshLandingPageAnalytics(data.landingPageId)
  }),
]

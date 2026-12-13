import assert from 'http-assert'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { isUUID } from '@modules/utils'
import { enqueueComputeLandingPageAnalytics } from '@queues/background/enqueues/landing-page-analytics'
import { readCachedLandingPageAnalytics } from './cache.mts'
import { emptyLandingPageAnalytics } from './empty-analytics.mts'
import { isLandingPageAnalyticsAthenaEnabled } from './config.mts'
import type { LandingPageAnalyticsResult } from './types.mts'

/**
 * Reads a page's cached analytics. Athena is slow, so a miss never waits: it enqueues the worker
 * job (one in flight per page) and returns the zero-valued shape marked `pending` for the client
 * to poll. With Athena disabled, every environment returns ready zeros.
 */
export async function getLandingPageAnalyticsByPageId(
  landingPageId: string,
): Promise<LandingPageAnalyticsResult> {
  assert(isUUID(landingPageId), 422, 'Invalid landing page ID')

  if (!isLandingPageAnalyticsAthenaEnabled()) {
    return {
      ...emptyLandingPageAnalytics(),
      status: 'ready',
      computed_at: null,
    }
  }

  const cached = await readCachedLandingPageAnalytics(landingPageId)
  if (cached) {
    const { computed_at: computedAt, ...aggregates } = cached
    return { ...aggregates, status: 'ready', computed_at: computedAt }
  }

  // A failed admission leaves the page pending; the next poll enqueues again.
  await awaitReportedEnqueueAdmission(() => enqueueComputeLandingPageAnalytics(landingPageId))
  return { ...emptyLandingPageAnalytics(), status: 'pending', computed_at: null }
}

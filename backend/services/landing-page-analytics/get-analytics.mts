import assert from 'http-assert'
import onError from '@modules/on-error'
import { isUUID } from '@modules/utils'
import { enqueueComputeLandingPageAnalytics } from '@queues/background/enqueues/landing-page-analytics'
import { readCachedLandingPageAnalytics } from './cache.mts'
import { emptyLandingPageAnalytics } from './empty-analytics.mts'
import { getLocalLandingPageAnalyticsByPageId } from './local-analytics.mts'
import { isLandingPageAnalyticsAthenaEnabled } from './config.mts'
import type { LandingPageAnalyticsResult } from './types.mts'

/**
 * Reads a page's cached analytics. Athena is slow, so a miss never waits: it enqueues the worker
 * job (one in flight per page) and returns the zero-valued shape marked `pending` for the client
 * to poll. With the Athena path off it keeps the previous local read (empty on deployed tasks).
 */
export async function getLandingPageAnalyticsByPageId(
  landingPageId: string,
): Promise<LandingPageAnalyticsResult> {
  assert(isUUID(landingPageId), 422, 'Invalid landing page ID')

  if (!isLandingPageAnalyticsAthenaEnabled()) {
    return {
      ...(await getLocalLandingPageAnalyticsByPageId(landingPageId)),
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
  await Promise.resolve(enqueueComputeLandingPageAnalytics(landingPageId)).catch(onError)
  return { ...emptyLandingPageAnalytics(), status: 'pending', computed_at: null }
}

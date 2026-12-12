import { afterEach, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { enqueueComputeLandingPageAnalytics } from '@queues/background/enqueues/landing-page-analytics'
import { background } from '@queues/background/queues'
import {
  deleteCachedLandingPageAnalytics,
  readCachedLandingPageAnalytics,
} from '@services/landing-page-analytics/cache'
import { readEnqueuedJob } from '@voucha/test-helpers'
import { createBackgroundProcessor } from '../processors.mts'
import { landingPageAnalyticsHandlers } from '../processors/landing-page-analytics.mts'
import { buildHandlerMap } from '../processors/handler-map.mts'

describe('landing page analytics background handler', () => {
  const landingPageId = randomUUID()

  afterEach(async () => {
    await deleteCachedLandingPageAnalytics(landingPageId)
  })

  it('computes the page named by the queued job and caches the result', async () => {
    const process = createBackgroundProcessor(
      buildHandlerMap(landingPageAnalyticsHandlers, ['landing-page-analytics']),
    )
    const enqueued = await enqueueComputeLandingPageAnalytics(landingPageId)
    const job = await readEnqueuedJob(background, enqueued)

    await process(job)

    // The test environment has no Athena workgroup, so the job caches the empty result.
    await expect(readCachedLandingPageAnalytics(landingPageId)).resolves.toMatchObject({
      total_visits: 0,
      computed_at: expect.any(String),
    })
    await job.remove()
  })
})

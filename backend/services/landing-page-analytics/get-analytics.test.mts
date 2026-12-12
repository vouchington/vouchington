import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { v7 } from 'uuid'
import { background } from '@queues/background/queues'
import { landingPageAnalyticsComputeJobId } from '@queues/background/enqueues/landing-page-analytics'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { deleteCachedLandingPageAnalytics, writeCachedLandingPageAnalytics } from './cache.mts'
import { refreshLandingPageAnalytics } from './compute-analytics.mts'
import { emptyLandingPageAnalytics } from './empty-analytics.mts'
import { landingPageAnalyticsConfig } from './config.mts'
import { getLandingPageAnalyticsByPageId } from './get-analytics.mts'

describe('getLandingPageAnalyticsByPageId', () => {
  let landingPageId: string
  let restoreConfig: (() => void) | undefined

  beforeEach(() => {
    landingPageId = v7()
  })

  afterEach(async () => {
    restoreConfig?.()
    restoreConfig = undefined
    await deleteCachedLandingPageAnalytics(landingPageId)
    await (await background.getJob(landingPageAnalyticsComputeJobId(landingPageId)))?.remove()
  })

  it('rejects an id that is not a UUID', async () => {
    await expect(getLandingPageAnalyticsByPageId('not-a-uuid')).rejects.toMatchObject({
      status: 422,
    })
  })

  it('returns zeros marked ready and enqueues nothing while the Athena path is off', async () => {
    await expect(getLandingPageAnalyticsByPageId(landingPageId)).resolves.toEqual({
      ...emptyLandingPageAnalytics(),
      status: 'ready',
      computed_at: null,
    })
    await expect(
      background.getJob(landingPageAnalyticsComputeJobId(landingPageId)),
    ).resolves.toBeNull()
  })

  describe('with the Athena path on', () => {
    beforeEach(() => {
      restoreConfig = overrideDynamicConfigFieldsForTest(landingPageAnalyticsConfig, {
        athena_enabled: true,
      })
    })

    it('answers a miss with zeros marked pending and one job per page', async () => {
      const first = await getLandingPageAnalyticsByPageId(landingPageId)
      const second = await getLandingPageAnalyticsByPageId(landingPageId)

      for (const result of [first, second]) {
        expect(result).toEqual({
          ...emptyLandingPageAnalytics(),
          status: 'pending',
          computed_at: null,
        })
      }
      const job = await background.getJob(landingPageAnalyticsComputeJobId(landingPageId))
      expect(job?.name).toBe('landing-page-analytics.compute')
      expect(job?.data).toEqual({ landingPageId })
      expect(job?.opts.ordering).toMatchObject({ key: 'landing-page-analytics' })
    })

    it('returns a cached result marked ready without enqueueing', async () => {
      await writeCachedLandingPageAnalytics(landingPageId, {
        total_visits: 12,
        total_clicks: 4,
        ctr: 1 / 3,
        unique_visitors: 9,
        item_clicks: [{ item_id: v7(), item_type: 'link', click_count: 4 }],
        daily_stats: [{ date: '2026-12-01', visits: 12, clicks: 4, unique_visitors: 9 }],
        utm_sources: [{ utm_source: 'direct', visits: 12 }],
        computed_at: '2026-12-11T10:00:00.000Z',
      })

      const result = await getLandingPageAnalyticsByPageId(landingPageId)

      expect(result).toMatchObject({
        status: 'ready',
        computed_at: '2026-12-11T10:00:00.000Z',
        total_visits: 12,
        unique_visitors: 9,
      })
      await expect(
        background.getJob(landingPageAnalyticsComputeJobId(landingPageId)),
      ).resolves.toBeNull()
    })

    it('turns ready after the worker job caches a result (no Athena configured: zeros)', async () => {
      const computed = await refreshLandingPageAnalytics(landingPageId)

      const result = await getLandingPageAnalyticsByPageId(landingPageId)

      expect(result.status).toBe('ready')
      expect(result.computed_at).toBe(computed.computed_at)
      expect(result.total_visits).toBe(0)
    })
  })
})

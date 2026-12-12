import { describe, expect, it, vi } from 'vitest'
import { isCurrencyCode } from '@ts-shared/money'
import * as serverRoutes from '@/lib/api/server'
import { installRoutesExtendedHarness } from '../../test-helpers/routes-extended-harness.mts'
import { createWebApiMfaTestCookieHeader } from '../routes.mts'

// Session and device rows are stored with expiries (fixed lifetimes from the minting clock) that
// Postgres compares against its real clock. Pin to today's UTC noon, not a fixed past date, so the
// minted session stays unexpired however long this suite lives.
const realNow = new Date()
const proofNow = new Date(
  process.env.VOUCH_PROOF_NOW ??
    Date.UTC(realNow.getUTCFullYear(), realNow.getUTCMonth(), realNow.getUTCDate(), 12),
)

describe('routes-extended', () => {
  const harness = installRoutesExtendedHarness({
    workerSecret: 'with-cookie',
  })

  describe('growth metrics server routes', () => {
    it('getGrowthMetrics returns valid shape for admin user', async () => {
      const metrics = await serverRoutes.getGrowthMetrics({
        range: '30d',
        headers: harness.adminCookieHeader,
      })
      expect(metrics).toMatchObject({
        range: '30d',
        period_start: expect.any(String),
        period_end: expect.any(String),
        user_growth: expect.objectContaining({
          total_users: expect.any(Number),
          new_users: expect.any(Number),
          dau: expect.any(Number),
          mau: expect.any(Number),
          dau_mau_ratio: expect.any(Number),
          signups_over_time: expect.any(Array),
        }),
        content_production: expect.objectContaining({
          total_posts: expect.any(Number),
          posts_by_type: expect.objectContaining({
            review: expect.any(Number),
            experience: expect.any(Number),
            discussion: expect.any(Number),
            comment: expect.any(Number),
            story: expect.any(Number),
          }),
          contributions_per_active_user: expect.any(Number),
          clearance_approval_rate: expect.any(Number),
          content_over_time: expect.any(Array),
        }),
        engagement: expect.objectContaining({
          votes_cast: expect.any(Number),
          comments_created: expect.any(Number),
          follows_created: expect.any(Number),
          avg_follows_per_user: expect.any(Number),
        }),
        network_effects: expect.objectContaining({
          referral_coefficient: expect.any(Number),
          topic_coverage_rate: expect.any(Number),
          landing_page_visits: expect.any(Number),
          new_signups: expect.any(Number),
          signup_visit_ratio: expect.any(Number),
        }),
        revenue: expect.objectContaining({
          active_memberships: expect.any(Number),
          mrr_by_currency: expect.any(Array),
          upgrades: expect.any(Number),
          downgrades: expect.any(Number),
          cancellations: expect.any(Number),
          churn_rate: expect.any(Number),
        }),
        infrastructure: expect.any(Object),
      })
      const { infrastructure } = metrics
      expect(
        infrastructure.crawler_success_rate === null ||
          typeof infrastructure.crawler_success_rate === 'number',
      ).toBe(true)
      expect(
        infrastructure.queue_throughput === null ||
          typeof infrastructure.queue_throughput === 'number',
      ).toBe(true)
      expect(
        infrastructure.cache_hit_rate === null || typeof infrastructure.cache_hit_rate === 'number',
      ).toBe(true)
      expect(
        infrastructure.ai_token_usage === null || typeof infrastructure.ai_token_usage === 'number',
      ).toBe(true)
      for (const mrr of metrics.revenue.mrr_by_currency) {
        expect(mrr).toEqual({
          amount: expect.stringMatching(/^(0|[1-9]\d*)$/),
          currency: expect.any(String),
          scale: 6,
        })
        expect(BigInt(mrr.amount)).toBeGreaterThanOrEqual(0n)
        expect(isCurrencyCode(mrr.currency)).toBe(true)
      }
      expect(new Set(metrics.revenue.mrr_by_currency.map(mrr => mrr.currency)).size).toBe(
        metrics.revenue.mrr_by_currency.length,
      )
    })

    it('getGrowthMetrics returns valid shape for today range', async () => {
      // Mint the cookie on the same pinned clock the route reads, then expect that UTC midnight.
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(proofNow)
      try {
        const headers = await createWebApiMfaTestCookieHeader(harness.admin.id)
        const metrics = await serverRoutes.getGrowthMetrics({
          range: 'today',
          headers,
        })
        expect(metrics.range).toBe('today')
        expect(new Date(metrics.period_start).getTime()).toBe(
          Date.UTC(proofNow.getUTCFullYear(), proofNow.getUTCMonth(), proofNow.getUTCDate()),
        )
        expect(metrics.user_growth).toMatchObject({
          total_users: expect.any(Number),
          new_users: expect.any(Number),
          dau: expect.any(Number),
          mau: expect.any(Number),
        })
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('topics compare server routes', () => {
    it('getTopicsCompare returns 200 for two valid slugs', async () => {
      const result = await serverRoutes.getTopicsCompare(
        harness.compareTopicA.slug,
        harness.compareTopicB.slug,
      )
      expect(result).not.toBeNull()
      expect(Object.keys(result!.topics)).toHaveLength(2)
    })

    it('getTopicsCompare returns null for missing topic', async () => {
      const result = await serverRoutes.getTopicsCompare(
        'missing-topic-abc123',
        harness.compareTopicA.slug,
      )
      expect(result).toBeNull()
    })
  })

  describe('memberships server routes', () => {
    it('getMembership returns membership data regardless of feature flag state', async () => {
      // Feature flags are frontend-only; APIs always respond. userCookieHeader's user has
      // no membership row, so the route must report that explicitly rather than omitting
      // the field, erroring, or echoing a non-null placeholder.
      const result = await serverRoutes.getMembership({ headers: harness.userCookieHeader })
      expect(result.membership).toBeNull()
    })
  })
})

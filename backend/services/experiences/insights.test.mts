import { beforeAll, describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import {
  getTopicExperienceInsights,
  getTopicExperienceInsightsBatch,
  getTopicExperienceSummary,
} from './insights.mts'
import { topicExperienceInsightsConfig } from './insights-config.mts'
import type { PrivateUser } from '@services/users/types'
import { MAX_MONEY_AMOUNT } from '@ts-shared/money'

describe('getTopicExperienceInsights', () => {
  let user: PrivateUser
  let topicId: string
  const suffix = crypto.randomUUID().slice(0, 8)

  beforeAll(async () => {
    user = await createTestUser()
    topicId = await insertTestTopic({
      name: `Insights Topic ${suffix}`,
      slug: `insights-topic-${suffix}`,
      createdById: user.id,
      topicType: 'card',
    })

    // 3 approved, 2 denied, 1 pending
    await insertTestExperience({
      title: `Insights Approved 1 ${suffix}`,
      slug: `ins-approved-1-${suffix}`,
      createdById: user.id,
      vertical: 'credit_card',
      topicId,
      result: 'approved',
      creditScoreRange: '670-739',
      creditLimit: { amount: 500_000, currency: 'usd' },
    })
    await insertTestExperience({
      title: `Insights Approved 2 ${suffix}`,
      slug: `ins-approved-2-${suffix}`,
      createdById: user.id,
      vertical: 'credit_card',
      topicId,
      result: 'approved',
      creditScoreRange: '740-799',
      creditLimit: { amount: 1_000_000, currency: 'usd' },
    })
    await insertTestExperience({
      title: `Insights Approved 3 ${suffix}`,
      slug: `ins-approved-3-${suffix}`,
      createdById: user.id,
      vertical: 'credit_card',
      topicId,
      result: 'approved',
      creditScoreRange: '670-739',
      creditLimit: { amount: 1_500_000, currency: 'usd' },
    })
    await insertTestExperience({
      title: `Insights Denied 1 ${suffix}`,
      slug: `ins-denied-1-${suffix}`,
      createdById: user.id,
      vertical: 'credit_card',
      topicId,
      result: 'denied',
      creditScoreRange: '580-669',
    })
    await insertTestExperience({
      title: `Insights Denied 2 ${suffix}`,
      slug: `ins-denied-2-${suffix}`,
      createdById: user.id,
      vertical: 'credit_card',
      topicId,
      result: 'denied',
      creditScoreRange: '580-669',
    })
    await insertTestExperience({
      title: `Insights Pending 1 ${suffix}`,
      slug: `ins-pending-1-${suffix}`,
      createdById: user.id,
      vertical: 'credit_card',
      topicId,
      result: 'pending',
      creditScoreRange: '800-850',
    })
  })

  it('returns zeros for a topic with no experiences', async () => {
    const emptyTopicId = await insertTestTopic({
      name: `Empty Insights Topic ${suffix}`,
      slug: `empty-insights-topic-${suffix}`,
      createdById: user.id,
    })
    const insights = await getTopicExperienceInsights(emptyTopicId)

    expect(insights.total_count).toBe(0)
    expect(insights.approved_count).toBe(0)
    expect(insights.denied_count).toBe(0)
    expect(insights.pending_count).toBe(0)
    expect(insights.approval_rate).toBeNull()
    expect(insights.median_credit_limits).toEqual([])
    expect(insights.credit_score_distribution).toEqual({})
  })

  it('returns an empty summary for an unknown template on a populated topic', async () => {
    const insights = await getTopicExperienceInsights(topicId, { vertical: 'unknown-template' })

    expect(insights).toMatchObject({ total_count: 0, pending_count: 0, outcome_counts: {} })
  })

  it('excludes pending outcomes from the public tab summary', async () => {
    await expect(getTopicExperienceSummary(topicId)).resolves.toEqual({
      outcome_counts: { approved: 3, denied: 2 },
      free_form_count: 0,
    })
  })

  it('keeps populated and empty topic aggregates separate in a batch', async () => {
    const emptyTopicId = await insertTestTopic({
      name: `Batch Empty ${suffix}`,
      slug: `batch-empty-${suffix}`,
      createdById: user.id,
    })
    const results = await getTopicExperienceInsightsBatch([
      emptyTopicId.toUpperCase(),
      topicId,
      topicId,
    ])
    expect(results.size).toBe(2)
    expect(await getTopicExperienceInsights(`{${topicId.toUpperCase()}}`)).toEqual(
      results.get(topicId),
    )
    expect(results.get(topicId)).toMatchObject({
      total_count: 5,
      approved_count: 3,
      denied_count: 2,
      pending_count: 1,
      approval_rate: 0.6,
      outcome_counts: { approved: 3, denied: 2 },
      median_credit_limits: [{ amount: 1_000_000, currency: 'usd' }],
      credit_score_distribution: { '670-739': 2, '740-799': 1, '580-669': 2 },
    })
    expect(results.get(emptyTopicId.toUpperCase())).toEqual({
      total_count: 0,
      approved_count: 0,
      denied_count: 0,
      pending_count: 0,
      outcome_counts: {},
      approval_rate: null,
      median_credit_limits: [],
      credit_score_distribution: {},
    })
  })

  it('returns correct total, approved, denied, pending counts', async () => {
    const insights = await getTopicExperienceInsights(topicId)

    expect(insights.total_count).toBeGreaterThanOrEqual(5)
    expect(insights.approved_count).toBeGreaterThanOrEqual(3)
    expect(insights.denied_count).toBeGreaterThanOrEqual(2)
    expect(insights.pending_count).toBeGreaterThanOrEqual(1)
  })

  it('returns correct approval_rate', async () => {
    const insights = await getTopicExperienceInsights(topicId)

    expect(insights.approval_rate).not.toBeNull()
    expect(insights.approval_rate).toBeGreaterThan(0)
    expect(insights.approval_rate).toBeLessThanOrEqual(1)
    // 3 out of 6 = 0.5
    expect(insights.approved_count / insights.total_count).toBeCloseTo(insights.approval_rate!, 5)
  })

  it('returns median credit limits grouped by currency', async () => {
    const insights = await getTopicExperienceInsights(topicId)

    expect(insights.median_credit_limits).toContainEqual({
      amount: 1_000_000,
      currency: 'usd',
    })
  })

  it('uses the lower observed value for an even-sample discrete median', async () => {
    const evenTopicId = await insertTestTopic({
      name: `Even Median Insights Topic ${suffix}`,
      slug: `even-median-insights-topic-${suffix}`,
      createdById: user.id,
      topicType: 'card',
    })
    await Promise.all(
      [100, 200].map(async amount => {
        await insertTestExperience({
          title: `Even Median ${amount} ${suffix}`,
          slug: `even-median-${amount}-${suffix}`,
          createdById: user.id,
          vertical: 'credit_card',
          topicId: evenTopicId,
          result: 'approved',
          creditLimit: { amount, currency: 'usd' },
        })
      }),
    )

    const insights = await getTopicExperienceInsights(evenTopicId)
    expect(insights.median_credit_limits).toEqual([{ amount: 100, currency: 'usd' }])
  })

  it('preserves the maximum JSON-safe Money amount in a median', async () => {
    const maximumTopicId = await insertTestTopic({
      name: `Maximum Median Insights Topic ${suffix}`,
      slug: `maximum-median-insights-topic-${suffix}`,
      createdById: user.id,
      topicType: 'card',
    })
    await insertTestExperience({
      title: `Maximum Median ${suffix}`,
      slug: `maximum-median-${suffix}`,
      createdById: user.id,
      vertical: 'credit_card',
      topicId: maximumTopicId,
      result: 'approved',
      creditLimit: { amount: MAX_MONEY_AMOUNT, currency: 'usd' },
    })

    const insights = await getTopicExperienceInsights(maximumTopicId)
    expect(insights.median_credit_limits).toEqual([{ amount: MAX_MONEY_AMOUNT, currency: 'usd' }])
  })

  it('returns credit_score_distribution with correct counts', async () => {
    const insights = await getTopicExperienceInsights(topicId)

    expect(insights.credit_score_distribution).toBeTypeOf('object')
    // '670-739' appears twice (approved 1 and 3)
    expect(insights.credit_score_distribution['670-739']).toBeGreaterThanOrEqual(2)
    // '580-669' appears twice (denied 1 and 2)
    expect(insights.credit_score_distribution['580-669']).toBeGreaterThanOrEqual(2)
  })

  it('aggregates only the newest public points up to the configured row cap', async () => {
    const cappedTopicId = await insertTestTopic({
      name: `Capped Insights Topic ${suffix}`,
      slug: `capped-insights-topic-${suffix}`,
      createdById: user.id,
      topicType: 'card',
    })
    await Promise.all(
      [1, 2, 3].map(index =>
        insertTestExperience({
          title: `Capped Insights ${index} ${suffix}`,
          slug: `capped-insights-${index}-${suffix}`,
          createdById: user.id,
          vertical: 'credit_card',
          topicId: cappedTopicId,
          result: 'approved',
          creditLimit: { amount: index * 100, currency: 'usd' },
        }),
      ),
    )
    await topicExperienceInsightsConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(topicExperienceInsightsConfig, {
      row_cap: 2,
    })
    try {
      let insights: Awaited<ReturnType<typeof getTopicExperienceInsights>> | undefined
      const queries = await captureScopedTestQueries(async () => {
        insights = await getTopicExperienceInsights(cappedTopicId)
      })
      const insightsQuery = queries.find(query =>
        query.text.includes('/* getTopicExperienceInsights */'),
      )
      expect(insightsQuery?.text).toMatch(/ORDER BY pdpt\.post_id DESC\s+LIMIT 2\b/)
      expect(insightsQuery?.values).not.toContain(2)
      expect(insights?.total_count).toBe(2)
      expect(insights?.approved_count).toBe(2)
    } finally {
      restore()
    }
  })

  it('filters by vertical when provided', async () => {
    // Add a bank_account experience to the same topic
    await insertTestExperience({
      title: `Insights BA ${suffix}`,
      slug: `ins-ba-${suffix}`,
      createdById: user.id,
      vertical: 'bank_account',
      topicId,
      result: 'approved',
    })

    const ccInsights = await getTopicExperienceInsights(topicId, { vertical: 'credit_card' })
    const baInsights = await getTopicExperienceInsights(topicId, { vertical: 'bank_account' })

    // CC insights should not include bank_account entry
    expect(baInsights.total_count).toBeGreaterThanOrEqual(1)
    // Bank account count should be less than total
    expect(baInsights.total_count).toBeLessThan(ccInsights.total_count)
  })
})

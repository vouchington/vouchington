import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createTestUser,
  createTestMembership,
  insertLegacyContributionAdmissionConsumptionForTest,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { closeScopedDynamicConfigContext } from '@voucha/test-helpers/dynamic-config'
import { contributionLimitConfig } from '@services/contribution-gating/limits-config'
import { callRejectedMcpTool } from '@voucha/test-helpers/mcp-tool-contract'

describe('MCP recommendation capacity envelope', () => {
  beforeAll(async () => {
    await contributionLimitConfig.waitForInitialization()
    contributionLimitConfig.unsubscribe()
  })
  afterAll(async () => {
    await closeScopedDynamicConfigContext([contributionLimitConfig])
  })
  it('reports exhausted owner capacity with the real wait from the admission ledger', async () => {
    const user = { ...(await createTestUser()), membership_plan: 'plus' as const }
    await createTestMembership({ user_id: user.id, plan: 'plus' })
    overrideDynamicConfigFieldsForTest(contributionLimitConfig, {
      topic_recommendation_plus_short_limit: 1,
    })
    await insertLegacyContributionAdmissionConsumptionForTest({
      actorId: user.id,
      source: 'topic_recommendation',
    })
    const slug = `quota-${crypto.randomUUID()}`
    const result = JSON.parse(
      await callRejectedMcpTool(
        user,
        'create_post',
        {
          idempotency_key: crypto.randomUUID(),
          post_type: 'topic_recommendation',
          markdown: 'Topic',
          topic_title: slug,
          topic_slug: slug,
        },
        ['posts:read', 'posts:write'],
      ),
    )
    expect(result.error).toMatchObject({
      status: 429,
      code: 'CONTRIBUTION_QUOTA_EXCEEDED',
      retryable: false,
      canUpgrade: false,
    })
    expect(result.error.retryAfterSeconds).toBeGreaterThan(0)
    expect(result.error.retryAfterSeconds).toBeLessThanOrEqual(3_600)
  })
})

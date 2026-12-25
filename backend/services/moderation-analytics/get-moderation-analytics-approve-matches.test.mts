import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestAgentModeration,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestPost,
} from '@voucha/test-helpers'
import { getModerationAnalytics } from './get-moderation-analytics.mts'

describe('getModerationAnalytics Approve rule matches', () => {
  it('counts breaks matches as automod actions and leaves out Approve matches', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const rule = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
    })
    for (const [ruleQuestion, confidence] of [
      ['breaks', 0.95],
      ['fits', 0.6],
    ] as const) {
      const suffix = createRandomString(8)
      const postId = await insertTestPost({
        title: `Analytics post ${suffix}`,
        slug: `analytics-post-${suffix}`,
        markdown: `Analytics ${suffix}`,
        createdById: owner.id,
        communityId: community.id,
      })
      await insertTestAgentModeration({
        postId,
        promptId: rule.id,
        agentId: rule.agent_id,
        flagged: true,
        results: { flagged: true, confidence_score: confidence },
        ruleQuestion,
      })
    }

    const { automod_performance: performance } = await getModerationAnalytics('7d', {
      type: 'community',
      communityId: community.id,
    })

    expect(performance.total_actions).toBe(1)
    expect(performance.sources).toEqual([{ source_type: 'community_prompt', count: 1 }])
    expect(performance.confidence_distribution).toEqual([{ bucket: '0.90+', count: 1 }])
    expect(performance.actions_over_time.map(day => day.count)).toEqual([1])
  })
})

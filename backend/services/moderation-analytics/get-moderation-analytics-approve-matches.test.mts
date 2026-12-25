import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestAgentModeration,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityPostReview,
  insertTestPost,
  setTestCommunityPostReviewAutomodFlag,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import {
  recordAutomodActionFeedback,
  searchRecentAutomodActions,
} from '../moderation-training/index.mts'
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

  it('counts labels on holds as reviews and leaves out labels on approvals', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const rule = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
    })
    // A wrong hold and a wrong approval, then a correct approval.
    for (const [action, outcome] of [
      ['hold', 'false_positive'],
      ['approve', 'false_positive'],
      ['approve', 'true_positive'],
    ] as const) {
      const suffix = createRandomString(8)
      const postId = await insertTestPost({
        title: `Reviewed post ${suffix}`,
        slug: `reviewed-post-${suffix}`,
        markdown: `Reviewed ${suffix}`,
        createdById: owner.id,
        communityId: community.id,
      })
      await insertTestAgentModeration({
        postId,
        promptId: rule.id,
        agentId: rule.agent_id,
        flagged: true,
        ruleQuestion: action === 'approve' ? 'fits' : 'breaks',
      })
      await insertTestCommunityPostReview({
        communityId: community.id,
        postId,
        submittedById: owner.id,
      })
      const flaggedAt = new Date()
      await updateTestCommunityPostReviewState({
        communityId: community.id,
        postId,
        approvedAt: action === 'approve' ? flaggedAt : null,
      })
      await setTestCommunityPostReviewAutomodFlag({ postId, ruleId: rule.id, action, flaggedAt })
      const { actions } = await searchRecentAutomodActions(community.id, {
        sourceType: 'community_prompt',
      })
      await recordAutomodActionFeedback({
        communityId: community.id,
        sourceKey: actions.find(item => item.post_id === postId)!.source_key,
        actorUserId: owner.id,
        outcome,
        action: 'label_only',
      })
    }

    const { automod_performance: performance } = await getModerationAnalytics('7d', {
      type: 'community',
      communityId: community.id,
    })

    expect(performance).toMatchObject({
      total_actions: 1,
      reviewed_count: 1,
      false_positive_count: 1,
      false_positive_rate: 1,
    })
  })
})

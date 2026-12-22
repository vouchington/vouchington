import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestAgent,
  createTestUser,
  getLatestPostClearanceTransparencyCategories,
  getLatestPostClearanceTransparencyCommunityId,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestPost,
  setPostSpamDetectionResults,
  setTestPostClearanceStatus,
  updatePostModerationData,
} from '@voucha/test-helpers'
import { recordAutomodActionFeedback } from '@services/moderation-training/automod-feedback'
import { getModerationAnalytics } from './get-moderation-analytics.mts'

describe('automod feedback transparency attribution', () => {
  it('counts community flags by source without assigning a publication action to each flag', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    const rule = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
      slotAllocated: true,
    })
    const postId = await insertTestPost({
      title: 'Flagged discussion',
      slug: `flagged-${crypto.randomUUID()}`,
      markdown: 'Discount offer',
      createdById: owner.id,
      postType: 'discussion',
    })
    await insertTestAgentModeration({
      postId,
      agentId: rule.agent_id,
      promptId: rule.id,
      flagged: true,
    })
    const metrics = await getModerationAnalytics('7d', {
      type: 'community',
      communityId: community.id,
    })
    expect(metrics.automod_performance.sources).toEqual([
      { source_type: 'community_prompt', count: 1 },
    ])
  })

  it('keeps every jointly flagged post-level source when an agent feedback removal is confirmed', async () => {
    const suffix = crypto.randomUUID().slice(0, 8)
    const owner = await createTestUser()
    const author = await createTestUser()
    const community = await insertTestCommunity({
      createdById: owner.id,
      name: `Automod Feedback Sources ${suffix}`,
      slug: `automod-feedback-sources-${suffix}`,
    })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const postId = await insertTestPost({
      title: `Feedback Sources ${suffix}`,
      slug: `automod-feedback-sources-post-${suffix}`,
      createdById: author.id,
      markdown: 'flagged post',
      communityId: community.id,
    })
    await setTestPostClearanceStatus(postId, 'in_review')
    await updatePostModerationData(
      postId,
      Buffer.alloc(32, 1),
      [{ flagged: true, categories: { spam: true } }],
      true,
    )
    await setPostSpamDetectionResults(postId, [{ signal: 'spam', score: 0.9, flagged: true }])
    const agent = await createTestAgent({
      agentType: 'moderator',
      slug: `feedback-sources-${suffix}`,
      activated: true,
    })
    const promptId = await insertTestAgentPrompt({ agentId: agent.id })
    const moderationId = await insertTestAgentModeration({
      postId,
      agentId: agent.id,
      promptId,
      flagged: true,
      results: { flagged: true },
    })
    await recordAutomodActionFeedback({
      communityId: community.id,
      sourceKey: `agent_moderation:${moderationId}`,
      actorUserId: owner.id,
      outcome: 'true_positive',
      action: 'keep_removed',
    })

    await expect(getLatestPostClearanceTransparencyCategories(postId)).resolves.toEqual([
      'openai_omni',
      'spam_detection',
    ])
    const metrics = await getModerationAnalytics('7d', {
      type: 'community',
      communityId: community.id,
    })
    expect(metrics.automod_performance.sources).toEqual(
      expect.arrayContaining([
        { source_type: 'openai_omni', count: 1 },
        { source_type: 'spam_detection', count: 1 },
      ]),
    )
    expect(metrics.automod_performance.sources).not.toEqual(
      expect.arrayContaining([{ source_type: 'post_clearance_reject', count: 1 }]),
    )
    await expect(getLatestPostClearanceTransparencyCommunityId(postId)).resolves.toBe(community.id)
  })
})

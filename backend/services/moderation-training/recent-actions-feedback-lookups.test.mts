import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestAgent,
  createTestUser,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  insertTestCommunity,
  insertTestPost,
  setPostOpenAIModerationFlaggedOnly,
  setPostSpamDetectionResults,
  setTestPostClearanceStatus,
} from '@voucha/test-helpers'
import { recordModerationTrainingFeedback } from './feedback.mts'
import { parseAutomodActionSourceKey, searchRecentAutomodActions } from './recent-actions.mts'

describe('recent automod action feedback lookups', () => {
  it('uses only the latest automod feedback row per action in stats and excludes reviewed actions from pages', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-latest-feedback-${random}`,
    })
    const moderator = await createTestAgent({
      agentType: 'moderator',
      slug: `latest-feedback-agent-${random}`,
      activated: true,
    })
    const promptId = await insertTestAgentPrompt({ agentId: moderator.id })

    const clearancePostId = await insertTestPost({
      title: `Clearance multi-feedback ${random}`,
      slug: `clearance-multi-feedback-${random}`,
      createdById: owner.id,
      markdown: `Clearance multi-feedback ${random}.`,
      communityId: community.id,
      postType: 'discussion',
      clearanceStatus: 'rejected',
    })
    await setPostOpenAIModerationFlaggedOnly(clearancePostId, true)

    const agentPostId = await insertTestPost({
      title: `Agent multi-feedback ${random}`,
      slug: `agent-multi-feedback-${random}`,
      createdById: owner.id,
      markdown: `Agent multi-feedback ${random}.`,
      communityId: community.id,
      postType: 'discussion',
      clearanceStatus: 'rejected',
    })
    await setTestPostClearanceStatus(agentPostId, 'rejected')
    const agentModerationId = await insertTestAgentModeration({
      postId: agentPostId,
      agentId: moderator.id,
      promptId,
      flagged: true,
      results: { flagged: true, confidence_score: 0.4 },
    })

    const unreviewedPostId = await insertTestPost({
      title: `Unreviewed spam ${random}`,
      slug: `unreviewed-spam-${random}`,
      createdById: owner.id,
      markdown: `Unreviewed spam ${random}.`,
      communityId: community.id,
      postType: 'discussion',
      clearanceStatus: 'rejected',
    })
    await setPostSpamDetectionResults(unreviewedPostId, [
      { signal: 'spam', score: 0.25, flagged: true },
    ])

    const initialClearance = await searchRecentAutomodActions(community.id, {
      sourceType: 'openai_omni',
    })
    const parsedClearance = parseAutomodActionSourceKey(initialClearance.actions[0]!.source_key)
    expect(parsedClearance?.inputSha256).toBeTruthy()

    // Older false_positive superseded by newer true_positive -> stats must count 0 false positives.
    await recordModerationTrainingFeedback({
      trainingEvidence: 'staff_or_user',
      sourceType: 'openai_omni',
      eventType: 'automod_reviewed',
      label: 'false_positive',
      humanAction: 'label_only',
      actorUserId: owner.id,
      communityId: community.id,
      postId: clearancePostId,
      inputSha256: parsedClearance!.inputSha256,
    })
    await recordModerationTrainingFeedback({
      trainingEvidence: 'staff_or_user',
      sourceType: 'openai_omni',
      eventType: 'automod_reviewed',
      label: 'true_positive',
      humanAction: 'keep_removed',
      actorUserId: owner.id,
      communityId: community.id,
      postId: clearancePostId,
      inputSha256: parsedClearance!.inputSha256,
    })

    // Older true_positive superseded by newer false_positive -> stats must count 1 false positive.
    await recordModerationTrainingFeedback({
      trainingEvidence: 'staff_or_user',
      sourceType: 'agent_moderation',
      eventType: 'automod_reviewed',
      label: 'true_positive',
      humanAction: 'keep_removed',
      actorUserId: owner.id,
      communityId: community.id,
      postId: agentPostId,
      agentModerationId,
    })
    await recordModerationTrainingFeedback({
      trainingEvidence: 'staff_or_user',
      sourceType: 'agent_moderation',
      eventType: 'automod_reviewed',
      label: 'false_positive',
      humanAction: 'label_only',
      actorUserId: owner.id,
      communityId: community.id,
      postId: agentPostId,
      agentModerationId,
    })

    const overall = await searchRecentAutomodActions(community.id)
    expect(overall.actions.map(action => action.post_id)).toEqual([unreviewedPostId])
    expect(overall.stats).toEqual({
      total_count: 3,
      false_positive_count: 1,
      false_positive_rate: 1 / 3,
    })

    const filteredByAgent = await searchRecentAutomodActions(community.id, {
      agentSlug: moderator.slug,
      postType: 'discussion',
      maxConfidence: 0.5,
    })
    expect(filteredByAgent.actions).toEqual([])
    expect(filteredByAgent.stats).toEqual({
      total_count: 1,
      false_positive_count: 1,
      false_positive_rate: 1,
    })

    const filteredByConfidence = await searchRecentAutomodActions(community.id, {
      sourceType: 'spam_detection',
      maxConfidence: 0.3,
    })
    expect(filteredByConfidence.actions.map(action => action.post_id)).toEqual([unreviewedPostId])
    expect(filteredByConfidence.stats).toEqual({
      total_count: 1,
      false_positive_count: 0,
      false_positive_rate: 0,
    })
  })

  it('builds comment post_href from the root post after paging', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-comment-href-${random}`,
    })
    const rootPostId = await insertTestPost({
      title: `Root blog ${random}`,
      slug: `root-blog-${random}`,
      createdById: owner.id,
      markdown: `Root blog ${random}.`,
      communityId: community.id,
      postType: 'blog_post',
    })
    const commentPostId = await insertTestPost({
      title: '',
      slug: `comment-href-${random}`,
      createdById: owner.id,
      markdown: `Flagged comment ${random}.`,
      communityId: community.id,
      postType: 'comment',
      rootId: rootPostId,
      parentId: rootPostId,
      clearanceStatus: 'rejected',
    })
    await setPostOpenAIModerationFlaggedOnly(commentPostId, true)

    const result = await searchRecentAutomodActions(community.id, {
      sourceType: 'openai_omni',
    })
    expect(result.actions).toEqual([
      expect.objectContaining({
        post_id: commentPostId,
        post_type: 'comment',
        post_href: `/blog-post/${rootPostId}/comment/${commentPostId}`,
      }),
    ])
    expect(result.actions[0]).not.toHaveProperty('root_post_id')
  })
})

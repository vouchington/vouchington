import { setTestCommunityAutomodAction } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  deleteTestAgentModerations,
  setTestCommunityAgentPromptDeletedAt,
  createRandomString,
  createTestUser,
  getTestPostClearanceState,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestAgentModeration,
  insertTestPost,
  setTestCommunityPostReviewAutomodFlag,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { getAutomodFeedbackContext } from './automod-feedback-context.mts'
import { hasOtherActiveAutomodSignals } from './active-signals.mts'
import { recordAutomodActionFeedback } from './automod-feedback.mts'
import { searchRecentAutomodActions } from './recent-actions.mts'

// See moderation-training.test.mts for the agent-moderation flow, which shares this setup
// pattern but not any variables with the community-prompt flow below.
//
// Uses insertTestPost (raw insert) rather than @services/posts' createPost: communities
// depends on moderation-training (forward), so a moderation-training->posts devDependency
// combined with posts->communities would form a 3-cycle. These tests only assert on
// searchRecentAutomodActions/recordAutomodActionFeedback behavior driven by manually-set
// community-post-review state and agent-moderation rows, not on createPost's real
// write-path side effects.
describe('moderation-training feedback', () => {
  it.each([
    'newer record-only match',
    'action edited after removal',
    'deleted moderation',
    'soft-deleted rule',
  ] as const)('keeps attribution consistent for a %s', async scenario => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const rule = { communityId: community.id, createdById: owner.id, slotAllocated: true }
    const removal = await insertTestCommunityAgentPrompt({ ...rule, prompt: 'No referral links' })
    await setTestCommunityAutomodAction(community.id, 'unpublish')
    const postId = await insertTestPost({
      title: 'Save 20% with my referral link',
      slug: `referral-offer-${createRandomString(8)}`,
      createdById: owner.id,
      markdown: 'Use my referral link for 20% off.',
      postType: 'discussion',
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId,
      submittedById: owner.id,
    })
    const flaggedAt = new Date()
    const match = { postId, flagged: true, occurredAt: flaggedAt }
    const removalId = await insertTestAgentModeration({
      ...match,
      agentId: removal.agent_id,
      promptId: removal.id,
    })
    const record = await insertTestCommunityAgentPrompt({
      ...rule,
      prompt: 'Track discount offers',
    })
    expect(record.automod_action).toBe('record_only')
    const newestId = await insertTestAgentModeration({
      ...match,
      agentId: record.agent_id,
      promptId: record.id,
      occurredAtSequence: 1,
    })
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId,
      unpublishedAt: flaggedAt,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId,
      action: 'unpublish',
      flaggedAt,
      ruleId: removal.id,
    })
    if (scenario === 'action edited after removal') {
      await setTestCommunityAutomodAction(community.id, 'hold')
    }
    if (scenario === 'deleted moderation') await deleteTestAgentModerations([removalId])
    if (scenario === 'soft-deleted rule')
      await setTestCommunityAgentPromptDeletedAt(removal.id, new Date())
    const deleted = scenario === 'deleted moderation'
    const { actions } = await searchRecentAutomodActions(community.id, {
      sourceType: 'community_prompt',
      limit: 5,
    })
    await using query = await beginTransaction()
    const context = (id: string) =>
      getAutomodFeedbackContext(community.id, 'community_prompt', id, null, { query })
    const other = (sourceId: string) =>
      hasOtherActiveAutomodSignals({
        query,
        communityId: community.id,
        postId,
        sourceType: 'community_prompt',
        sourceId,
        inputSha256: null,
      })
    expect(await context(newestId)).toBeNull()
    expect(await other(removalId)).toBe(false)
    expect(await other(newestId)).toBe(!deleted)
    expect((await context(removalId))?.agent_moderation_id ?? null).toBe(deleted ? null : removalId)
    await query.commit()
    expect(actions).toMatchObject(
      deleted
        ? []
        : [
            {
              post_id: postId,
              agent_moderation_id: removalId,
              automod_action: 'unpublish',
              current_state: 'unpublished',
            },
          ],
    )
    if (deleted) return
    const feedback = await recordAutomodActionFeedback({
      communityId: community.id,
      sourceKey: actions[0]!.source_key,
      actorUserId: owner.id,
      outcome: 'true_positive',
      action: 'keep_removed',
    })
    expect(feedback.agent_moderation_id).toBe(removalId)
  })

  it('records community-prompt automod feedback only for posts the unpublish action removed', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-feedback-prompts-${random}`,
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: owner.id,
      role: 'owner',
    })
    const unpublishPrompt = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
      slotAllocated: true,
    })
    await setTestCommunityAutomodAction(community.id, 'unpublish')
    const approvedHoldPostId = await insertTestPost({
      title: `Prompt approved hold ${random}`,
      slug: `prompt-approved-hold-${random}`,
      createdById: owner.id,
      markdown: `Prompt approved hold ${random}.`,
      postType: 'discussion',
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: approvedHoldPostId,
      submittedById: owner.id,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId: approvedHoldPostId,
      ruleId: unpublishPrompt.id,
      action: 'hold',
    })
    await insertTestAgentModeration({
      postId: approvedHoldPostId,
      agentId: unpublishPrompt.agent_id,
      promptId: unpublishPrompt.id,
      flagged: true,
    })
    const flaggedAt = new Date()
    const promptPostId = await insertTestPost({
      title: `Prompt candidate ${random}`,
      slug: `prompt-candidate-${random}`,
      createdById: owner.id,
      markdown: `Prompt candidate ${random}.`,
      postType: 'discussion',
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: promptPostId,
      submittedById: owner.id,
    })
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId: promptPostId,
      unpublishedAt: flaggedAt,
    })
    await insertTestAgentModeration({
      postId: promptPostId,
      agentId: unpublishPrompt.agent_id,
      promptId: unpublishPrompt.id,
      flagged: true,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId: promptPostId,
      ruleId: unpublishPrompt.id,
      action: 'unpublish',
      flaggedAt,
    })

    const promptActions = await searchRecentAutomodActions(community.id, {
      sourceType: 'community_prompt',
      limit: 5,
    })
    // A hold a moderator has since approved is no longer waiting, so there is nothing to review.
    expect(promptActions.actions).toEqual([
      expect.objectContaining({
        post_id: promptPostId,
        automod_action: 'unpublish',
        community_id: community.id,
        source_type: 'community_prompt',
      }),
    ])
    const promptFeedback = await recordAutomodActionFeedback({
      communityId: community.id,
      sourceKey: promptActions.actions[0]!.source_key,
      actorUserId: owner.id,
      outcome: 'false_positive',
      action: 'reinstate',
      reasonCode: 'too_strict',
      note: 'Allowed after prompt review.',
    })
    expect(promptFeedback).toMatchObject({
      source_type: 'community_prompt',
      label: 'false_positive',
      human_action: 'reinstate',
    })

    const keepPromptPostId = await insertTestPost({
      title: `Prompt keep removed ${random}`,
      slug: `prompt-keep-removed-${random}`,
      createdById: owner.id,
      markdown: `Prompt keep removed ${random}.`,
      postType: 'discussion',
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: keepPromptPostId,
      submittedById: owner.id,
    })
    const keepFlaggedAt = new Date()
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId: keepPromptPostId,
      unpublishedAt: keepFlaggedAt,
    })
    await insertTestAgentModeration({
      postId: keepPromptPostId,
      agentId: unpublishPrompt.agent_id,
      promptId: unpublishPrompt.id,
      flagged: true,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId: keepPromptPostId,
      ruleId: unpublishPrompt.id,
      action: 'unpublish',
      flaggedAt: keepFlaggedAt,
    })

    const keepPromptActions = await searchRecentAutomodActions(community.id, {
      sourceType: 'community_prompt',
      limit: 5,
    })
    const keepPromptAction = keepPromptActions.actions.find(
      item => item.post_id === keepPromptPostId,
    )
    expect(keepPromptAction).toBeTruthy()
    await recordAutomodActionFeedback({
      communityId: community.id,
      sourceKey: keepPromptAction!.source_key,
      actorUserId: owner.id,
      outcome: 'true_positive',
      action: 'keep_removed',
    })
    expect(await getTestPostClearanceState(keepPromptPostId)).toMatchObject({
      rejected_at: null,
    })
  })
})

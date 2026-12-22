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
import { recordAutomodActionFeedback, searchRecentAutomodActions } from './index.mts'

/** A published post a rule has held, so it is waiting for a moderator again. */
async function heldPost() {
  const owner = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id })
  const rule = await insertTestCommunityAgentPrompt({
    communityId: community.id,
    createdById: owner.id,
    slotAllocated: true,
  })
  const random = createRandomString(8)
  const postId = await insertTestPost({
    title: `Held ${random}`,
    slug: `held-${random}`,
    createdById: owner.id,
    markdown: `Held ${random}.`,
  })
  await insertTestCommunityPostReview({
    communityId: community.id,
    postId,
    submittedById: owner.id,
  })
  await updateTestCommunityPostReviewState({ communityId: community.id, postId, approvedAt: null })
  await insertTestAgentModeration({
    postId,
    agentId: rule.agent_id,
    promptId: rule.id,
    flagged: true,
  })
  await setTestCommunityPostReviewAutomodFlag({ postId, ruleId: rule.id, action: 'hold' })
  return { owner, community, postId }
}

const recentActions = async (communityId: string) =>
  (await searchRecentAutomodActions(communityId, { sourceType: 'community_prompt', limit: 5 }))
    .actions

describe('automod feedback on a held post', () => {
  it('lists a waiting hold until it is labelled, and only takes a label', async () => {
    const { owner, community, postId } = await heldPost()
    const actions = await recentActions(community.id)
    expect(actions).toMatchObject([
      { post_id: postId, automod_action: 'hold', current_state: 'held' },
    ])

    const feedback = {
      communityId: community.id,
      sourceKey: actions[0]!.source_key,
      actorUserId: owner.id,
      outcome: 'false_positive',
    } as const
    await expect(
      recordAutomodActionFeedback({ ...feedback, action: 'reinstate' }),
    ).rejects.toMatchObject({ status: 422 })
    await expect(
      recordAutomodActionFeedback({ ...feedback, action: 'label_only' }),
    ).resolves.toMatchObject({ label: 'false_positive', human_action: 'label_only' })
    expect(await recentActions(community.id)).toEqual([])
  })

  it('drops the hold once a moderator has decided', async () => {
    const { community, postId } = await heldPost()

    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId,
      approvedAt: new Date(),
    })

    expect(await recentActions(community.id)).toEqual([])
  })
})

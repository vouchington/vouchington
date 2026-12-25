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

/** A post an Approve rule published. */
async function approvedPost() {
  const owner = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id })
  const rule = await insertTestCommunityAgentPrompt({
    communityId: community.id,
    createdById: owner.id,
    slotAllocated: true,
  })
  const random = createRandomString(8)
  const postId = await insertTestPost({
    title: `Approved ${random}`,
    slug: `approved-${random}`,
    createdById: owner.id,
    markdown: `Approved ${random}.`,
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
    approvedAt: flaggedAt,
  })
  await insertTestAgentModeration({
    postId,
    agentId: rule.agent_id,
    promptId: rule.id,
    flagged: true,
    ruleQuestion: 'fits',
  })
  await setTestCommunityPostReviewAutomodFlag({
    postId,
    ruleId: rule.id,
    action: 'approve',
    flaggedAt,
  })
  return { owner, community, postId }
}

describe('automod feedback on an approval', () => {
  it.each([
    { verdict: 'correct', outcome: 'true_positive', label: 'true_negative', markedWrong: 0 },
    {
      verdict: 'wrong',
      outcome: 'false_positive',
      label: 'false_negative_candidate',
      markedWrong: 1,
    },
  ] as const)(
    'stores a $verdict approval as $label and shows it reviewed',
    async ({ outcome, label, markedWrong }) => {
      const { owner, community, postId } = await approvedPost()
      const list = () =>
        searchRecentAutomodActions(community.id, { sourceType: 'community_prompt', limit: 5 })
      const before = await list()
      expect(before.actions).toMatchObject([{ post_id: postId, current_state: 'approved' }])

      const feedback = {
        communityId: community.id,
        sourceKey: before.actions[0]!.source_key,
        actorUserId: owner.id,
        outcome,
        action: 'label_only',
      } as const
      await expect(recordAutomodActionFeedback(feedback)).resolves.toMatchObject({ label })
      await expect(recordAutomodActionFeedback(feedback)).rejects.toMatchObject({ status: 409 })

      const after = await list()
      expect(after.actions).toEqual([])
      // The review page still counts a wrong approval among the actions marked wrong, both while
      // the post is listed and after it has left the list.
      expect(after.stats).toMatchObject({ total_count: 1, false_positive_count: markedWrong })
      await updateTestCommunityPostReviewState({
        communityId: community.id,
        postId,
        unpublishedAt: new Date(),
      })
      expect((await list()).stats).toMatchObject({
        total_count: markedWrong,
        false_positive_count: markedWrong,
      })
    },
  )
})

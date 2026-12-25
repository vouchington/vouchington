import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestAgentModeration,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestPost,
} from '@voucha/test-helpers'
import { getLatestTestModerationTrainingFeedback } from '@voucha/test-helpers/entities/moderation-training-feedbacks'
import { recordAgentModerationVoteTrainingFeedback } from './agent-moderation-vote-feedback.mts'

describe('agent moderation vote training feedback', () => {
  it.each([
    { ruleQuestion: 'fits', score: 1, humanAction: 'accuracy_upvote', label: 'true_negative' },
    {
      ruleQuestion: 'fits',
      score: -1,
      humanAction: 'accuracy_downvote',
      label: 'false_negative_candidate',
    },
    { ruleQuestion: 'breaks', score: 1, humanAction: 'accuracy_upvote', label: 'true_positive' },
    {
      ruleQuestion: 'breaks',
      score: -1,
      humanAction: 'accuracy_downvote',
      label: 'false_positive',
    },
  ] as const)(
    'labels a $humanAction on a $ruleQuestion match $label',
    async ({ ruleQuestion, score, humanAction, label }) => {
      const staff = await createTestUser()
      const community = await insertTestCommunity({ createdById: staff.id })
      const rule = await insertTestCommunityAgentPrompt({
        communityId: community.id,
        createdById: staff.id,
      })
      const suffix = createRandomString(8)
      const postId = await insertTestPost({
        title: `Voted post ${suffix}`,
        slug: `voted-post-${suffix}`,
        markdown: `Voted ${suffix}`,
        createdById: staff.id,
        communityId: community.id,
      })
      const agentModerationId = await insertTestAgentModeration({
        postId,
        promptId: rule.id,
        agentId: rule.agent_id,
        flagged: true,
        results: { flagged: true },
        ruleQuestion,
      })

      await recordAgentModerationVoteTrainingFeedback({
        trainingEvidence: 'staff_or_user',
        actorUserId: staff.id,
        agentModerationId,
        score,
      })

      await expect(
        getLatestTestModerationTrainingFeedback({
          postId,
          sourceType: 'agent_moderation_vote',
          humanAction,
        }),
      ).resolves.toMatchObject({ label })
    },
  )
})

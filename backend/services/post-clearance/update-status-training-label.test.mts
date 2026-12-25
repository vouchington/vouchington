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
import { updateClearanceStatus } from './update-status.mts'

describe('updateClearanceStatus training label', () => {
  it.each([
    { ruleQuestion: 'fits', label: 'true_negative' },
    { ruleQuestion: 'breaks', label: 'false_positive' },
  ] as const)(
    'labels the approval of a held post matched by a $ruleQuestion rule $label',
    async ({ ruleQuestion, label }) => {
      const staff = await createTestUser()
      const community = await insertTestCommunity({ createdById: staff.id })
      const rule = await insertTestCommunityAgentPrompt({
        communityId: community.id,
        createdById: staff.id,
      })
      const suffix = createRandomString(8)
      const postId = await insertTestPost({
        title: `Held post ${suffix}`,
        slug: `held-post-${suffix}`,
        markdown: `Held ${suffix}`,
        createdById: staff.id,
        communityId: community.id,
        clearanceStatus: 'in_review',
      })
      await insertTestAgentModeration({
        postId,
        promptId: rule.id,
        agentId: rule.agent_id,
        flagged: true,
        results: { flagged: true },
        ruleQuestion,
      })

      await updateClearanceStatus(postId, 'approved', staff.id, 'staff_or_user')

      await expect(
        getLatestTestModerationTrainingFeedback({
          postId,
          sourceType: 'community_review',
          humanAction: 'clearance_approved',
        }),
      ).resolves.toMatchObject({ label })
    },
  )
})

import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  getTestPostClearanceState,
  insertTestCommunity,
  insertTestPost,
  setPostOpenAIModerationFlaggedOnly,
  setPostSpamDetectionResults,
} from '@voucha/test-helpers'
import { recordAutomodActionFeedback } from './automod-feedback.mts'
import { recordModerationTrainingFeedback } from './feedback.mts'
import { parseAutomodActionSourceKey, searchRecentAutomodActions } from './recent-actions.mts'

describe('recent automod actions OpenAI source keys', () => {
  it('uses the canonical content digest in OpenAI source keys', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-openai-null-input-${random}`,
    })
    const postId = await insertTestPost({
      title: `OpenAI null input candidate ${random}`,
      slug: `openai-null-input-candidate-${random}`,
      createdById: owner.id,
      markdown: `OpenAI null input candidate ${random}.`,
      communityId: community.id,
      postType: 'discussion',
      clearanceStatus: 'rejected',
    })
    await setPostOpenAIModerationFlaggedOnly(postId, true)

    const actions = await searchRecentAutomodActions(community.id, {
      sourceType: 'openai_omni',
      limit: 5,
    })

    expect(actions.actions.map(item => item.post_id)).toContain(postId)
    expect(actions.actions.every(item => item.source_key !== null)).toBe(true)
  })

  it('keeps OpenAI signals active when reviewing another source', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `training-openai-null-active-${random}`,
    })
    const postId = await insertTestPost({
      title: `OpenAI null active candidate ${random}`,
      slug: `openai-null-active-candidate-${random}`,
      createdById: owner.id,
      markdown: `OpenAI null active candidate ${random}.`,
      communityId: community.id,
      postType: 'discussion',
      clearanceStatus: 'rejected',
    })
    await setPostOpenAIModerationFlaggedOnly(postId, true)
    await setPostSpamDetectionResults(postId, [{ signal: 'spam', score: 0.9, flagged: true }])
    const spamSourceKey = (
      await searchRecentAutomodActions(community.id, { sourceType: 'spam_detection' })
    ).actions.find(item => item.post_id === postId)?.source_key
    expect(spamSourceKey).toBeTruthy()

    const feedback = await recordAutomodActionFeedback({
      communityId: community.id,
      sourceKey: spamSourceKey!,
      actorUserId: owner.id,
      outcome: 'false_positive',
      action: 'reinstate',
    })

    expect(feedback).toMatchObject({ applied_action: false })
    expect(await getTestPostClearanceState(postId)).toMatchObject({
      approved_at: null,
      rejected_at: expect.any(Date),
    })
  })

  it('hides reviewed actions and counts only the latest label for their current input', async () => {
    const owner = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({ createdById: owner.id })
    const postId = await insertTestPost({
      title: 'Reviewed automod action',
      slug: `reviewed-automod-action-${random}`,
      markdown: 'An action with feedback for two content versions.',
      createdById: owner.id,
      communityId: community.id,
      postType: 'discussion',
      clearanceStatus: 'rejected',
    })
    await setPostOpenAIModerationFlaggedOnly(postId, true)
    const readActions = () =>
      searchRecentAutomodActions(community.id, { sourceType: 'openai_omni' })
    const { actions } = await readActions()
    const action = actions.find(candidate => candidate.post_id === postId)!
    const inputSha256 = parseAutomodActionSourceKey(action.source_key)?.inputSha256
    expect(inputSha256).toBeInstanceOf(Buffer)

    const feedback = {
      trainingEvidence: 'staff_or_user',
      eventType: 'automod_reviewed',
      humanAction: 'label_only',
      sourceType: 'openai_omni',
      communityId: community.id,
      postId,
    } as const
    await recordModerationTrainingFeedback({
      ...feedback,
      inputSha256: Buffer.from(inputSha256!.map(byte => byte ^ 255)),
      label: 'false_positive',
    })
    const afterOlderInput = await readActions()
    expect(afterOlderInput.actions.map(candidate => candidate.source_key)).toEqual([
      action.source_key,
    ])
    expect(afterOlderInput.stats).toEqual({
      total_count: 2,
      false_positive_count: 1,
      false_positive_rate: 0.5,
    })

    await recordModerationTrainingFeedback({ ...feedback, inputSha256, label: 'false_positive' })
    await recordModerationTrainingFeedback({ ...feedback, inputSha256, label: 'true_positive' })
    const afterCurrentInput = await readActions()
    expect(afterCurrentInput.actions).toEqual([])
    expect(afterCurrentInput.stats).toEqual(afterOlderInput.stats)
  })
})

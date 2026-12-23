import { CONFLICT } from '@modules/on-error/error-codes'
import { recordAutomodActionFeedback } from '@services/moderation-training'
import { setPostClearanceStatus } from '@services/post-clearance'
import {
  createRandomString,
  createTestAgent,
  createTestUser,
  getLatestTestModerationTrainingFeedback,
  getTestCurrentPostClearance,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  insertTestCommunity,
  insertTestPost,
  setPostSpamDetectionResults,
  setTestPostClearanceStatus,
  updatePostModerationData,
} from '@voucha/test-helpers'
import { runCleanupBehindTestWrite } from '@voucha/test-helpers/postgres-client-lock-observer'
import { describe, expect, it } from 'vitest'

type ClearanceSource = 'openai_omni' | 'spam_detection' | 'agent_moderation'

const SOURCES: ClearanceSource[] = ['openai_omni', 'spam_detection', 'agent_moderation']

/** A community post that one automod source flagged, not yet decided. */
async function createFlaggedPost(source: ClearanceSource) {
  const [owner, staff] = await Promise.all([createTestUser(), createTestUser()])
  const random = createRandomString(8)
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `staff-decision-${random}`,
  })
  const postId = await insertTestPost({
    title: `Staff decision ${random}`,
    slug: `staff-decision-${random}`,
    createdById: owner.id,
    markdown: `Staff decision ${random}.`,
    communityId: community.id,
  })
  const digest = Buffer.alloc(32, 1)
  await updatePostModerationData(postId, digest, [], source === 'openai_omni')
  let sourceKey = `${source}:${postId}:${digest.toString('hex')}`
  if (source === 'spam_detection') {
    await setPostSpamDetectionResults(postId, [{ signal: 'spam', score: 0.9, flagged: true }])
  }
  if (source === 'agent_moderation') {
    const agent = await createTestAgent({ slug: `staff-decision-${random}`, activated: true })
    const moderationId = await insertTestAgentModeration({
      postId,
      agentId: agent.id,
      promptId: await insertTestAgentPrompt({ agentId: agent.id }),
      flagged: true,
    })
    sourceKey = `agent_moderation:${moderationId}`
  }
  const reinstate = () =>
    recordAutomodActionFeedback({
      communityId: community.id,
      sourceKey,
      actorUserId: owner.id,
      outcome: 'false_positive',
      action: 'reinstate',
    })
  return { owner, staff, community, postId, sourceKey, reinstate }
}

const STAFF_DECISION = { reasonCode: 'staff_rejected', platformOverride: true }

describe('automod feedback on a platform staff decision', () => {
  it.each(SOURCES)('leaves a staff rejection in place for %s', async source => {
    const post = await createFlaggedPost(source)
    await setPostClearanceStatus(post.postId, 'rejected', post.staff.id, {}, {}, STAFF_DECISION)
    const decided = await getTestCurrentPostClearance(post.postId)

    await expect(post.reinstate()).resolves.toMatchObject({
      label: 'false_positive',
      applied_action: false,
    })
    expect(await getTestCurrentPostClearance(post.postId)).toEqual(decided)
    expect(decided).toMatchObject({
      clearance_status: 'rejected',
      clearance_is_platform_override: true,
    })
  })

  it.each(SOURCES)('reinstates an automod-only rejection for %s', async source => {
    const post = await createFlaggedPost(source)
    await setTestPostClearanceStatus(post.postId, 'rejected')

    await expect(post.reinstate()).resolves.toMatchObject({ applied_action: true })
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'approved',
    })
  })

  it('leaves a proof-deadline removal in place', async () => {
    const post = await createFlaggedPost('openai_omni')
    await setPostClearanceStatus(
      post.postId,
      'rejected',
      post.staff.id,
      {},
      {},
      { reasonCode: 'proof_deadline_expired' },
    )

    await expect(post.reinstate()).resolves.toMatchObject({ applied_action: false })
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'rejected',
    })
  })

  it('does not let keep removed replace a staff hold', async () => {
    const post = await createFlaggedPost('agent_moderation')
    await setPostClearanceStatus(post.postId, 'in_review', post.staff.id, {}, {}, STAFF_DECISION)
    const held = await getTestCurrentPostClearance(post.postId)

    const result = await recordAutomodActionFeedback({
      communityId: post.community.id,
      sourceKey: post.sourceKey,
      actorUserId: post.owner.id,
      outcome: 'true_positive',
      action: 'keep_removed',
    })

    expect(result).toMatchObject({ applied_action: false })
    expect(await getTestCurrentPostClearance(post.postId)).toEqual(held)
  })

  it('returns a conflict when staff reject the post while it is being reinstated', async () => {
    const post = await createFlaggedPost('openai_omni')
    await setTestPostClearanceStatus(post.postId, 'rejected')

    const reinstating = runCleanupBehindTestWrite(
      'recordAutomodActionFeedback:reinstatePostClearance',
      async query => {
        await setPostClearanceStatus(
          post.postId,
          'rejected',
          post.staff.id,
          { query },
          {},
          STAFF_DECISION,
        )
      },
      post.reinstate,
    )

    await expect(reinstating).rejects.toMatchObject({ status: 409, code: CONFLICT })
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'rejected',
      clearance_is_platform_override: true,
    })
  })

  it('returns a conflict when staff hold the post while it is being kept removed', async () => {
    const post = await createFlaggedPost('agent_moderation')
    await setTestPostClearanceStatus(post.postId, 'in_review')

    const keeping = runCleanupBehindTestWrite(
      'recordAutomodActionFeedback:rejectInReviewPost',
      async query => {
        await setPostClearanceStatus(
          post.postId,
          'in_review',
          post.staff.id,
          { query },
          {},
          STAFF_DECISION,
        )
      },
      () =>
        recordAutomodActionFeedback({
          communityId: post.community.id,
          sourceKey: post.sourceKey,
          actorUserId: post.owner.id,
          outcome: 'true_positive',
          action: 'keep_removed',
        }),
    )

    await expect(keeping).rejects.toMatchObject({ status: 409, code: CONFLICT })
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'in_review',
      clearance_is_platform_override: true,
    })
    expect(
      await getLatestTestModerationTrainingFeedback({
        postId: post.postId,
        sourceType: 'agent_moderation',
        humanAction: 'keep_removed',
      }),
    ).toBeUndefined()
  })
})

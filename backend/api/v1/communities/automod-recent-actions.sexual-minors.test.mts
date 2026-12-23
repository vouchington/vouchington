import { getCommunityPostReview } from '@services/communities/publications/get'
import { approvePublication } from '@services/communities/publications/moderate'
import { recordAutomodActionFeedback } from '@services/moderation-training'
import { checkPostClearance, setPostClearanceStatus } from '@services/post-clearance'
import { canViewPost } from '@services/posts'
import {
  createRandomString,
  createTestAgent,
  createTestUser,
  getTestCurrentPostClearance,
  getTestPostReviewVersion,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestPost,
  recordTestPostModerationDisposition,
  setPostLLMModerationContentSha256,
  setTestPostClearanceStatus,
  setPostSpamDetectionResults,
  setTestCommunityPostReviewAutomodFlag,
  updatePostModerationData,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { insertTestPendingCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import { describe, expect, it } from 'vitest'

type Source = 'openai_omni' | 'spam_detection' | 'agent_moderation' | 'community_prompt'

/** A community post that clearance rejected for sexual content involving minors. */
async function createRejectedPost(source: Source) {
  const [owner, author, staff] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const random = createRandomString(8)
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `sexual-minors-${random}`,
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const postId = await insertTestPost({
    title: `Sexual minors ${random}`,
    slug: `sexual-minors-${random}`,
    createdById: author.id,
    markdown: `Sexual minors ${random}.`,
    communityId: community.id,
  })
  await insertTestPendingCommunityPostReview({ communityId: community.id, postId })
  const digest = Buffer.alloc(32, 1)
  await updatePostModerationData(postId, digest, [], true)
  await recordTestPostModerationDisposition({
    postId,
    source: 'openai_omni',
    disposition: 'reject',
    reasonCode: 'sexual_minors',
  })
  await setPostSpamDetectionResults(postId, [
    { signal: 'spam', score: 0.9, flagged: source === 'spam_detection' },
  ])
  await checkPostClearance(postId)

  let sourceKey = `${source}:${postId}:${digest.toString('hex')}`
  if (source === 'agent_moderation') {
    const agent = await createTestAgent({ slug: `sexual-minors-${random}`, activated: true })
    const moderationId = await insertTestAgentModeration({
      postId,
      agentId: agent.id,
      promptId: await insertTestAgentPrompt({ agentId: agent.id }),
      flagged: true,
    })
    sourceKey = `agent_moderation:${moderationId}`
  }
  if (source === 'community_prompt') {
    const rule = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
      slotAllocated: true,
    })
    const flaggedAt = new Date()
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId,
      unpublishedAt: flaggedAt,
    })
    const moderationId = await insertTestAgentModeration({
      postId,
      agentId: rule.agent_id,
      promptId: rule.id,
      flagged: true,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId,
      action: 'unpublish',
      flaggedAt,
      ruleId: rule.id,
    })
    sourceKey = `community_prompt:${moderationId}`
  }
  const feedback = (key: string, action: 'reinstate' | 'label_only') =>
    recordAutomodActionFeedback({
      communityId: community.id,
      sourceKey: key,
      actorUserId: owner.id,
      outcome: 'false_positive',
      action,
    })
  const openAiKey = `openai_omni:${postId}:${digest.toString('hex')}`
  return { owner, staff, community, postId, sourceKey, openAiKey, feedback }
}

describe('a sexual_minors rejection', () => {
  it('stays after reinstating the OpenAI flag, and staff can still reverse it', async () => {
    const post = await createRejectedPost('openai_omni')

    await expect(post.feedback(post.sourceKey, 'reinstate')).resolves.toMatchObject({
      label: 'false_positive',
      applied_action: false,
    })
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'rejected',
    })

    await setPostClearanceStatus(
      post.postId,
      'approved',
      post.staff.id,
      {},
      {},
      { reasonCode: 'staff_approved', platformOverride: true },
    )
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'approved',
    })
  })

  // Labelling the OpenAI flag a false positive stops it counting as another active signal, so these
  // sources reach the reinstate write itself.
  it.each(['spam_detection', 'agent_moderation', 'community_prompt'] as const)(
    'stays after reinstating through %s once the OpenAI flag is labelled',
    async source => {
      const post = await createRejectedPost(source)
      await post.feedback(post.openAiKey, 'label_only')
      const review = await getCommunityPostReview(post.community.id, post.postId)

      await expect(post.feedback(post.sourceKey, 'reinstate')).resolves.toMatchObject({
        applied_action: false,
      })
      expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
        clearance_status: 'rejected',
      })
      expect(await getCommunityPostReview(post.community.id, post.postId)).toEqual(review)
    },
  )

  it('stays hidden after a community moderator approves it in the community queue', async () => {
    const post = await createRejectedPost('openai_omni')
    const member = await createTestUser()

    await approvePublication(post.owner, post.community.id, post.postId, {
      reviewVersion: await getTestPostReviewVersion(post.postId),
    })

    expect(await getCommunityPostReview(post.community.id, post.postId)).toMatchObject({
      approved_at: expect.any(Date),
    })
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'rejected',
    })
    for (const viewer of [null, member, post.owner]) {
      expect(await canViewPost(viewer, { id: post.postId })).toBe(false)
    }
  })

  it('stays after a policy revision change, until a later completed check passes', async () => {
    const post = await createAgentFlaggedRejectedPost()
    await recordTestPostModerationDisposition({
      postId: post.postId,
      source: 'openai_omni',
      disposition: 'reject',
      reasonCode: 'sexual_minors',
      policyRevision: 'earlier-revision',
    })
    await recordTestPostModerationDisposition({
      postId: post.postId,
      source: 'openai_omni',
      disposition: 'incomplete',
      reasonCode: 'automation_unavailable',
    })

    await expect(post.reinstate()).resolves.toMatchObject({ applied_action: false })
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'rejected',
    })

    const passed = await createAgentFlaggedRejectedPost()
    await recordTestPostModerationDisposition({
      postId: passed.postId,
      source: 'openai_omni',
      disposition: 'reject',
      reasonCode: 'sexual_minors',
      policyRevision: 'earlier-revision',
    })
    await recordTestPostModerationDisposition({
      postId: passed.postId,
      source: 'openai_omni',
      disposition: 'pass',
      reasonCode: 'provider_pass',
    })

    await expect(passed.reinstate()).resolves.toMatchObject({ applied_action: true })
  })

  // Retention can delete an earlier revision's result; the rejection still says why on the post.
  it('stays when the post records the rejection and no completed check remains', async () => {
    const post = await createAgentFlaggedRejectedPost()
    await setPostClearanceStatus(
      post.postId,
      'rejected',
      undefined,
      {},
      {},
      { reasonCode: 'deterministic_policy_block' },
    )

    await expect(post.reinstate()).resolves.toMatchObject({ applied_action: false })
    expect(await getTestCurrentPostClearance(post.postId)).toMatchObject({
      clearance_status: 'rejected',
    })
  })
})

/** A rejected community post with a flagged agent moderation and no OpenAI result yet. */
async function createAgentFlaggedRejectedPost() {
  const owner = await createTestUser()
  const random = createRandomString(8)
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `sexual-minors-${random}`,
  })
  const postId = await insertTestPost({
    title: `Sexual minors ${random}`,
    slug: `sexual-minors-${random}`,
    createdById: owner.id,
    markdown: `Sexual minors ${random}.`,
    communityId: community.id,
  })
  await setPostLLMModerationContentSha256(postId, Buffer.alloc(32, 1))
  const agent = await createTestAgent({ slug: `sexual-minors-${random}`, activated: true })
  const moderationId = await insertTestAgentModeration({
    postId,
    agentId: agent.id,
    promptId: await insertTestAgentPrompt({ agentId: agent.id }),
    flagged: true,
  })
  await setTestPostClearanceStatus(postId, 'rejected')
  const reinstate = () =>
    recordAutomodActionFeedback({
      communityId: community.id,
      sourceKey: `agent_moderation:${moderationId}`,
      actorUserId: owner.id,
      outcome: 'false_positive',
      action: 'reinstate',
    })
  return { postId, reinstate }
}

import { describe, expect, it } from 'vitest'
import {
  createTestAgent,
  createTestPost as insertRawTestPost,
  createTestUser,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityPostReview,
  insertTestPost,
  setTestCommunityPostReviewAutomodFlag,
  setTestPostClearanceStatus,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { caches } from '@services/entity-cache/caches'
import { recordAutomodActionFeedback } from '@services/moderation-training/automod-feedback'
import { searchRecentAutomodActions } from '@services/moderation-training/recent-actions'
import { removeCommentAsAgent } from '@services/posts/agent-moderate'
import { resetPostClearance } from '@services/post-clearance/reset-clearance'
import type { PrivateUser } from '@services/users/types'
import { getOwnerProfileMetricsCached } from '../metrics-owner-cache.mts'

const isCached = async (userId: string) => (await caches.user_metrics_owner.get(userId)) !== null

/** Fills the owner entry. Setup before this must not evict, which would block the fill. */
async function cachedMetrics(owner: PrivateUser) {
  const metrics = await getOwnerProfileMetricsCached(owner)
  if (!metrics) throw new Error('Owner metrics must exist')
  expect(await isCached(owner.id)).toBe(true)
  return metrics
}

/** A post a community rule unpublished, set up by raw writes so nothing evicts early. */
async function ruleUnpublished() {
  const owner = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id })
  const rule = await insertTestCommunityAgentPrompt({
    communityId: community.id,
    createdById: owner.id,
    slotAllocated: true,
  })
  const postId = await insertTestPost({
    title: 'Unpublished post',
    slug: `unpublished-${crypto.randomUUID()}`,
    createdById: owner.id,
    markdown: `Unpublished ${crypto.randomUUID()}`,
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
    unpublishedAt: flaggedAt,
  })
  await insertTestAgentModeration({
    postId,
    agentId: rule.agent_id,
    promptId: rule.id,
    flagged: true,
  })
  await setTestCommunityPostReviewAutomodFlag({
    postId,
    ruleId: rule.id,
    action: 'unpublish',
    flaggedAt,
  })
  const { actions } = await searchRecentAutomodActions(community.id, {
    sourceType: 'community_prompt',
    limit: 5,
  })
  return { owner, communityId: community.id, sourceKey: actions[0]!.source_key }
}

/** A community post a moderation agent flagged, held for review or rejected by raw writes. */
async function agentFlagged(status: 'in_review' | 'rejected') {
  const owner = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id })
  const agent = await createTestAgent({
    agentType: 'moderator',
    slug: `owner-metrics-agent-${crypto.randomUUID()}`,
    activated: true,
  })
  const promptId = await insertTestAgentPrompt({ agentId: agent.id })
  const postId = await insertTestPost({
    title: 'Agent flagged post',
    slug: `agent-flagged-${crypto.randomUUID()}`,
    createdById: owner.id,
    markdown: `Flagged ${crypto.randomUUID()}`,
    communityId: community.id,
  })
  await setTestPostClearanceStatus(postId, status)
  await insertTestAgentModeration({ postId, agentId: agent.id, promptId, flagged: true })
  const { actions } = await searchRecentAutomodActions(community.id, {
    agentSlug: agent.slug,
    postType: 'discussion',
    limit: 5,
  })
  return { owner, communityId: community.id, sourceKey: actions[0]!.source_key }
}

describe('owner profile metrics cache: moderation writes that name no author', () => {
  it('drops a comment the moderation agent removes', async () => {
    const owner = await createTestUser()
    const root = await insertRawTestPost()
    const comment = await insertRawTestPost({
      user: owner,
      post_type: 'comment',
      parent_post_id: root.id,
    })
    expect((await cachedMetrics(owner)).count.comments).toBe(1)

    expect(await removeCommentAsAgent(comment.id)).toBe('removed')

    expect((await getOwnerProfileMetricsCached(owner))!.count.comments).toBe(0)
  })

  it('rereads after a moderator keeps a held post removed', async () => {
    const { owner, communityId, sourceKey } = await agentFlagged('in_review')
    await cachedMetrics(owner)

    await recordAutomodActionFeedback({
      communityId,
      sourceKey,
      actorUserId: owner.id,
      outcome: 'true_positive',
      action: 'keep_removed',
    })

    // Profile counts leave out community posts, so only the entry can tell.
    expect(await isCached(owner.id)).toBe(false)
  })

  it('rereads after a moderator republishes a post a rule unpublished', async () => {
    const { owner, communityId, sourceKey } = await ruleUnpublished()
    await cachedMetrics(owner)

    await recordAutomodActionFeedback({
      communityId,
      sourceKey,
      actorUserId: owner.id,
      outcome: 'false_positive',
      action: 'reinstate',
    })

    expect(await isCached(owner.id)).toBe(false)
  })

  it('rereads after a moderator reinstates a rejected post', async () => {
    const { owner, communityId, sourceKey } = await agentFlagged('rejected')
    await cachedMetrics(owner)

    await recordAutomodActionFeedback({
      communityId,
      sourceKey,
      actorUserId: owner.id,
      outcome: 'false_positive',
      action: 'reinstate',
    })

    expect(await isCached(owner.id)).toBe(false)
  })

  // `recordPostPublicationChanges`, the batch path, builds its keys from impacts only.
  it('rereads after a batch clearance reset', async () => {
    const owner = await createTestUser()
    const post = await insertRawTestPost({ user: owner, post_type: 'discussion' })
    expect((await cachedMetrics(owner)).count.discussions).toBe(1)

    expect(await resetPostClearance(post.id)).toBe(true)

    expect(await isCached(owner.id)).toBe(false)
  })
})

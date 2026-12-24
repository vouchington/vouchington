import { beginTransaction, read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { unpublishPostForAutomodFlag } from '../../../../services/communities/publications/agent-moderate.mts'
import { removeWaitingPostForAutomodRule } from '../../../../services/communities/publications/automod-waiting-decisions.mts'
import { setPostClearanceStatus } from '../../../../services/post-clearance/index.mts'
import { getModerationSystemUserId } from '../../../../services/users/system-users.mts'
import type { PrivateUser } from '../../../../services/users/types.mts'
import {
  createRandomString,
  createTestAgent,
  createTestUser,
  getTestPostReviewVersion,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestModeratorAction,
  insertTestPost,
  updatePostModerationData,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

export const DIGEST = Buffer.alloc(32, 3)

/** A published community post with a moderation digest, and the people who act on it. */
export async function createPublishedPost() {
  const [owner, author, admin] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser({ administrator: true }),
  ])
  const random = createRandomString(8)
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `modlog-posts-${random}`,
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const postId = await insertTestPost({
    title: `Modlog post ${random}`,
    slug: `modlog-post-${random}`,
    createdById: author.id,
    markdown: `Modlog post ${random}.`,
    communityId: community.id,
  })
  await insertTestCommunityPostReview({ communityId: community.id, postId })
  await updatePostModerationData(postId, DIGEST, [], false)
  return {
    owner,
    author,
    admin,
    community,
    postId,
    title: `Modlog post ${random}`,
    slug: `modlog-post-${random}`,
  }
}

type PublishedPost = Awaited<ReturnType<typeof createPublishedPost>>

/** A rule of the community and its flag on the post, ready for the removal that names them. */
async function flagByRule(post: PublishedPost) {
  const rule = await insertTestCommunityAgentPrompt({
    communityId: post.community.id,
    createdById: post.owner.id,
    slotAllocated: true,
    prompt: 'No adverts.',
  })
  const moderationId = await insertTestAgentModeration({
    postId: post.postId,
    agentId: rule.agent_id,
    promptId: rule.id,
    flagged: true,
  })
  const moderationSystemUserId = await getModerationSystemUserId()
  return { rule, moderationId, moderationSystemUserId }
}

export async function removeByRule(post: PublishedPost) {
  const { rule, moderationId, moderationSystemUserId } = await flagByRule(post)
  await using query = await beginTransaction()
  await unpublishPostForAutomodFlag(query, {
    communityId: post.community.id,
    postId: post.postId,
    contentSha256: DIGEST,
    ruleId: rule.id,
    ruleText: rule.prompt,
    moderationSystemUserId,
  })
  await query.commit()
  return { rule, sourceKey: `community_prompt:${moderationId}` }
}

/** The rule's removal of a post that is still waiting for approval. */
export async function removeWaitingByRule(post: PublishedPost) {
  const { rule, moderationId, moderationSystemUserId } = await flagByRule(post)
  const reviewVersion = await getTestPostReviewVersion(post.postId)
  await using query = await beginTransaction()
  await removeWaitingPostForAutomodRule(query, {
    communityId: post.community.id,
    postId: post.postId,
    contentSha256: DIGEST,
    reviewVersion,
    ruleId: rule.id,
    ruleText: rule.prompt,
    moderationSystemUserId,
  })
  await query.commit()
  return { sourceKey: `community_prompt:${moderationId}` }
}

/** A platform agent flags the post, so clearance can withdraw it under `agent_moderation:`. */
export async function flagByAgent(post: PublishedPost) {
  const agent = await createTestAgent({
    slug: `modlog-agent-${createRandomString(8)}`,
    activated: true,
  })
  const moderationId = await insertTestAgentModeration({
    postId: post.postId,
    agentId: agent.id,
    promptId: await insertTestAgentPrompt({ agentId: agent.id }),
    flagged: true,
  })
  return `agent_moderation:${moderationId}`
}

/** A removal from history that only a platform agent's flag stands behind. */
export async function removeByAgent(post: PublishedPost) {
  await recordRemoval(post)
  const sourceKey = await flagByAgent(post)
  await setPostClearanceStatus(post.postId, 'rejected')
  return sourceKey
}

export async function readModlog(post: PublishedPost, viewer: PrivateUser = post.owner) {
  const request = createRequest()
  await request.authenticateAs(viewer)
  const { body } = await request
    .get(`/api/v1/communities/${post.community.slug}/modlog`)
    .expect(200)
  return body as {
    moderator_actions: Record<
      string,
      { action_type: string; post_id: string | null; metadata: Record<string, unknown> }
    >
    posts: Record<string, Record<string, unknown>>
    automod_rules: Record<string, { rule_text: string }>
  }
}

export async function reinstate(post: PublishedPost, sourceKey: string) {
  const request = createRequest()
  await request.authenticateAs(post.owner)
  const { status, body } = await request
    .post(
      `/api/v1/communities/${post.community.slug}/automod/recent-actions/${encodeURIComponent(sourceKey)}/feedback`,
    )
    .send({ outcome: 'false_positive', action: 'reinstate' })
  return { status, body: body as { applied_action?: boolean; returned_to_queue?: boolean } }
}

export async function recordRemoval(post: PublishedPost) {
  return insertTestModeratorAction({
    communityId: post.community.id,
    actorId: post.admin.id,
    actionType: 'remove',
    postId: post.postId,
  })
}

/** What still keeps the post out of its community, by the column that says so. */
export async function listWithdrawals(post: PublishedPost): Promise<string[]> {
  const { rows } = await read<{ withdrawals: string[] }>(sql`/* listTestModlogWithdrawals */
    SELECT array_remove(ARRAY[
      CASE WHEN review.approved_at IS NULL THEN 'waiting' END,
      CASE WHEN review.unpublished_at IS NOT NULL THEN 'review.unpublished' END,
      CASE WHEN review.rejected_at IS NOT NULL THEN 'review.rejected' END,
      CASE WHEN post.rejected_at IS NOT NULL THEN 'post.rejected' END,
      CASE WHEN post.in_review_at IS NOT NULL THEN 'post.in_review' END
    ], NULL) AS withdrawals
    FROM posts post
    JOIN community_post_reviews review ON review.post_id = post.id
    WHERE post.id = ${post.postId} AND review.community_id = ${post.community.id}
  `)
  return rows[0]!.withdrawals
}

export const openAiKey = (post: PublishedPost) =>
  `openai_omni:${post.postId}:${DIGEST.toString('hex')}`

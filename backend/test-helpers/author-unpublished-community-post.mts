import { getModerationSystemUserId } from '../services/users/system-users.mts'
import { holdPostForAutomodFlag } from '../services/communities/publications/agent-moderate.mts'
import type { PrivateUser } from '../services/users/types.mts'
import {
  beginTransaction,
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestPost,
  setPostLLMModerationContentSha256,
} from './index.mts'
import {
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
} from './entities/community-post-reviews.mts'
import { randomBytes } from 'node:crypto'

export const HELD_RULE_TEXT = 'Secret automod rule wording that an author must never read'

export async function createUnpublishedPostCommunity(
  options: { visibility?: 'public' | 'private' } = {},
) {
  const [owner, author, member] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const community = await insertTestCommunity({
    createdById: owner.id,
    post_approval_required_at: new Date(),
    visibility: options.visibility,
  })
  await Promise.all([
    insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
    insertTestCommunityMember({ communityId: community.id, userId: author.id }),
    insertTestCommunityMember({ communityId: community.id, userId: member.id }),
  ])
  return { owner, author, member, community }
}

type Fixture = Awaited<ReturnType<typeof createUnpublishedPostCommunity>>

/** A post waiting for its first approval, or a published one that automod then held. */
export async function insertUnpublishedPost(
  { owner, community }: Fixture,
  author: PrivateUser,
  state: 'waiting' | 'held',
) {
  const value = createRandomString(10)
  const slug = `unpublished-${value}`
  const postId = await insertTestPost({
    title: `Unpublished ${value}`,
    slug,
    markdown: 'Text the community has not published',
    createdById: author.id,
    communityId: community.id,
  })
  const review = { communityId: community.id, postId, submittedById: author.id }
  if (state === 'waiting') {
    await insertTestPendingCommunityPostReview(review)
    return { postId, slug }
  }
  await insertTestCommunityPostReview(review)
  const contentSha256 = randomBytes(32)
  await setPostLLMModerationContentSha256(postId, contentSha256)
  const rule = await insertTestCommunityAgentPrompt({
    communityId: community.id,
    createdById: owner.id,
    prompt: HELD_RULE_TEXT,
  })
  await using query = await beginTransaction()
  const held = await holdPostForAutomodFlag(query, {
    communityId: community.id,
    postId,
    contentSha256,
    ruleId: rule.id,
    ruleText: rule.prompt,
    moderationSystemUserId: await getModerationSystemUserId(),
  })
  await query.commit()
  if (!held) throw new Error('Expected the post to be held')
  return { postId, slug }
}

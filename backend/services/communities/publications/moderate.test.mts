import { randomBytes, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createModerationAppeal,
  parseCreateModerationAppealInput,
  resolveModerationAppealAccept,
} from '@services/moderation-appeals'
import { listNotifications } from '@services/notifications/list'
import {
  createTestUser,
  getPostContentSha256Hex,
  getTestPostReviewVersion,
  getPostReviewedContentSha256Hex,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPost,
  setPostLLMModerationContentSha256,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import {
  countTestWithdrawalModeratorActions,
  holdTestCommunityPost,
  holdTestCommunityPostUnder,
  readTestCommunityPostReviewHistory,
} from '@voucha/test-helpers/entities/community-automod-effects'
import { insertTestPendingCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import { deliverModerationAppealForTest } from '@voucha/test-helpers/services/moderation-appeals/resolution.fixtures'
import { getCommunityPostReview, searchPendingPosts } from './get.mts'
import { listUserRemovedPosts } from './list-user-removed.mts'
import { approvePublication } from './moderate.mts'
import { requestCommunityModerationRunForPost } from './moderation-run.mts'
import { unpublishPost } from './unpublish.mts'
import { rejectTestCommunityPost } from '@voucha/test-helpers/entities/reject-community-post'

async function communityPost() {
  const [owner, author, staff] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser({ extraRoles: ['moderator'] }),
  ])
  const community = await insertTestCommunity({ createdById: owner.id })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `reject-publication-${randomUUID()}`,
    title: `Reject publication ${randomUUID()}`,
    markdown: 'A post under community rules.',
    communityId: community.id,
  })
  const contentSha256 = randomBytes(32)
  await setPostLLMModerationContentSha256(postId, contentSha256)
  return { owner, author, staff, communityId: community.id, postId, contentSha256 }
}

async function heldPost() {
  const post = await communityPost()
  const { communityId, postId, contentSha256, author, owner } = post
  await insertTestCommunityPostReview({ communityId, postId, submittedById: author.id })
  const rule = await insertTestCommunityAgentPrompt({ communityId, createdById: owner.id })
  const hold = () =>
    holdTestCommunityPost({
      communityId,
      postId,
      contentSha256,
      ruleId: rule.id,
      ruleText: rule.prompt,
    })
  await expect(hold()).resolves.toBe(true)
  return { ...post, hold }
}

const removedPostIds = async (userId: string) =>
  (await listUserRemovedPosts(userId)).results.map(post => post.post_id)

const removalAppeal = (postId: string) =>
  parseCreateModerationAppealInput({
    target_type: 'removal',
    target_id: postId,
    appeal_reason: 'The post follows the rules.',
  })

const rejecters = ['owner', 'staff'] as const

describe('rejecting a community post', () => {
  it.each(rejecters)('removes a held post when rejected by %s', async rejecter => {
    const post = await heldPost()
    const moderator = post[rejecter]

    await rejectTestCommunityPost(moderator, post.communityId, post.postId, 'Breaks rule 2')

    expect(await getCommunityPostReview(post.communityId, post.postId)).toMatchObject({
      approved_at: expect.any(Date),
      rejected_at: null,
      unpublished_at: expect.any(Date),
      unpublished_by_id: moderator.id,
      rejection_reason: rejecter === 'owner' ? 'Breaks rule 2' : 'staff_rejected',
    })
    expect((await searchPendingPosts(post.communityId)).results).toEqual([])
    expect((await listNotifications(post.author.id)).results).toHaveLength(1)
    expect(await removedPostIds(post.author.id)).toEqual([post.postId])
    expect(await readTestCommunityPostReviewHistory(post.postId)).toMatchObject([
      { action: 'hold' },
      { action: 'unpublish', actor_user_id: moderator.id },
    ])
    expect(await countTestWithdrawalModeratorActions(post.postId)).toBe(1)

    const { appeal } = await createModerationAppeal(
      post.author,
      WEB_PROVENANCE,
      removalAppeal(post.postId),
    )
    await deliverModerationAppealForTest(post.staff.id, appeal.id)
    await resolveModerationAppealAccept(post.staff, appeal.id, 'staff_or_user')

    expect(await getCommunityPostReview(post.communityId, post.postId)).toMatchObject({
      approved_at: expect.any(Date),
      unpublished_at: null,
    })
    await expect(post.hold()).resolves.toBe(false)
    await expect(requestCommunityModerationRunForPost(post.postId)).resolves.toBe(false)
  })

  it.each(rejecters)(
    'gives no notice or appeal for a never-published post rejected by %s',
    async rejecter => {
      const post = await communityPost()
      const { communityId, postId } = post
      await insertTestPendingCommunityPostReview({
        communityId,
        postId,
        submittedById: post.author.id,
      })

      await rejectTestCommunityPost(post[rejecter], communityId, postId)

      expect(await getCommunityPostReview(communityId, postId)).toMatchObject({
        approved_at: null,
        rejected_at: expect.any(Date),
        unpublished_at: null,
      })
      expect((await listNotifications(post.author.id)).results).toEqual([])
      expect(await removedPostIds(post.author.id)).toEqual([])
      await expect(
        createModerationAppeal(post.author, WEB_PROVENANCE, removalAppeal(postId)),
      ).rejects.toMatchObject({ status: 422 })
    },
  )
})

describe('approving a community post', () => {
  it.each(rejecters)('applies only to the version %s was shown', async approver => {
    const post = await heldPost()
    const moderator = post[approver]
    const shown = (await searchPendingPosts(post.communityId)).results[0]!.review_version
    expect(shown).toBe(await getTestPostReviewVersion(post.postId))
    await setPostLLMModerationContentSha256(post.postId, randomBytes(32))
    const approve = (reviewVersion: string | undefined) =>
      approvePublication(moderator, post.communityId, post.postId, { reviewVersion })

    await expect(approve(undefined)).rejects.toMatchObject({ status: 422 })
    await expect(approve(shown)).rejects.toMatchObject({
      status: 409,
      code: 'COMMUNITY_POST_CONTENT_CHANGED',
    })
    expect((await searchPendingPosts(post.communityId)).results).toHaveLength(1)

    await approve(await getTestPostReviewVersion(post.postId))

    expect((await searchPendingPosts(post.communityId)).results).toEqual([])
    expect(await getPostReviewedContentSha256Hex(post.postId)).toBe(
      await getPostContentSha256Hex(post.postId),
    )
  })
})

describe('removing a community post', () => {
  it('answers 409, and leaves the post held, when a hold commits first', async () => {
    const post = await communityPost()
    const { communityId, postId, contentSha256, author, owner } = post
    await insertTestCommunityPostReview({ communityId, postId, submittedById: author.id })
    const rule = await insertTestCommunityAgentPrompt({ communityId, createdById: owner.id })
    const refused = await holdTestCommunityPostUnder(
      { communityId, postId, contentSha256, ruleId: rule.id, ruleText: rule.prompt },
      '/* unpublishPost */',
      () => unpublishPost(owner, communityId, postId),
    )

    expect(refused).toMatchObject({ status: 409 })
    expect(await getCommunityPostReview(communityId, postId)).toMatchObject({
      approved_at: null,
      unpublished_at: null,
      automod_action: 'hold',
    })
  })
})

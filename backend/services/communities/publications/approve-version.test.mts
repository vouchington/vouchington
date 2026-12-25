import { randomBytes, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { CONFLICT } from '@modules/on-error/error-codes'
import {
  createTestUrlWithHostname,
  createTestUser,
  getPostContentSha256Hex,
  getPostLLMModerationContentSha256,
  insertTestCommunityAgentPrompt,
  getPostReviewedContentSha256Hex,
  getTestPostReviewVersion,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
  setPostLLMModerationContentSha256,
  setTestPostUrlId,
} from '@voucha/test-helpers'
import { approveAndHoldTestCommunityPostUnder } from '@voucha/test-helpers/entities/community-approve-and-hold'
import { approveTestCommunityPostUnder } from '@voucha/test-helpers/entities/community-automod-effects'
import { insertTestPendingCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import { getCommunityPostReview, searchPendingPosts } from './get.mts'
import { approvePublication } from './moderate.mts'
import { searchCommunityModerationQueue } from './moderation-queue.mts'
import { rejectTestCommunityPost } from '@voucha/test-helpers/entities/reject-community-post'

const moderators = ['owner', 'staff'] as const

async function pendingLinkPost() {
  const [owner, author, staff] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser({ extraRoles: ['moderator'] }),
  ])
  const community = await insertTestCommunity({ createdById: owner.id })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `approve-version-${randomUUID()}`,
    title: `Approve version ${randomUUID()}`,
    markdown: 'A link post under community rules.',
    communityId: community.id,
    postType: 'link',
    urlId: await createTestUrlWithHostname(),
  })
  await setPostLLMModerationContentSha256(postId, randomBytes(32))
  await insertTestPendingCommunityPostReview({
    communityId: community.id,
    postId,
    submittedById: author.id,
  })
  const approve = async (approver: typeof owner, reviewVersion?: string) =>
    approvePublication(approver, community.id, postId, {
      reviewVersion: reviewVersion ?? (await getTestPostReviewVersion(postId)),
    })
  return { owner, staff, communityId: community.id, postId, approve }
}

describe('approving the reviewed version of a link post', () => {
  it.each(moderators)('refuses %s when only the link changed', async approver => {
    const post = await pendingLinkPost()
    const { communityId, postId } = post
    const shown = (await searchPendingPosts(communityId)).results[0]!.review_version
    const readQueuedEntry = async () =>
      (await searchCommunityModerationQueue(communityId, { source: 'community_review' }))
        .entries[0]!
    const queued = await readQueuedEntry()
    expect(queued.review_version).toBe(shown)
    const digest = await getPostContentSha256Hex(postId)

    await setTestPostUrlId(postId, await createTestUrlWithHostname())

    expect(await getPostContentSha256Hex(postId)).toBe(digest)
    const relinked = await readQueuedEntry()
    expect(relinked.link_url).not.toBe(queued.link_url)
    expect(relinked.review_version).not.toBe(shown)
    await expect(post.approve(post[approver], shown)).rejects.toMatchObject({
      status: 409,
      code: 'COMMUNITY_POST_CONTENT_CHANGED',
    })
    expect(await getCommunityPostReview(communityId, postId)).toMatchObject({ approved_at: null })

    await post.approve(post[approver])

    expect((await searchPendingPosts(communityId)).results).toEqual([])
    expect(await getPostReviewedContentSha256Hex(postId)).toBe(digest)
  })
})

describe('deciding a community post that was already decided', () => {
  it.each(moderators)('refuses a second approval by %s', async approver => {
    const post = await pendingLinkPost()
    await post.approve(post[approver])
    const decided = await getCommunityPostReview(post.communityId, post.postId)

    await expect(post.approve(post[approver])).rejects.toMatchObject({ status: 409 })
    expect(await getCommunityPostReview(post.communityId, post.postId)).toEqual(decided)
  })

  it('refuses a staff approval after a community rejection, and writes nothing', async () => {
    const post = await pendingLinkPost()
    await rejectTestCommunityPost(post.owner, post.communityId, post.postId, 'Not relevant')
    const rejected = await getCommunityPostReview(post.communityId, post.postId)

    await expect(post.approve(post.staff)).rejects.toMatchObject({ status: 409 })
    expect(await getCommunityPostReview(post.communityId, post.postId)).toEqual(rejected)
  })

  it.each(moderators)('refuses a rejection by %s after an approval', async rejecter => {
    const post = await pendingLinkPost()
    await post.approve(post.owner)

    await expect(
      rejectTestCommunityPost(post[rejecter], post.communityId, post.postId),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('answers 409 when an approval commits while a rejection is in flight', async () => {
    const post = await pendingLinkPost()

    const refused = await approveTestCommunityPostUnder(
      post.postId,
      '/* rejectPublication */',
      () => rejectTestCommunityPost(post.owner, post.communityId, post.postId),
    )

    expect(refused).toMatchObject({
      status: 409,
      code: CONFLICT,
    })
    expect(await getCommunityPostReview(post.communityId, post.postId)).toMatchObject({
      approved_at: expect.any(Date),
      rejected_at: null,
    })
  })

  it('refuses a rejection that was in flight while the post was approved and held', async () => {
    const { owner, communityId, postId } = await pendingLinkPost()
    const rule = await insertTestCommunityAgentPrompt({ communityId, createdById: owner.id })

    const refused = await approveAndHoldTestCommunityPostUnder(
      {
        communityId,
        postId,
        contentSha256: (await getPostLLMModerationContentSha256(postId))!,
        ruleId: rule.id,
        ruleText: rule.prompt,
      },
      '/* rejectPublication */',
      () => rejectTestCommunityPost(owner, communityId, postId),
    )

    expect(refused).toMatchObject({ status: 409, code: 'COMMUNITY_POST_CONTENT_CHANGED' })
    expect(await getCommunityPostReview(communityId, postId)).toMatchObject({
      approved_at: null,
      rejected_at: null,
      unpublished_at: null,
    })
  })
})

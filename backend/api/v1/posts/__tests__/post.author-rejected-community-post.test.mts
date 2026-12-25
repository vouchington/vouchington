import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunityMember,
  insertTestPost,
  removeTestCommunityMember,
  updateTestCommunityMemberRole,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createUnpublishedPostCommunity,
  HELD_RULE_TEXT,
  insertUnpublishedPost,
} from '@voucha/test-helpers/author-unpublished-community-post'
import { insertTestCommunityBan } from '@voucha/test-helpers/entities/community-bans'
import {
  insertTestPendingCommunityPostReview,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers/entities/community-post-reviews'
import type { PrivateUser } from '@services/users/types'
import { rejectTestCommunityPost } from '@voucha/test-helpers/entities/reject-community-post'

type Fixture = Awaited<ReturnType<typeof createUnpublishedPostCommunity>>

async function signedIn(user: PrivateUser | null) {
  const request = createRequest()
  if (user) await request.authenticateAs(user)
  return request
}

async function createModeratedCommunity() {
  const [fixture, moderator, siteModerator, admin] = await Promise.all([
    createUnpublishedPostCommunity(),
    createTestUser(),
    createTestUser({ extraRoles: ['moderator'] }),
    createTestUser({ administrator: true }),
  ])
  await insertTestCommunityMember({
    communityId: fixture.community.id,
    userId: moderator.id,
    role: 'moderator',
  })
  return { ...fixture, moderator, siteModerator, admin }
}

async function rejectWaitingPost(
  fixture: Fixture,
  author: PrivateUser,
  reason: string | undefined,
  fields?: { isAnonymous?: boolean },
) {
  let post: { postId: string; slug: string }
  if (fields?.isAnonymous) {
    const slug = `anon-rejected-${crypto.randomUUID()}`
    const postId = await insertTestPost({
      title: `Anonymous rejected ${slug}`,
      slug,
      markdown: 'Text a moderator rejected',
      createdById: author.id,
      communityId: fixture.community.id,
      isAnonymous: true,
    })
    await insertTestPendingCommunityPostReview({
      communityId: fixture.community.id,
      postId,
      submittedById: author.id,
    })
    post = { postId, slug }
  } else {
    post = await insertUnpublishedPost(fixture, author, 'waiting')
  }
  await rejectTestCommunityPost(fixture.owner, fixture.community.id, post.postId, reason)
  return post
}

describe('community post rejection reason visibility', () => {
  let fixture: Awaited<ReturnType<typeof createModeratedCommunity>>

  beforeAll(async () => {
    fixture = await createModeratedCommunity()
  })

  it('shows a moderator rejection reason to the author and active community moderators only', async () => {
    const reason = 'Please add a source link before posting.'
    const post = await rejectWaitingPost(fixture, fixture.author, reason)
    const author = await signedIn(fixture.author)

    for (const reference of [post.postId, post.slug]) {
      const response = await author.get(`/api/v1/posts/${reference}`).expect(200)
      expect(response.body.post.id).toBe(post.postId)
      expect(response.body.community_review_state).toBe('community_rejected')
      expect(response.body.community_rejection_reason).toBe(reason)
      expect(response.body.post.can_edit_content).toBeUndefined()
      expect(response.body.post.can_delete).toBeUndefined()
      expect(response.body.post.can_lock).toBeUndefined()
      expect(response.body.post.can_unpublish_from_community).toBeUndefined()
      expect(response.headers['cache-control']).toBe('private, no-store')
      expect(JSON.stringify(response.body)).not.toContain(HELD_RULE_TEXT)
    }

    for (const viewer of [fixture.owner, fixture.moderator]) {
      const response = await (
        await signedIn(viewer)
      )
        .get(`/api/v1/posts/${post.postId}`)
        .expect(200)
      expect(response.body.community_review_state).toBe('community_removed')
      expect(response.body.community_rejection_reason).toBe(reason)
      expect(response.headers['cache-control']).toBe('private, no-store')
    }

    for (const staff of [fixture.siteModerator, fixture.admin]) {
      const response = await (await signedIn(staff)).get(`/api/v1/posts/${post.postId}`).expect(200)
      expect(response.body.community_review_state).toBeUndefined()
      expect(response.body.community_rejection_reason).toBeUndefined()
      expect(response.headers['cache-control']).toBe('private, no-store')
      expect(JSON.stringify(response.body)).not.toContain(reason)
    }

    // After caches are warmed by author, moderator, and staff reads, nobody else gets the post or reason.
    const otherCommunity = await createModeratedCommunity()
    const [nonMember, demoted, removed, banned] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await Promise.all(
      [demoted, removed, banned].map(user =>
        insertTestCommunityMember({
          communityId: fixture.community.id,
          userId: user.id,
          role: 'moderator',
        }),
      ),
    )
    await updateTestCommunityMemberRole(fixture.community.id, demoted.id, 'member')
    await removeTestCommunityMember(fixture.community.id, removed.id)
    await insertTestCommunityBan({
      communityId: fixture.community.id,
      userId: banned.id,
      bannedById: fixture.owner.id,
    })

    for (const viewer of [
      null,
      fixture.member,
      nonMember,
      demoted,
      removed,
      banned,
      otherCommunity.owner,
      otherCommunity.moderator,
    ]) {
      const request = await signedIn(viewer)
      for (const reference of [post.postId, post.slug]) {
        const response = await request.get(`/api/v1/posts/${reference}`).expect(404)
        expect(JSON.stringify(response.body)).not.toContain(reason)
      }
    }
  })

  it('exposes already-stored rejection reasons too', async () => {
    const reason = 'Stored before authors could read reasons.'
    const { postId } = await insertUnpublishedPost(fixture, fixture.author, 'waiting')
    await updateTestCommunityPostReviewState({
      communityId: fixture.community.id,
      postId,
      rejectedAt: new Date(),
      rejectionReason: reason,
    })

    const response = await (
      await signedIn(fixture.author)
    )
      .get(`/api/v1/posts/${postId}`)
      .expect(200)
    expect(response.body.community_review_state).toBe('community_rejected')
    expect(response.body.community_rejection_reason).toBe(reason)
  })

  it.each([undefined, '', '   '])(
    'omits community_rejection_reason when no non-blank reason is stored (%j)',
    async rawReason => {
      const post = await rejectWaitingPost(fixture, fixture.author, rawReason)

      const authorRes = await (
        await signedIn(fixture.author)
      )
        .get(`/api/v1/posts/${post.postId}`)
        .expect(200)
      expect(authorRes.body.community_review_state).toBe('community_rejected')
      expect(authorRes.body.community_rejection_reason).toBeUndefined()

      const modRes = await (
        await signedIn(fixture.moderator)
      )
        .get(`/api/v1/posts/${post.postId}`)
        .expect(200)
      expect(modRes.body.community_review_state).toBe('community_removed')
      expect(modRes.body.community_rejection_reason).toBeUndefined()

      const staffRes = await (
        await signedIn(fixture.admin)
      )
        .get(`/api/v1/posts/${post.postId}`)
        .expect(200)
      expect(staffRes.body.community_rejection_reason).toBeUndefined()
    },
  )

  it('lets a moderator who wrote their own rejected post read it as community_rejected, not community_removed', async () => {
    const reason = 'Self-moderated rejection reason.'
    const { postId } = await insertUnpublishedPost(fixture, fixture.moderator, 'waiting')
    await rejectTestCommunityPost(fixture.owner, fixture.community.id, postId, reason)

    const response = await (
      await signedIn(fixture.moderator)
    )
      .get(`/api/v1/posts/${postId}`)
      .expect(200)
    expect(response.body.community_review_state).toBe('community_rejected')
    expect(response.body.community_rejection_reason).toBe(reason)
    expect(response.body.post.can_edit_content).toBeUndefined()
    expect(response.body.post.can_delete).toBeUndefined()
  })

  it('keeps an anonymous rejected post anonymous for moderators while showing the author the reason', async () => {
    const reason = 'Anonymous post rejection reason.'
    const { postId } = await rejectWaitingPost(fixture, fixture.author, reason, {
      isAnonymous: true,
    })
    const authorRes = await (
      await signedIn(fixture.author)
    )
      .get(`/api/v1/posts/${postId}`)
      .expect(200)
    expect(authorRes.body.community_review_state).toBe('community_rejected')
    expect(authorRes.body.community_rejection_reason).toBe(reason)

    const modRes = await (
      await signedIn(fixture.moderator)
    )
      .get(`/api/v1/posts/${postId}`)
      .expect(200)
    expect(modRes.body.community_review_state).toBe('community_removed')
    expect(modRes.body.community_rejection_reason).toBe(reason)
    expect(modRes.body.author_aside).toBeNull()
    expect(modRes.headers['cache-tag']).toBeUndefined()
    expect(JSON.stringify(modRes.body)).not.toContain(fixture.author.id)
  })
})

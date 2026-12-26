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

  // Each test rejects its own post; the signed-in viewers are shared because none of them changes.
  describe('on a freshly rejected post', () => {
    const reason = 'Please add a source link before posting.'
    type Agent = Awaited<ReturnType<typeof signedIn>>
    let author: Agent
    let moderators: Agent[]
    let staff: Agent[]
    let denied: Agent[]

    beforeAll(async () => {
      const [otherCommunity, nonMember, demoted, removed, banned] = await Promise.all([
        createModeratedCommunity(),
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
      await Promise.all([
        updateTestCommunityMemberRole(fixture.community.id, demoted.id, 'member'),
        removeTestCommunityMember(fixture.community.id, removed.id),
        insertTestCommunityBan({
          communityId: fixture.community.id,
          userId: banned.id,
          bannedById: fixture.owner.id,
        }),
      ])
      ;[author, moderators, staff, denied] = await Promise.all([
        signedIn(fixture.author),
        Promise.all([fixture.owner, fixture.moderator].map(signedIn)),
        Promise.all([fixture.siteModerator, fixture.admin].map(signedIn)),
        Promise.all(
          [
            null,
            fixture.member,
            nonMember,
            demoted,
            removed,
            banned,
            otherCommunity.owner,
            otherCommunity.moderator,
          ].map(signedIn),
        ),
      ])
    })

    const rejectPost = () => rejectWaitingPost(fixture, fixture.author, reason)

    it('shows the author the reason, without management controls, by id and slug', async () => {
      const post = await rejectPost()

      await Promise.all(
        [post.postId, post.slug].map(async reference => {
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
        }),
      )
    })

    it('shows active community moderators the reason on a removed post', async () => {
      const post = await rejectPost()
      await author.get(`/api/v1/posts/${post.postId}`).expect(200)

      await Promise.all(
        moderators.map(async moderator => {
          const response = await moderator.get(`/api/v1/posts/${post.postId}`).expect(200)
          expect(response.body.community_review_state).toBe('community_removed')
          expect(response.body.community_rejection_reason).toBe(reason)
          expect(response.headers['cache-control']).toBe('private, no-store')
        }),
      )
    })

    it('keeps the reason from site staff', async () => {
      const post = await rejectPost()
      // The viewers who may see the reason read first, so a cached response would show here.
      for (const viewer of [author, ...moderators]) {
        await viewer.get(`/api/v1/posts/${post.postId}`).expect(200)
      }

      await Promise.all(
        staff.map(async staffMember => {
          const response = await staffMember.get(`/api/v1/posts/${post.postId}`).expect(200)
          expect(response.body.community_review_state).toBeUndefined()
          expect(response.body.community_rejection_reason).toBeUndefined()
          expect(response.headers['cache-control']).toBe('private, no-store')
          expect(JSON.stringify(response.body)).not.toContain(reason)
        }),
      )
    })

    it('answers 404 to everyone else after permitted viewers have warmed the caches', async () => {
      const post = await rejectPost()
      const references = [post.postId, post.slug]
      await Promise.all([
        ...references.map(reference => author.get(`/api/v1/posts/${reference}`).expect(200)),
        ...[...moderators, ...staff].map(viewer =>
          viewer.get(`/api/v1/posts/${post.postId}`).expect(200),
        ),
      ])

      await Promise.all(
        denied.flatMap(viewer =>
          references.map(async reference => {
            const response = await viewer.get(`/api/v1/posts/${reference}`).expect(404)
            expect(JSON.stringify(response.body)).not.toContain(reason)
          }),
        ),
      )
    })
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

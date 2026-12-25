import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestMembership,
  createTestUser,
  deleteTestPost,
  getTestPostDeletedAt,
  insertTestCommunityMember,
  insertTestExperience,
  insertTestPost,
  recordTestPostModerationDisposition,
  removeTestCommunityMember,
  setPostLLMModerationContentSha256,
  setTestPostClearanceStatus,
  updateTestCommunityMemberRole,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createUnpublishedPostCommunity,
  HELD_RULE_TEXT,
  insertUnpublishedPost,
} from '@voucha/test-helpers/author-unpublished-community-post'
import { insertTestCommunityBan } from '@voucha/test-helpers/entities/community-bans'
import { insertTestCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import { unpublishPost } from '@services/communities/publications/unpublish'
import { replaceReviewExperienceLinks } from '@services/posts/review-experience-links'
import type { PrivateUser } from '@services/users/types'
import { rejectTestCommunityPost } from '@voucha/test-helpers/entities/reject-community-post'

type Fixture = Awaited<ReturnType<typeof createUnpublishedPostCommunity>>

async function signedIn(user: PrivateUser | null) {
  const request = createRequest()
  if (user) await request.authenticateAs(user)
  return request
}

async function createModeratedCommunity() {
  const [fixture, moderator, staff] = await Promise.all([
    createUnpublishedPostCommunity(),
    createTestUser(),
    createTestUser({ administrator: true }),
  ])
  await insertTestCommunityMember({
    communityId: fixture.community.id,
    userId: moderator.id,
    role: 'moderator',
  })
  return { ...fixture, moderator, staff }
}

async function insertPublished(
  { community }: Fixture,
  author: PrivateUser,
  fields: { isAnonymous?: boolean; postType?: 'review' } = {},
) {
  const slug = `removed-${crypto.randomUUID()}`
  const postId = await insertTestPost({
    title: `Removed ${slug}`,
    slug,
    markdown: 'Text a moderator removed',
    createdById: author.id,
    communityId: community.id,
    ...fields,
  })
  await insertTestCommunityPostReview({ communityId: community.id, postId })
  return { postId, slug }
}

/** A published post that the community's owner then removed. */
async function insertRemoved(fixture: Fixture, author = fixture.author) {
  const post = await insertPublished(fixture, author)
  await unpublishPost(fixture.owner, fixture.community.id, post.postId)
  return post
}

describe('a community moderator and a post removed from their community', () => {
  let fixture: Awaited<ReturnType<typeof createModeratedCommunity>>

  beforeAll(async () => {
    fixture = await createModeratedCommunity()
  })

  const expectClosed = async (viewer: PrivateUser | null, postId: string) => {
    const request = await signedIn(viewer)
    await request.get(`/api/v1/posts/${postId}`).expect(404)
  }

  it.each(['removed', 'rejected', 'removed by automod hold'] as const)(
    'reads a %s post by id and slug, read-only and without the rule',
    async decision => {
      const { owner, community } = fixture
      let post: { postId: string; slug: string }
      if (decision === 'removed') post = await insertRemoved(fixture)
      else {
        const state = decision === 'rejected' ? 'waiting' : 'held'
        post = await insertUnpublishedPost(fixture, fixture.author, state)
        await rejectTestCommunityPost(owner, community.id, post.postId)
      }

      for (const viewer of [fixture.owner, fixture.moderator]) {
        const request = await signedIn(viewer)
        for (const reference of [post.postId, post.slug]) {
          const response = await request.get(`/api/v1/posts/${reference}`).expect(200)
          expect(response.body.post.id).toBe(post.postId)
          expect(response.body.community_review_state).toBe('community_removed')
          expect(response.body.post.can_lock).toBeUndefined()
          expect(response.body.post.can_delete).toBeUndefined()
          expect(response.body.post.can_unpublish_from_community).toBeUndefined()
          expect(response.headers['cache-control']).toBe('private, no-store')
          expect(JSON.stringify(response.body)).not.toContain(HELD_RULE_TEXT)
        }
      }
      for (const viewer of [null, fixture.member]) await expectClosed(viewer, post.postId)
      const authorResponse = await (
        await signedIn(fixture.author)
      )
        .get(`/api/v1/posts/${post.postId}`)
        .expect(decision === 'rejected' ? 200 : 404)
      expect(authorResponse.body.community_review_state).toBe(
        decision === 'rejected' ? 'community_rejected' : undefined,
      )
    },
  )

  it('is refused every write, and finds it in no list', async () => {
    const { postId } = await insertRemoved(fixture)
    // A paid plan, so that no contribution gate answers before the access check does.
    await createTestMembership({ user_id: fixture.moderator.id, plan: 'plus' })
    const moderator = await signedIn(fixture.moderator)
    await moderator.get(`/api/v1/posts/${postId}`).expect(200)

    await moderator.put(`/api/v1/posts/${postId}/vote`).send({ choice: 'like' }).expect(404)
    // Commenting refuses any post its community has not approved, before and after this read.
    await moderator
      .post('/api/v1/posts')
      .send({
        post_type: 'comment',
        parent_post_id: postId,
        markdown: 'A reply to a removed post',
        cf_turnstile_response: 'test-bypass',
      })
      .expect(403)
    await moderator.patch(`/api/v1/posts/${postId}`).send({ title: 'Taken over' }).expect(404)
    await moderator.delete(`/api/v1/posts/${postId}`).expect(404)
    await moderator
      .post(`/api/v1/entity-relations/post/${postId}/related/url`)
      .send({ objectId: crypto.randomUUID() })
      .expect(404)
    await moderator.put(`/api/v1/bookmarks/post/${postId}/save`).expect(404)
    await moderator.put(`/api/v1/bookmarks/post/${postId}/subscribe`).expect(404)
    await moderator.post(`/api/v1/posts/${postId}/lock`).expect(404)
    await moderator.get(`/api/v1/posts/${postId}/images`).expect(404)
    await moderator.get(`/api/v1/posts/${postId}/descendants`).expect(404)
    expect(await getTestPostDeletedAt(postId)).toBeNull()

    for (const path of [
      `/api/v1/communities/${fixture.community.id}/posts`,
      `/api/v1/posts?creator=${fixture.author.id}&sort=new`,
    ]) {
      const list = await moderator.get(path).expect(200)
      expect(JSON.stringify(list.body.results)).not.toContain(postId)
    }
  })

  it('cannot open it once they stop being an active moderator of that community', async () => {
    const other = await createModeratedCommunity()
    const [demoted, removed, banned] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const communityId = fixture.community.id
    await Promise.all(
      [demoted, removed, banned].map(user =>
        insertTestCommunityMember({ communityId, userId: user.id, role: 'moderator' }),
      ),
    )
    const { postId } = await insertRemoved(fixture)
    for (const viewer of [demoted, removed, banned])
      await (await signedIn(viewer)).get(`/api/v1/posts/${postId}`).expect(200)

    await updateTestCommunityMemberRole(communityId, demoted.id, 'member')
    await removeTestCommunityMember(communityId, removed.id)
    await insertTestCommunityBan({ communityId, userId: banned.id, bannedById: fixture.owner.id })

    for (const viewer of [demoted, removed, banned, other.owner, other.moderator])
      await expectClosed(viewer, postId)
  })

  it('cannot open their own removed post', async () => {
    const { postId } = await insertRemoved(fixture, fixture.moderator)

    await expectClosed(fixture.moderator, postId)
    await (await signedIn(fixture.owner)).get(`/api/v1/posts/${postId}`).expect(200)
  })

  it('cannot open a deleted post', async () => {
    const { postId } = await insertRemoved(fixture)
    await deleteTestPost(postId)

    const response = await (await signedIn(fixture.moderator)).get(`/api/v1/posts/${postId}`)
    expect(response.status).toBe(404)
  })

  it.each([
    'platform removal',
    'platform rejection',
    'platform clearance rejection',
    'platform clearance hold',
    'sexual_minors decision',
  ] as const)('cannot open a post after a %s', async decision => {
    const { community, staff } = fixture
    let postId: string
    if (decision === 'platform rejection') {
      ;({ postId } = await insertUnpublishedPost(fixture, fixture.author, 'waiting'))
      await rejectTestCommunityPost(staff, community.id, postId)
    } else if (decision === 'platform removal') {
      ;({ postId } = await insertPublished(fixture, fixture.author))
      await unpublishPost(staff, community.id, postId)
    } else {
      ;({ postId } = await insertRemoved(fixture))
      if (decision === 'platform clearance rejection')
        await setTestPostClearanceStatus(postId, 'rejected')
      if (decision === 'platform clearance hold')
        await setTestPostClearanceStatus(postId, 'in_review')
      if (decision === 'sexual_minors decision') {
        await setPostLLMModerationContentSha256(postId, Buffer.alloc(32, 7))
        await recordTestPostModerationDisposition({
          postId,
          source: 'openai_omni',
          disposition: 'reject',
          reasonCode: 'sexual_minors',
        })
      }
    }

    await expectClosed(fixture.moderator, postId)
    await expectClosed(fixture.owner, postId)
    await (await signedIn(staff)).get(`/api/v1/posts/${postId}`).expect(200)
  })

  it('does not learn who wrote an anonymous post', async () => {
    const { postId } = await insertPublished(fixture, fixture.author, { isAnonymous: true })
    await unpublishPost(fixture.owner, fixture.community.id, postId)

    const response = await (
      await signedIn(fixture.moderator)
    )
      .get(`/api/v1/posts/${postId}`)
      .expect(200)

    expect(response.body.community_review_state).toBe('community_removed')
    expect(response.body.author_aside).toBeNull()
    expect(response.headers['cache-tag']).toBeUndefined()
    expect(JSON.stringify(response.body)).not.toContain(fixture.author.id)
  })

  it('reads the linked experiences of a removed review', async () => {
    const { postId } = await insertPublished(fixture, fixture.author, { postType: 'review' })
    const slug = `linked-${crypto.randomUUID()}`
    const experienceId = await insertTestExperience({
      title: slug,
      slug,
      createdById: fixture.author.id,
    })
    await replaceReviewExperienceLinks(fixture.author, postId, false, [experienceId], {})
    await unpublishPost(fixture.owner, fixture.community.id, postId)

    const response = await (
      await signedIn(fixture.moderator)
    )
      .get(`/api/v1/posts/${postId}`)
      .expect(200)

    expect(response.body.review_linked_experiences).toMatchObject([{ id: experienceId }])
  })

  it('can open it from the moderation history, which links it', async () => {
    const { postId, slug } = await insertRemoved(fixture)
    const history = `/api/v1/communities/${fixture.community.id}/modlog`

    const asModerator = await (await signedIn(fixture.moderator)).get(history).expect(200)

    expect(asModerator.body.posts[postId]).toMatchObject({ can_open: true, slug })
  })
})

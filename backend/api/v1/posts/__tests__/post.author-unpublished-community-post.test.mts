import { withEntityListenerCompletion } from '@voucha/test-helpers/entity-listener-completion'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestUrlWithHostname,
  createTestUser,
  getPostLLMModerationContentSha256,
  getTestPostDeletedAt,
  getTestPostReviewVersion,
  insertTestCommunityMember,
  insertTestPost,
  removeTestCommunityMember,
  setTestPostRejectedAt,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { getClassifierRunRequestFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import {
  createUnpublishedPostCommunity,
  HELD_RULE_TEXT,
  insertUnpublishedPost,
} from '@voucha/test-helpers/author-unpublished-community-post'
import { updateTestCommunityPostReviewState } from '@voucha/test-helpers/entities/community-post-reviews'
import { approvePublication } from '@services/communities/publications/moderate'
import type { PrivateUser } from '@services/users/types'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'

const requestsOf = (postId: string) =>
  getClassifierRunRequestFacts(postId, COMMUNITY_MODERATION_CLASSIFIER_SLUG)

async function signedIn(user: PrivateUser | null) {
  const request = createRequest()
  if (user) await request.authenticateAs(user)
  return request
}

describe.each([
  ['waiting', 'pending_approval'],
  ['held', 'automod_held'],
] as const)('an author and their own %s community post', (state, reviewState) => {
  let fixture: Awaited<ReturnType<typeof createUnpublishedPostCommunity>>
  let staff: PrivateUser

  beforeAll(async () => {
    fixture = await createUnpublishedPostCommunity()
    staff = await createTestUser({ administrator: true })
  })

  const insert = () => insertUnpublishedPost(fixture, fixture.author, state)

  it('opens it by id and slug with its real state and no rule text', async () => {
    const { postId, slug } = await insert()
    const author = await signedIn(fixture.author)

    for (const reference of [postId, slug]) {
      const response = await author.get(`/api/v1/posts/${reference}`).expect(200)
      expect(response.body.post.id).toBe(postId)
      expect(response.body.community_review_state).toBe(reviewState)
      expect(response.body.post.can_delete).toBe(true)
      expect(response.body.post.can_lock).toBeUndefined()
      expect(response.headers['cache-control']).toBe('private, no-store')
      expect(JSON.stringify(response.body)).not.toContain(HELD_RULE_TEXT)
    }
    const staffResponse = await (await signedIn(staff)).get(`/api/v1/posts/${postId}`).expect(200)
    expect(staffResponse.body.community_review_state).toBeUndefined()
  })

  it('gives nobody else a way in, before or after the author reads it', async () => {
    const { postId, slug } = await insert()
    await (await signedIn(fixture.author)).get(`/api/v1/posts/${postId}`).expect(200)
    const otherAuthor = await createTestUser()

    for (const viewer of [null, fixture.member, fixture.owner, otherAuthor]) {
      const request = await signedIn(viewer)
      await request.get(`/api/v1/posts/${postId}`).expect(404)
      await request.get(`/api/v1/posts/${slug}`).expect(404)
    }
    for (const viewer of [fixture.member, fixture.owner, otherAuthor]) {
      const request = await signedIn(viewer)
      await request.patch(`/api/v1/posts/${postId}`).send({ title: 'Taken over' }).expect(404)
      await request.delete(`/api/v1/posts/${postId}`).expect(404)
    }
    await (await signedIn(null)).delete(`/api/v1/posts/${postId}`).expect(401)
    expect(await getTestPostDeletedAt(postId)).toBeNull()
  })

  it('stays out of lists, for the author too', async () => {
    const { postId } = await insert()
    for (const viewer of [null, fixture.member, fixture.author]) {
      const request = await signedIn(viewer)
      const community = await request
        .get(`/api/v1/communities/${fixture.community.id}/posts`)
        .expect(200)
      expect(JSON.stringify(community.body.results)).not.toContain(postId)
      const byCreator = await request
        .get(`/api/v1/posts?creator=${fixture.author.id}&sort=new`)
        .expect(200)
      expect(JSON.stringify(byCreator.body.results)).not.toContain(postId)
    }
  })

  it('grants the author no interaction with it or its comments', async () => {
    const { postId } = await insert()
    const commentId = await insertTestPost({
      title: '',
      slug: crypto.randomUUID(),
      markdown: 'A reply',
      postType: 'comment',
      createdById: fixture.member.id,
      communityId: fixture.community.id,
      rootId: postId,
      parentId: postId,
    })
    const author = await signedIn(fixture.author)
    await author.get(`/api/v1/posts/${postId}/descendants`).expect(404)
    await author.get(`/api/v1/posts/${postId}/follow-context`).expect(404)
    await author.get(`/api/v1/posts/${commentId}`).expect(404)
    await author.post(`/api/v1/posts/${postId}/lock`).expect(404)
  })

  it('gives its author no way to delete a comment under it as a community moderator', async () => {
    const moderator = await createTestUser()
    await insertTestCommunityMember({
      communityId: fixture.community.id,
      userId: moderator.id,
      role: 'moderator',
    })
    const { postId } = await insertUnpublishedPost(fixture, moderator, state)
    const commentId = await insertTestPost({
      title: '',
      slug: crypto.randomUUID(),
      markdown: 'A reply',
      postType: 'comment',
      createdById: fixture.member.id,
      communityId: fixture.community.id,
      rootId: postId,
      parentId: postId,
    })

    const own = await (await signedIn(moderator)).get(`/api/v1/posts/${postId}`).expect(200)
    // Pinning is offered with unpublishing, which needs a published post.
    expect(own.body.post.can_unpublish_from_community).toBeUndefined()
    await (await signedIn(moderator)).delete(`/api/v1/posts/${commentId}`).expect(404)
    expect(await getTestPostDeletedAt(commentId)).toBeNull()
  })

  it('lists its images for the author and nobody else', async () => {
    const { postId } = await insert()
    const path = `/api/v1/posts/${postId}/images`

    const images = await (await signedIn(fixture.author)).get(path).expect(200)
    expect(images.body.images).toEqual([])
    await (await signedIn(fixture.member)).get(path).expect(404)
    await (await signedIn(null)).get(path).expect(404)
  })

  it('lets the author tag it but not vote on the tag', async () => {
    const { postId } = await insert()
    const author = await signedIn(fixture.author)
    const urlId = await createTestUrlWithHostname()

    const related = await author
      .post(`/api/v1/entity-relations/post/${postId}/related/url`)
      .send({ objectId: urlId })
      .expect(201)
    await author
      .put(`/api/v1/entity-relations/${related.body.relation.id}/vote`)
      .send({ choice: 'confirm' })
      .expect(404)
  })

  it('offers locking to a staff author, whom the lock route admits', async () => {
    const { postId } = await insertUnpublishedPost(fixture, staff, state)
    const author = await signedIn(staff)

    const response = await author.get(`/api/v1/posts/${postId}`).expect(200)
    expect(response.body.community_review_state).toBe(reviewState)
    expect(response.body.post.can_lock).toBe(true)
    await author.post(`/api/v1/posts/${postId}/lock`).expect(204)
  })

  it('requests one rule check of an edit, and no approval of the old text publishes it', async () => {
    const { postId } = await insert()
    const oldDigest = (await getPostLLMModerationContentSha256(postId))!
    expect(await requestsOf(postId)).toEqual([])
    const oldVersion = await getTestPostReviewVersion(postId)
    const author = await signedIn(fixture.author)

    await withEntityListenerCompletion(
      [{ jobName: 'processPostUpdated', entityId: postId }],
      async () => {
        const edited = await author
          .patch(`/api/v1/posts/${postId}`)
          .send({ title: 'Corrected title' })
          .expect(200)
        expect(edited.body.post.title).toBe('Corrected title')
      },
    )

    const newDigest = (await getPostLLMModerationContentSha256(postId))!
    expect(newDigest.equals(oldDigest)).toBe(false)
    expect(await requestsOf(postId)).toMatchObject([{ input_sha256: newDigest, stale_at: null }])
    await expect(
      approvePublication(fixture.owner, fixture.community.id, postId, {
        reviewVersion: oldVersion,
      }),
    ).rejects.toMatchObject({ status: 409 })
    const reread = await author.get(`/api/v1/posts/${postId}`).expect(200)
    expect(reread.body.community_review_state).toBe(reviewState)
    await (await signedIn(fixture.member)).get(`/api/v1/posts/${postId}`).expect(404)
  })

  it('deletes it', async () => {
    const { postId } = await insert()
    const author = await signedIn(fixture.author)

    await author.delete(`/api/v1/posts/${postId}`).expect(204)
    expect(await getTestPostDeletedAt(postId)).not.toBeNull()
    await author.get(`/api/v1/posts/${postId}`).expect(404)
  })

  it.each(['removal', 'platform rejection'] as const)(
    'keeps the author out after a %s',
    async decision => {
      const { postId } = await insert()
      const review = { communityId: fixture.community.id, postId }
      if (decision === 'removal')
        await updateTestCommunityPostReviewState({ ...review, unpublishedAt: new Date() })
      if (decision === 'platform rejection') await setTestPostRejectedAt(postId, new Date())
      const author = await signedIn(fixture.author)

      await author.get(`/api/v1/posts/${postId}`).expect(404)
      await author.patch(`/api/v1/posts/${postId}`).send({ title: 'Changed' }).expect(404)
      await author.delete(`/api/v1/posts/${postId}`).expect(404)
    },
  )

  it('lets the author read a moderator-rejected post read-only', async () => {
    const { postId } = await insert()
    await updateTestCommunityPostReviewState({
      communityId: fixture.community.id,
      postId,
      rejectedAt: new Date(),
    })
    const author = await signedIn(fixture.author)

    const response = await author.get(`/api/v1/posts/${postId}`).expect(200)
    expect(response.body.community_review_state).toBe('community_rejected')
    await author.patch(`/api/v1/posts/${postId}`).send({ title: 'Changed' }).expect(404)
    await author.delete(`/api/v1/posts/${postId}`).expect(404)
  })
})

describe('an author removed from a private community', () => {
  it('loses their waiting post with the rest of the community', async () => {
    const fixture = await createUnpublishedPostCommunity({ visibility: 'private' })
    const { postId } = await insertUnpublishedPost(fixture, fixture.author, 'waiting')
    const author = await signedIn(fixture.author)
    await author.get(`/api/v1/posts/${postId}`).expect(200)

    await removeTestCommunityMember(fixture.community.id, fixture.author.id)

    await author.get(`/api/v1/posts/${postId}`).expect(404)
    await author.delete(`/api/v1/posts/${postId}`).expect(404)
  })
})

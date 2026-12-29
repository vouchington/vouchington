import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestPost,
  createTestTopic,
  createTestUrlWithHostname,
  createTestUser,
  createTestUserWithAge,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityBan,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createCommunityPostFixture } from '@voucha/test-helpers/services/posts/test-support'
import { createEntityRelationAction } from '@services/entity-relation-actions/create'
import { retractEntityRelationVote } from '@services/elections-votes/entity-relation'
import { sharePostWithFollowers, sendPostToFollowers } from '@services/follower-distributions'
import { addPostRating, updatePostRating, deletePostRating } from '@services/posts/post-ratings'
import { replacePostRatings } from '@services/posts/post-ratings/replace'
import { addPostHashtag } from '@services/posts/add-hashtag'
import { setPostImages } from '@services/posts/images'
import { uploadPostProof, removePostProof } from '@services/posts/proof-files'
import { updatePost } from '@services/posts/update'
import type { PrivateUser } from '@services/users/types'

const authority = { kind: 'first_party' } as const
const audience = { privacy: 'private', broadcast: 'users' } as const

async function fixture(visibility: 'public' | 'private', author?: PrivateUser) {
  const owner = await createTestUserWithAge(400 * 86400000)
  const community = await insertTestCommunity({
    createdById: owner.id,
    visibility,
    should_allow_review_posts: true,
  })
  const communityId = community.id
  await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
  const post = await createTestPost({
    user: author ?? owner,
    community_id: communityId,
    post_type: 'review',
    ...(visibility === 'private' ? audience : {}),
  })
  const topic = await createTestTopic({ user: owner })
  const rating = { topic_id: topic.id, rating: 4, order_index: 0 }
  const tag = {
    entityType: 'post',
    entityId: post.id,
    predicate: 'category',
    objectType: 'topic',
    objectId: topic.id,
  }
  return { owner, communityId, post, rating, tag }
}

describe('community post contributions', () => {
  it.each(['administrator', 'moderator'] as const)(
    'refuses private post writes by a non-member %s',
    async role => {
      const staff = await createTestUserWithAge(
        400 * 86400000,
        role === 'administrator' ? { administrator: true } : { extraRoles: [role] },
      )
      const { owner, communityId, post, rating, tag } = await fixture('private', staff)
      const other = await createTestPost({ user: owner })
      const urlId = await createTestUrlWithHostname()
      const tagged = await createCommunityPostFixture(owner, communityId, audience)
      const { relation } = await createEntityRelationAction(owner, authority, {
        ...tag,
        entityId: tagged.id,
      })
      const related = { ...tag, predicate: 'related', objectType: 'post', objectId: other.id }
      const request = createRequest()
      await request.authenticateAs(staff)
      const vote = `/api/v1/entity-relations/${relation.id}/vote`
      const writes: Record<string, () => Promise<unknown>> = {
        discussion: () => createCommunityPostFixture(staff, communityId, audience),
        comment: () =>
          createCommunityPostFixture(staff, communityId, {
            post_type: 'comment',
            parent_post_id: post.id,
          }),
        edit: () => updatePost(staff, post, { title: 'Changed title' }),
        hashtag: () => addPostHashtag(staff, post.id, 'travel', authority),
        images: () => setPostImages(staff, post, [], []),
        add: () => addPostRating(staff, post, rating),
        replace: () => replacePostRatings(staff, post, [rating], []),
        editRating: () => updatePostRating(staff, post, rating.topic_id, { rating: 2 }),
        deleteRating: () => deletePostRating(staff, post, rating.topic_id),
        tag: () => createEntityRelationAction(staff, authority, tag),
        url: () =>
          createEntityRelationAction(staff, authority, {
            ...related,
            objectType: 'url',
            objectId: urlId,
          }),
        relatedSubject: () => createEntityRelationAction(staff, authority, related),
        relatedObject: () =>
          createEntityRelationAction(staff, authority, {
            ...related,
            entityId: other.id,
            objectId: post.id,
          }),
        withdraw: () => retractEntityRelationVote(staff, relation.id!),
        uploadProof: () => uploadPostProof(staff, post.id, 'JVBERi0='),
        removeProof: () => removePostProof(staff, post.id),
      }
      for (const write of Object.values(writes)) {
        await expect(write()).rejects.toMatchObject({ status: 403 })
      }
      await request.post(`/api/v1/posts/${post.id}/ratings`).send(rating).expect(403)
      await request.put(vote).send({ choice: 'confirm' }).expect(403)
      await request.delete(vote).expect(403)
      const ballot = `/api/v1/posts/${post.id}/vote`
      await request
        .put(ballot)
        .send({ choice: 'like' })
        .expect(role === 'administrator' ? 403 : 404)
      await request.delete(ballot).expect(404)
      const privatePost = await createTestPost({
        user: owner,
        community_id: communityId,
        ...audience,
      })
      await expect(sharePostWithFollowers(staff, privatePost.id)).rejects.toMatchObject({
        status: 400,
      })
      await expect(
        sendPostToFollowers(staff, privatePost.id, { audience: 'all_followers' }),
      ).rejects.toMatchObject({ status: 400 })
    },
  )

  it('keeps administrator moderation separate from mixed content edits', async () => {
    const admin = await createTestUser({ administrator: true })
    const { post } = await fixture('private')
    const slug = `moderated-${createRandomString(10)}`
    await expect(updatePost(admin, post, { slug, title: 'Mixed edit' })).rejects.toMatchObject({
      status: 403,
    })
    const updated = await updatePost(admin, post, { slug, archive: true, ...audience })
    expect(updated.slug).toBe(slug)
    expect(updated.archived_at).toBeTruthy()
  })

  it('allows public community ratings and topics without joining', async () => {
    const admin = await createTestUser({ administrator: true })
    const { post, rating, tag } = await fixture('public')
    await addPostRating(admin, post, rating)
    const { relation } = await createEntityRelationAction(admin, authority, tag)
    expect(relation.subject_id).toBe(post.id)
  })

  it('lets a member contribute to a private review and checks both posts on a relation vote', async () => {
    const { owner, communityId, post, rating, tag } = await fixture('private')
    const published = await createCommunityPostFixture(owner, communityId, audience)
    await addPostRating(owner, post, rating)
    const other = await createTestPost({ user: owner })
    const { relation } = await createEntityRelationAction(owner, authority, {
      ...tag,
      entityId: other.id,
      predicate: 'related',
      objectType: 'post',
      objectId: published.id,
    })
    const stranger = await createTestUserWithAge(400 * 86400000)
    const request = createRequest()
    await request.authenticateAs(stranger)
    await request
      .put(`/api/v1/entity-relations/${relation.id}/vote`)
      .send({ choice: 'confirm' })
      .expect(404)
    await insertTestCommunityMember({ communityId, userId: stranger.id, role: 'member' })
    await request
      .put(`/api/v1/entity-relations/${relation.id}/vote`)
      .send({ choice: 'confirm' })
      .expect(204)
  })

  it.each(['administrator', 'moderator'] as const)(
    'denies a banned %s with a live membership row',
    async role => {
      const staff = await createTestUser(
        role === 'administrator' ? { administrator: true } : { extraRoles: [role] },
      )
      const { communityId, owner, post, rating, tag } = await fixture('private')
      await insertTestCommunityMember({ communityId, userId: staff.id, role: 'member' })
      await insertTestCommunityBan({ communityId, userId: staff.id, bannedById: owner.id })
      const request = createRequest()
      await request.authenticateAs(staff)
      const detail = await request.get(`/api/v1/communities/${communityId}`).expect(200)
      expect(detail.body.membership).toBeNull()
      const { relation } = await createEntityRelationAction(owner, authority, tag)
      await request.delete(`/api/v1/entity-relations/${relation.id}/vote`).expect(403)
      await expect(addPostRating(staff, post, rating)).rejects.toMatchObject({ status: 403 })
      await expect(createEntityRelationAction(staff, authority, tag)).rejects.toMatchObject({
        status: 403,
      })
    },
  )

  it('checks visibility before a stranger can vote on a relation', async () => {
    const { owner, tag } = await fixture('private')
    const { relation } = await createEntityRelationAction(owner, authority, tag)
    const stranger = await createTestUserWithAge(400 * 86400000)
    const request = createRequest()
    await request.authenticateAs(stranger)
    const vote = `/api/v1/entity-relations/${relation.id}/vote`
    await request.put(vote).send({ choice: 'confirm' }).expect(404)
    await request.delete(vote).expect(404)
    await expect(retractEntityRelationVote(stranger, relation.id!)).rejects.toMatchObject({
      status: 404,
    })
  })
})

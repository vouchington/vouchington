import { describe, expect, it } from 'vitest'
import {
  createTestPost,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
} from '@voucha/test-helpers'
import { getRelatablePostIds } from './post-access.mts'

describe('relation post role visibility', () => {
  it('hides approved private community posts from a banned member before cleanup', async () => {
    const author = await createTestUser()
    const user = await createTestUser()
    const community = await insertTestCommunity({ createdById: author.id, visibility: 'private' })
    const post = await createTestPost({
      user: author,
      community_id: community.id,
      privacy: 'private',
      broadcast: 'users',
    })
    await insertTestCommunityPostReview({ communityId: community.id, postId: post.id })
    await insertTestCommunityMember({ communityId: community.id, userId: user.id })
    const viewer = { kind: 'user', userId: user.id, staffRole: null } as const
    const ids = { subjectIds: [post.id], objectIds: [post.id] }
    await expect(getRelatablePostIds(viewer, ids)).resolves.toEqual({
      subjectIds: new Set([post.id]),
      objectIds: new Set([post.id]),
    })

    await insertTestCommunityBan({
      communityId: community.id,
      userId: user.id,
      bannedById: author.id,
    })

    await expect(getRelatablePostIds(viewer, ids)).resolves.toEqual({
      subjectIds: new Set(),
      objectIds: new Set(),
    })
  })

  it('allows an author to use a pending community post as a subject without exposing it as an object', async () => {
    const author = await createTestUser()
    const community = await insertTestCommunity({ createdById: author.id })
    const pending = await createTestPost({ user: author, community_id: community.id })
    const publicPost = await createTestPost({ user: author })
    const result = await getRelatablePostIds(
      { kind: 'user', userId: author.id, staffRole: null },
      {
        subjectIds: [pending.id, publicPost.id, pending.id],
        objectIds: [pending.id, publicPost.id, publicPost.id],
      },
    )
    expect(result.subjectIds).toEqual(new Set([pending.id, publicPost.id]))
    expect(result.objectIds).toEqual(new Set([publicPost.id]))
  })

  it('keeps private posts hidden in both roles and handles either empty role', async () => {
    const author = await createTestUser()
    const privatePost = await createTestPost({
      user: author,
      privacy: 'private',
      broadcast: 'followers',
    })
    const publicPost = await createTestPost({ user: author })
    const anonymous = { kind: 'anonymous' } as const
    const ids = [privatePost.id, publicPost.id]
    const subjectOnly = await getRelatablePostIds(anonymous, { subjectIds: ids, objectIds: [] })
    const objectOnly = await getRelatablePostIds(anonymous, { subjectIds: [], objectIds: ids })
    expect(subjectOnly).toEqual({ subjectIds: new Set([publicPost.id]), objectIds: new Set() })
    expect(objectOnly).toEqual({ subjectIds: new Set(), objectIds: new Set([publicPost.id]) })
    expect(await getRelatablePostIds(anonymous, { subjectIds: [], objectIds: [] })).toEqual({
      subjectIds: new Set(),
      objectIds: new Set(),
    })
  })

  it('can exclude blocked root post types for delegated object writes', async () => {
    const author = await createTestUser()
    const recommendation = await createTestPost({ user: author, post_type: 'topic_recommendation' })
    const discussion = await createTestPost({ user: author })
    const viewer = { kind: 'user', userId: author.id, staffRole: null } as const
    const allowed = await getRelatablePostIds(
      viewer,
      { subjectIds: [], objectIds: [recommendation.id, discussion.id] },
      undefined,
      ['topic_recommendation'],
    )

    expect(allowed.objectIds).toEqual(new Set([discussion.id]))
  })
})

import { readStateExists } from '@voucha/test-helpers/entities/read-states'
import { describe, it, beforeAll, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, createRandomString, insertTestPost } from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

describe('PUT /api/v1/bookmarks/post/:id/read', () => {
  let user: PrivateUser
  let postId: string

  beforeAll(async () => {
    user = await createTestUser()
    postId = await insertTestPost({
      title: `Read PUT Post ${createRandomString(8)}`,
      slug: `read-put-post-${createRandomString(8)}`,
      createdById: user.id,
      markdown: 'content',
    })
  })

  it('marks a post as read idempotently (200)', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request.put(`/api/v1/bookmarks/post/${postId}/read`).expect(200)
    await request.put(`/api/v1/bookmarks/post/${postId}/read`).expect(200)
    expect(await readStateExists(user.id, 'post', postId)).toBe(true)
  })

  it('returns 404 for an unknown post reference', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request.put('/api/v1/bookmarks/post/not-a-uuid/read').expect(404)
  })
})

describe('DELETE /api/v1/bookmarks/post/:id/read', () => {
  let user: PrivateUser
  let postId: string

  beforeAll(async () => {
    user = await createTestUser()
    postId = await insertTestPost({
      title: `Read DEL Post ${createRandomString(8)}`,
      slug: `read-del-post-${createRandomString(8)}`,
      createdById: user.id,
      markdown: 'content',
    })
  })

  it('marks a post as unread (204)', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request.put(`/api/v1/bookmarks/post/${postId}/read`).expect(200)
    await request.delete(`/api/v1/bookmarks/post/${postId}/read`).expect(204)
  })

  it('is a no-op when post is not read', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request.delete(`/api/v1/bookmarks/post/${postId}/read`).expect(204)
  })

  it('returns 404 for an unknown post reference', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request.delete('/api/v1/bookmarks/post/not-a-uuid/read').expect(404)
  })
})

describe('/api/v1/bookmarks/post/:id/read for private posts', () => {
  it('marks the post and its comment read and unread for their creator', async () => {
    const user = await createTestUser()
    const postId = await insertTestPost({
      title: `Read Followers Post ${createRandomString(8)}`,
      slug: `read-followers-post-${createRandomString(8)}`,
      createdById: user.id,
      markdown: 'content',
      postType: 'discussion',
      privacy: 'private',
      broadcast: 'followers',
      clearanceStatus: 'approved',
    })
    const stranger = await createTestUser()
    const outsider = createRequest()
    await outsider.authenticateAs(stranger)
    await outsider.put(`/api/v1/bookmarks/post/${postId}/read`).expect(404)
    await outsider.delete(`/api/v1/bookmarks/post/${postId}/read`).expect(204)
    expect(await readStateExists(stranger.id, 'post', postId)).toBe(false)
    const request = createRequest()
    await request.authenticateAs(user)
    await request.put(`/api/v1/bookmarks/post/${postId}/read`).expect(200)
    expect(await readStateExists(user.id, 'post', postId)).toBe(true)
    await request.delete(`/api/v1/bookmarks/post/${postId}/read`).expect(204)
    expect(await readStateExists(user.id, 'post', postId)).toBe(false)

    const commentId = await insertTestPost({
      title: `Read Followers Post Comment ${createRandomString(8)}`,
      slug: `read-followers-post-comment-${createRandomString(8)}`,
      createdById: user.id,
      markdown: 'content',
      postType: 'comment',
      rootId: postId,
      parentId: postId,
    })
    await request.put(`/api/v1/bookmarks/post/${commentId}/read`).expect(200)
    expect(await readStateExists(user.id, 'post', commentId)).toBe(true)
    await request.delete(`/api/v1/bookmarks/post/${commentId}/read`).expect(204)
    expect(await readStateExists(user.id, 'post', commentId)).toBe(false)
  })
})

import { createCommunityPostFixture } from '@voucha/test-helpers/services/posts/test-support'
import { describe, expect, it } from 'vitest'
import {
  insertTestCommunity,
  insertTestCommunityMember,
  blockUser,
  createTestUser,
  insertTestPost,
  muteUser,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

describe('Comment folding', () => {
  it('folds only named commenters for the reader who blocked or muted them', async () => {
    const [reader, blocked, muted] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await blockUser(reader, blocked)
    await muteUser(reader, muted)
    const rootId = await insertTestPost({
      title: 'Thread',
      slug: crypto.randomUUID(),
      createdById: reader.id,
      markdown: 'Discussion',
    })
    const comment = (createdById: string, isAnonymous = false, parentId = rootId) =>
      insertTestPost({
        title: '',
        slug: crypto.randomUUID(),
        createdById,
        markdown: 'Reply',
        postType: 'comment',
        rootId,
        parentId,
        isAnonymous,
      })
    const [blockedId, mutedId, anonymousBlockedId, anonymousMutedId, ownId] = await Promise.all([
      comment(blocked.id),
      comment(muted.id),
      comment(blocked.id, true),
      comment(muted.id, true),
      comment(reader.id),
    ])
    const path = `/api/v1/posts/${rootId}/descendants`
    const request = createRequest()
    await request.authenticateAs(reader)
    const { body, headers } = await request.get(path).expect(200)
    expect(headers['cache-control']).toBe('private, no-store')
    expect(body.results).toHaveLength(5)
    expect(body.posts[blockedId].comment_fold_reason).toBe('blocked')
    expect(body.posts[mutedId].comment_fold_reason).toBe('muted')
    for (const id of [anonymousBlockedId, anonymousMutedId]) {
      expect(body.posts[id].created_by_id).toBeNull()
      const trail = await request.get(`/api/v1/posts/${id}/ancestors`).expect(200)
      expect(trail.body.posts[id]).not.toHaveProperty('comment_fold_reason')
      expect(body.posts[id]).not.toHaveProperty('comment_fold_reason')
    }
    expect(body.posts[ownId]).not.toHaveProperty('comment_fold_reason')
    const other = createRequest()
    await other.authenticateAs(blocked)
    for (const viewer of [other, createRequest()]) {
      const response = await viewer.get(path).expect(200)
      expect(response.body.results).toHaveLength(5)
      for (const post of Object.values(response.body.posts))
        expect(post).not.toHaveProperty('comment_fold_reason')
    }
    const anon = await comment(blocked.id, true, blockedId)
    const target = await comment(muted.id, false, anon)
    const link = `/api/v1/posts/${target}/ancestors`
    const trail = await request.get(link).expect(200)
    expect(trail.body.posts[blockedId].comment_fold_reason).toBe('blocked')
    expect(trail.body.posts[target].comment_fold_reason).toBe('muted')
    expect(trail.body.posts[anon]).not.toHaveProperty('comment_fold_reason')
    const publicTrail = await createRequest().get(link).expect(200)
    for (const post of Object.values(publicTrail.body.posts))
      expect(post).not.toHaveProperty('comment_fold_reason')
  })

  it('keeps comments visible where the reader moderates', async () => {
    const [reader, author] = await Promise.all([createTestUser(), createTestUser()])
    await muteUser(reader, author)
    const community = await insertTestCommunity({ createdById: author.id })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: reader.id,
      role: 'moderator',
    })
    await insertTestCommunityMember({ communityId: community.id, userId: author.id, role: 'owner' })
    const { id: rootId } = await createCommunityPostFixture(author, community.id)
    const id = await insertTestPost({
      title: '',
      slug: crypto.randomUUID(),
      createdById: author.id,
      markdown: 'Reply',
      postType: 'comment',
      communityId: community.id,
      rootId,
      parentId: rootId,
    })
    const request = createRequest()
    await request.authenticateAs(reader)
    const { body } = await request.get(`/api/v1/posts/${rootId}/descendants`).expect(200)
    const trail = await request.get(`/api/v1/posts/${id}/ancestors`).expect(200)
    expect(trail.body.posts[id]).not.toHaveProperty('comment_fold_reason')
    expect(body.posts[id]).not.toHaveProperty('comment_fold_reason')
  })
})

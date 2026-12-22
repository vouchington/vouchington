import { describe, expect, it } from 'vitest'
import { updatePost } from '@services/posts/update'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { createCommunityPostFixture } from '@voucha/test-helpers/services/posts/test-support'

describe('private community staff access', () => {
  it.each(['moderator', 'administrator'] as const)(
    'lets staff with role %s read without joining or contributing',
    async role => {
      const owner = await createTestUser()
      const staff = await createTestUser(
        role === 'administrator' ? { administrator: true } : { extraRoles: [role] },
      )
      const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
      const communityId = community.id
      await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
      const audience = { privacy: 'private', broadcast: 'users' } as const
      const post = await createCommunityPostFixture(owner, communityId, audience)
      const request = createRequest()
      await request.authenticateAs(staff)
      const path = `/api/v1/communities/${communityId}`
      const detail = await request.get(path).expect(200)
      expect(detail.body.community.id).toBe(communityId)
      expect(detail.body.membership).toBeNull()
      await request.get(`/api/v1/posts/${post.id}`).expect(200)
      const feed = await request.get(`${path}/posts`).expect(200)
      expect(feed.body.posts[post.id].id).toBe(post.id)
      await request.post(`${path}/members`).expect(403)
      await expect(
        updatePost(staff, post, { markdown: 'Changed without joining' }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(createCommunityPostFixture(staff, communityId, audience)).rejects.toMatchObject({
        status: 403,
      })
      await expect(
        createCommunityPostFixture(staff, communityId, {
          post_type: 'comment',
          parent_post_id: post.id,
        }),
      ).rejects.toMatchObject({ status: 403 })
      await request
        .put(`/api/v1/posts/${post.id}/vote`)
        .send({ choice: 'like' })
        .expect(role === 'administrator' ? 403 : 404)
      await insertTestCommunityMember({ communityId, userId: staff.id, role: 'member' })
      await request
        .put(`/api/v1/posts/${post.id}/vote`)
        .send({ choice: 'like' })
        .expect(role === 'administrator' ? 403 : 204)
      await expect(createCommunityPostFixture(staff, communityId, audience)).resolves.toMatchObject(
        { community_id: communityId },
      )
    },
  )
})

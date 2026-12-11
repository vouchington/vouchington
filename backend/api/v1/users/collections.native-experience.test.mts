import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertEntityRelation,
  insertTestCommunity,
  insertTestCommunityMember,
  safeUsername,
} from '@voucha/test-helpers'
import { createNativeRequest } from '@voucha/test-helpers/native-api-request'
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { updateUserFields } from '@services/users/update-fields'

describe('native user experience collections', () => {
  it('keeps saved experience posts compatible for native clients and canonical for web', async () => {
    const owner = await createTestUser({ username: safeUsername('native-saved-experience') })
    if (!owner) throw new Error('Failed to create owner')
    const postId = await insertTestExperience({
      title: `Saved experience ${owner.id}`,
      slug: `saved-experience-${owner.id}`,
      createdById: owner.id,
      vertical: 'credit_card',
    })
    await insertEntityRelation('relation__user__save__post', owner.id, postId)

    const nativeRequest = createNativeRequest()
    await nativeRequest.authenticateAs(owner)
    const native = await nativeRequest
      .get(`/api/v1/users/${owner.username}/posts/saved`)
      .expect(200)
    expect(native.body.results).toHaveLength(1)
    expect(native.body.results[0]).toMatchObject({
      id: postId,
      post_type: 'data_point',
      data_point_vertical: 'credit_card',
    })
    expect(native.body.results[0]).not.toHaveProperty('experience_template_key')
    expect(native.headers['cache-control']).toBe('private, no-store')

    const webRequest = createRequest()
    await webRequest.authenticateAs(owner)
    const web = await webRequest.get(`/api/v1/users/${owner.username}/posts/saved`).expect(200)
    expect(web.body.results).toHaveLength(1)
    expect(web.body.results[0]).toMatchObject({
      id: postId,
      post_type: 'experience',
      experience_template_key: 'credit_card',
    })
    expect(web.body.results[0]).not.toHaveProperty('data_point_vertical')
  })

  it('keeps community member and followed collection setting names transport-specific', async () => {
    const owner = await createTestUser({ username: safeUsername('native-community-list') })
    if (!owner) throw new Error('Failed to create owner')
    await updateUserFields(owner.id, { community_memberships_visibility: 'everyone' })
    const community = await insertTestCommunity({
      createdById: owner.id,
      visibility: 'public',
      should_allow_experience_posts: true,
    })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'member' })
    await insertEntityRelation('relation__user__proxy_follow__community', owner.id, community.id)

    const nativeRequest = createNativeRequest()
    await nativeRequest.authenticateAs(owner)
    const member = await nativeRequest
      .get(`/api/v1/users/${owner.username}/communities/member`)
      .expect(200)
    expect(member.body.results).toHaveLength(1)
    expect(member.body.results[0]).toMatchObject({
      id: community.id,
      should_allow_data_point_posts: true,
    })
    expect(member.body.results[0]).not.toHaveProperty('should_allow_experience_posts')
    expect(member.headers['cache-control']).toBe('private, no-store')

    const followed = await nativeRequest
      .get(`/api/v1/users/${owner.username}/communities/proxy-following`)
      .expect(200)
    expect(followed.body.results).toHaveLength(1)
    expect(followed.body.results[0]).toMatchObject({
      id: community.id,
      should_allow_data_point_posts: true,
    })
    expect(followed.body.results[0]).not.toHaveProperty('should_allow_experience_posts')
    expect(followed.headers['cache-control']).toBe('private, no-store')

    const web = await createRequest()
      .get(`/api/v1/users/${owner.username}/communities/member`)
      .expect(200)
    expect(web.body.results).toHaveLength(1)
    expect(web.body.results[0]).toMatchObject({
      id: community.id,
      should_allow_experience_posts: true,
    })
    expect(web.body.results[0]).not.toHaveProperty('should_allow_data_point_posts')
    expect(web.headers['cache-control']).toBe('public')
  })
})

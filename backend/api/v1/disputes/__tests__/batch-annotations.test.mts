import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { disputeAnnotationsConfig } from '@services/review-disputes/annotation-limits'
import { makeAnnotatedPostFixture } from '@voucha/test-helpers/annotated-review'
import { makeRelationParticipantPrivateForTest } from '@voucha/test-helpers/relation-read-context'
import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import type { PrivateUser } from '@services/users/types'
import { createTestUser } from '@voucha/test-helpers'
describe('POST /api/v1/posts/batch-dispute-annotations', () => {
  let staffUser: PrivateUser
  let regularUser: PrivateUser
  let postIdWithAnnotation: string

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
    const fixture = await makeAnnotatedPostFixture(staffUser.id)
    postIdWithAnnotation = fixture.postId
  })

  it('enforces the lowered post budget while allowing the boundary and empty input', async () => {
    const restore = overrideDynamicConfigFieldsForTest(disputeAnnotationsConfig, {
      max_batch_post_ids: 1,
    })
    try {
      const request = createRequest()
      await request.authenticateAs(regularUser)
      await request
        .post('/api/v1/posts/batch-dispute-annotations')
        .send({ post_ids: [postIdWithAnnotation, postIdWithAnnotation] })
        .expect(422)
      const boundary = await request
        .post('/api/v1/posts/batch-dispute-annotations')
        .send({ post_ids: [postIdWithAnnotation] })
        .expect(200)
      expect(boundary.body.annotations).toEqual([
        expect.objectContaining({ post_id: postIdWithAnnotation }),
      ])
      const empty = await request
        .post('/api/v1/posts/batch-dispute-annotations')
        .send({ post_ids: [] })
        .expect(200)
      expect(empty.body.annotations).toEqual([])
    } finally {
      restore()
    }
  })

  it('returns 422 when post_ids is not an array', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    await request
      .post('/api/v1/posts/batch-dispute-annotations')
      .set('Content-Type', 'application/json')
      .send({ post_ids: 'not-array' })
      .expect(422)
  })

  it('returns 422 when more than 50 post_ids are provided', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    const ids = Array.from({ length: 51 }, () => crypto.randomUUID())
    await request
      .post('/api/v1/posts/batch-dispute-annotations')
      .set('Content-Type', 'application/json')
      .send({ post_ids: ids })
      .expect(422)
  })

  it('returns annotations for matching post IDs', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    const response = await request
      .post('/api/v1/posts/batch-dispute-annotations')
      .set('Content-Type', 'application/json')
      .send({ post_ids: [postIdWithAnnotation, crypto.randomUUID()] })
      .expect(200)

    expect(Array.isArray(response.body.annotations)).toBe(true)
    const found = response.body.annotations.find(
      (a: { post_id: string }) => a.post_id === postIdWithAnnotation,
    )
    expect(found).toBeDefined()
  })

  it('leaves out a private post for everyone but its author', async () => {
    const { postId, reviewer } = await makeAnnotatedPostFixture(staffUser.id)
    await makeRelationParticipantPrivateForTest(postId)
    const readAnnotatedPostIds = async (viewer: PrivateUser) => {
      const request = createRequest()
      await request.authenticateAs(viewer)
      const response = await request
        .post('/api/v1/posts/batch-dispute-annotations')
        .send({ post_ids: [postIdWithAnnotation, postId] })
        .expect(200)
      return new Set(response.body.annotations.map((a: { post_id: string }) => a.post_id))
    }

    expect(await readAnnotatedPostIds(regularUser)).toEqual(new Set([postIdWithAnnotation]))
    expect(await readAnnotatedPostIds(reviewer)).toEqual(new Set([postIdWithAnnotation, postId]))
  })
})

import { makeAnnotatedPostFixture } from '@voucha/test-helpers/annotated-review'
import { makeRelationParticipantPrivateForTest } from '@voucha/test-helpers/relation-read-context'
import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import type { PrivateUser } from '@services/users/types'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
describe('GET /api/v1/posts/:postId/dispute-annotation', () => {
  let postIdNoAnnotation: string

  beforeAll(async () => {
    const creator = await createTestUser()
    postIdNoAnnotation = await insertTestPost({
      title: `No Annotation Post ${crypto.randomUUID().slice(0, 8)}`,
      slug: `no-annotation-post-${crypto.randomUUID().slice(0, 8)}`,
      createdById: creator.id,
      markdown: 'Regular post.',
    })
  })

  it('returns null annotation when none exists', async () => {
    const request = createRequest()
    const response = await request
      .get(`/api/v1/posts/${postIdNoAnnotation}/dispute-annotation`)
      .expect(200)
    expect(response.body.annotation).toBeNull()
    expect(response.headers['cache-control']).toBe('public')
    expect(response.headers.vary).toContain('Cookie')
    expect(response.headers.vary).toContain('Authorization')
  })

  it('answers a private post for its author only, and never caches that publicly', async () => {
    const staff = await createTestUser({ administrator: true })
    const { postId, reviewer } = await makeAnnotatedPostFixture(staff.id)
    await makeRelationParticipantPrivateForTest(postId)
    const url = `/api/v1/posts/${postId}/dispute-annotation`

    expect((await createRequest().get(url).expect(200)).body.annotation).toBeNull()
    const authorRequest = createRequest()
    await authorRequest.authenticateAs(reviewer)
    const response = await authorRequest.get(url).expect(200)
    expect(response.body.annotation).toMatchObject({ post_id: postId })
    expect(response.headers['cache-control']).toBe('private, no-store')
  })

  it('returns 422 for non-UUID postId', async () => {
    const request = createRequest()
    await request.get('/api/v1/posts/not-a-uuid/dispute-annotation').expect(422)
  })
})

describe('GET /api/v1/posts/:postId/disputes — staff only', () => {
  let staffUser: PrivateUser
  let regularUser: PrivateUser
  let annotatedPostId: string

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
    const fixture = await makeAnnotatedPostFixture(staffUser.id)
    annotatedPostId = fixture.postId
  })

  it('returns 403 for non-staff', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    await request.get(`/api/v1/posts/${annotatedPostId}/disputes`).expect(403)
  })

  it('returns disputes list for staff', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request.get(`/api/v1/posts/${annotatedPostId}/disputes`).expect(200)
    expect(Array.isArray(response.body.disputes)).toBe(true)
    expect(response.body.disputes.length).toBeGreaterThan(0)
    expect(response.body.disputes[0].post_id).toBe(annotatedPostId)
  })
})

describe('DELETE /api/v1/disputes/:id/annotation', () => {
  let staffUser: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
  })

  it('returns 403 for non-staff', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    await request
      .delete(`/api/v1/disputes/${crypto.randomUUID()}/annotation`)
      .set('Content-Type', 'application/json')
      .send({ annotation_id: crypto.randomUUID() })
      .expect(403)
  })

  it('returns 422 when annotation_id is missing', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    await request
      .delete(`/api/v1/disputes/${crypto.randomUUID()}/annotation`)
      .set('Content-Type', 'application/json')
      .send({})
      .expect(422)
  })

  it('returns 404 when annotation does not exist', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    await request
      .delete(`/api/v1/disputes/${crypto.randomUUID()}/annotation`)
      .set('Content-Type', 'application/json')
      .send({ annotation_id: crypto.randomUUID() })
      .expect(404)
  })

  it('removes an existing annotation', async () => {
    const fixture = await makeAnnotatedPostFixture(staffUser.id)
    const postId = fixture.postId

    const getRequest = createRequest()
    const getResponse = await getRequest
      .get(`/api/v1/posts/${postId}/dispute-annotation`)
      .expect(200)
    expect(getResponse.body.annotation).not.toBeNull()
    expect(getResponse.body.annotation.post_id).toBe(postId)
    const annotationId = getResponse.body.annotation.id

    const deleteRequest = createRequest()
    await deleteRequest.authenticateAs(staffUser)
    await deleteRequest
      .delete(`/api/v1/disputes/${fixture.dispute.id}/annotation`)
      .set('Content-Type', 'application/json')
      .send({ annotation_id: annotationId })
      .expect(204)

    const afterGet = await getRequest.get(`/api/v1/posts/${postId}/dispute-annotation`).expect(200)
    expect(afterGet.body.annotation).toBeNull()
  })
})

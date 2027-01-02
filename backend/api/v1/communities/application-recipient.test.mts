import { describe, expect, it } from 'vitest'
import { updateCommunity } from '@services/communities'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createRandomString, createTestUser, insertTestCommunity } from '@voucha/test-helpers'

describe('Private community application recipient', () => {
  it('refuses a message when another community takes the original slug', async () => {
    const owner = await createTestUser({ administrator: true })
    const options = { createdById: owner.id, visibility: 'private' } as const
    const original = await insertTestCommunity(options)
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    const path = `/api/v1/communities/${original.slug}`
    const preview = await request.get(path).expect(200)
    const recipient = `/api/v1/communities/${preview.body.application.id}`
    expect((await request.get(`${recipient}/application-questions`).expect(200)).body).toEqual({
      revision: expect.any(String),
      questions: [],
    })

    await updateCommunity(owner, original.id, { slug: `renamed-${createRandomString(12)}` })
    const replacement = await insertTestCommunity({ ...options, slug: original.slug })
    const reopened = await request.get(path).expect(200)
    expect(reopened.body.application.id).toBe(replacement.id)
    expect((await request.get(`${path}/application-questions`).expect(200)).body).toEqual({
      revision: expect.any(String),
      questions: [],
    })
    await request.post(`${path}/applications`).send({ answers: {} }).expect(422)
    const result = await request
      .post(`${path}/applications`)
      .send({
        community_id: preview.body.application.id,
        answers: {},
        message: 'For the original group',
      })
      .expect(409)
    expect(result.body.code).toBe('COMMUNITY_APPLICATION_RECIPIENT_CHANGED')
    for (const id of [original.id, replacement.id]) {
      const detail = await request.get(`/api/v1/communities/${id}`).expect(200)
      expect(detail.body.application.id).toBe(id)
    }
  })
})

import { describe, expect, it } from 'vitest'
import { updateCommunity } from '@services/communities'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createRandomString, createTestUser, insertTestCommunity } from '@voucha/test-helpers'

describe('Private community application recipient', () => {
  it('delivers a message to the original community after another takes its slug', async () => {
    const owner = await createTestUser({ administrator: true })
    const options = { createdById: owner.id, visibility: 'private' } as const
    const original = await insertTestCommunity(options)
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    const path = `/api/v1/communities/${original.slug}`
    const preview = await request.get(path).expect(200)
    const recipient = `/api/v1/communities/${preview.body.application.id}`
    await request.get(`${recipient}/application-questions`).expect(200, { questions: [] })

    await updateCommunity(owner, original.id, { slug: `renamed-${createRandomString(12)}` })
    const replacement = await insertTestCommunity({ ...options, slug: original.slug })
    const reopened = await request.get(path).expect(200)
    expect(reopened.body.application.id).toBe(replacement.id)
    const result = await request
      .post(`${recipient}/applications`)
      .send({ answers: {}, message: 'For the original group' })
      .expect(201)
    expect(result.body.community_application.community_id).toBe(original.id)
  })
})

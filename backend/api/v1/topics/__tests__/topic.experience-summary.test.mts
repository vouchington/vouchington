import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestExperience, insertTestTopic } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

describe('GET /api/v1/topics/:idOrSlug/experience-summary', () => {
  it('returns public outcomes for the topic slug and excludes pending reports', async () => {
    const user = await createTestUser()
    const slug = `experience-summary-${crypto.randomUUID()}`
    const topicId = await insertTestTopic({ name: slug, slug, createdById: user.id })
    await insertTestExperience({
      title: 'Approved report',
      slug: `${slug}-approved`,
      topicId,
      createdById: user.id,
      vertical: 'credit_card',
      result: 'approved',
    })
    await insertTestExperience({
      title: 'Pending report',
      slug: `${slug}-pending`,
      topicId,
      createdById: user.id,
      vertical: 'credit_card',
      result: 'pending',
    })

    const response = await createRequest()
      .get(`/api/v1/topics/${slug}/experience-summary`)
      .expect(200)

    expect(response.body).toEqual({
      experience_summary: { outcome_counts: { approved: 1 }, free_form_count: 0 },
    })
    expect(response.headers['cache-control']).toBe('public')
  })

  it('returns 404 for an unknown topic slug', async () => {
    await createRequest()
      .get(`/api/v1/topics/unknown-${crypto.randomUUID()}/experience-summary`)
      .expect(404)
  })
})

import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestExperience,
  insertTestPost,
  insertTestTopic,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { insertTestExperienceDetails } from '@voucha/test-helpers/entities/experiences'

describe('GET /api/v1/topics/:idOrSlug/experience-summary', () => {
  it('counts public structured and free-form reports and excludes pending outcomes', async () => {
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
    const report = await insertTestPost({
      title: 'Free-form report',
      slug: `${slug}-free-form`,
      createdById: user.id,
      markdown: 'The credit posted.',
      postType: 'experience',
      clearanceStatus: 'approved',
    })
    await insertTestExperienceDetails(report, null, {
      topic_ids: [topicId],
      outcome_text: 'Received the credit',
      application_date: '2026-06-01',
    })

    const response = await createRequest()
      .get(`/api/v1/topics/${slug}/experience-summary`)
      .expect(200)

    expect(response.body).toEqual({
      experience_summary: { outcome_counts: { approved: 1 }, free_form_count: 1 },
    })
    expect(response.headers['cache-control']).toBe('public')
  })

  it('returns 404 for an unknown topic slug', async () => {
    await createRequest()
      .get(`/api/v1/topics/unknown-${crypto.randomUUID()}/experience-summary`)
      .expect(404)
  })
})

import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  insertTestCard,
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
} from '@voucha/test-helpers'

describe('released native experience REST contract', () => {
  it('lets released native clients search for and decode a credit card experience', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const cardTopicId = await insertTestCard({ createdById: user.id })
    const id = await insertTestExperience({
      title: 'Sapphire Preferred decision',
      slug: `native-experience-${crypto.randomUUID()}`,
      createdById: user.id,
      topicId: cardTopicId,
      result: 'approved',
      creditScoreRange: '800-850',
    })
    const request = createRequest()
    request.setClientInfo({ 'x-voucha-client': 'swift', 'x-voucha-platform': 'ios' })
    const response = await request
      .get('/api/v1/posts')
      .query({
        post_types: 'data_point',
        data_point_topic: cardTopicId,
        data_point_result: 'approved',
        data_point_credit_score_range: '800-850',
        creator: user.id,
      })
      .expect(200)

    expect(response.body.results).toEqual([expect.objectContaining({ id })])
    expect(response.body.posts[id]).toMatchObject({
      post_type: 'data_point',
      data_point_vertical: 'credit_card',
      structured_data: { result: 'approved', vertical: 'credit_card', schema_version: 1 },
    })
    expect(response.headers['cache-control']).toBe('private, no-store')

    const canonical = await createRequest()
      .get('/api/v1/posts')
      .query({ post_types: 'experience', experience_topic: cardTopicId, creator: user.id })
      .expect(200)
    expect(canonical.body.posts[id]).toMatchObject({
      post_type: 'experience',
      experience_template_key: 'credit_card',
      structured_data: { result: 'approved', topic_ids: [cardTopicId] },
    })
    expect(canonical.body.posts[id].structured_data).not.toHaveProperty('schema_version')
    expect(canonical.body.posts[id]).not.toHaveProperty('experience_details')
  })

  it.each([
    ['swift', 'ios'],
    ['dotnet', 'windows'],
  ])('accepts a version-1 financial report from %s compose', async (client, platform) => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const topicId = await insertTestCard({ createdById: author.id })
    const request = createRequest()
    await request.authenticateAs(author)
    request.setClientInfo({ 'x-voucha-client': client, 'x-voucha-platform': platform })
    const structuredData = {
      vertical: 'credit_card',
      schema_version: 1,
      topic_ids: [topicId],
      result: 'approved',
      currency: 'usd',
      credit_score_range: '740-799',
      application_date: '2026-03-15',
      credit_limit: { amount: 125_000, currency: 'usd' },
    }
    const response = await request.post('/api/v1/posts').send({
      post_type: 'data_point',
      data_point_vertical: 'credit_card',
      title: 'Credit card application from native compose',
      markdown: 'Applied online and received a decision.',
      structured_data: structuredData,
    })
    expect({ status: response.status, body: response.body }).toMatchObject({ status: 201 })
    expect(response.body.post).toMatchObject({
      post_type: 'data_point',
      data_point_vertical: 'credit_card',
      structured_data: structuredData,
    })
  })
})

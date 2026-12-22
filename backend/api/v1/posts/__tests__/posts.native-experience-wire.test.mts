import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  insertTestCard,
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
} from '@voucha/test-helpers'

describe('native experience REST contract', () => {
  it('lets native clients search for and decode a credit card experience', async () => {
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
        post_types: 'experience',
        experience_topic: cardTopicId,
        experience_result: 'approved',
        experience_credit_score_range: '800-850',
        creator: user.id,
      })
      .expect(200)

    expect(response.body.results).toEqual([expect.objectContaining({ id })])
    expect(response.body.posts[id]).toMatchObject({
      post_type: 'experience',
      experience_template_key: 'credit_card',
      structured_data: { result: 'approved', topic_ids: [cardTopicId] },
    })
    expect(response.headers['cache-control']).toBe('public')

    const canonical = await createRequest()
      .get('/api/v1/posts')
      .query({ post_types: 'experience', experience_topic: cardTopicId, creator: user.id })
      .expect(200)
    expect(canonical.body.posts[id]).toMatchObject({
      post_type: 'experience',
      experience_template_key: 'credit_card',
      structured_data: { result: 'approved', topic_ids: [cardTopicId] },
    })
    expect(response.body.post_experience_facts[id].outcome).toBe('approved')
    expect(response.body.post_experience_facts).toEqual(canonical.body.post_experience_facts)
    expect(response.body.posts[id].structured_data).toEqual(
      canonical.body.posts[id].structured_data,
    )
    expect(canonical.body.posts[id].structured_data).not.toHaveProperty('schema_version')
    expect(canonical.body.posts[id]).not.toHaveProperty('experience_details')
  })

  it.each([
    ['swift', 'ios'],
    ['dotnet', 'windows'],
  ])(
    'accepts current structured data for an experience from %s compose',
    async (client, platform) => {
      const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
      const topicId = await insertTestCard({ createdById: author.id })
      const request = createRequest()
      await request.authenticateAs(author)
      request.setClientInfo({ 'x-voucha-client': client, 'x-voucha-platform': platform })
      const structuredData = {
        topic_ids: [topicId],
        result: 'approved',
        currency: 'usd',
        credit_score_range: '740-799',
        application_date: '2026-03-15',
        attempt: 'apply',
      }
      const response = await request.post('/api/v1/posts').send({
        post_type: 'experience',
        experience_template_key: 'credit_card',
        title: 'Credit card application from native compose',
        markdown: 'Applied online and received a decision.',
        structured_data: structuredData,
      })
      expect({ status: response.status, body: response.body }).toEqual({
        status: 201,
        body: expect.any(Object),
      })
      expect(response.body.post).toMatchObject({
        post_type: 'experience',
        experience_template_key: 'credit_card',
        structured_data: structuredData,
      })
    },
  )

  it.each([
    ['swift', 'ios'],
    ['dotnet', 'windows'],
  ])(
    'accepts version-1 structured data for an experience from %s compose',
    async (client, platform) => {
      const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
      const topicId = await insertTestCard({ createdById: author.id })
      const request = createRequest()
      await request.authenticateAs(author)
      request.setClientInfo({ 'x-voucha-client': client, 'x-voucha-platform': platform })
      const structuredData = {
        topic_ids: [topicId],
        result: 'approved',
        currency: 'usd',
        credit_score_range: '740-799',
        application_date: '2026-03-15',
        credit_limit: { amount: 125_000, currency: 'usd' },
      }
      const response = await request.post('/api/v1/posts').send({
        post_type: 'experience',
        experience_template_key: 'credit_card',
        title: 'Credit card application from native compose',
        markdown: 'Applied online and received a decision.',
        structured_data: { ...structuredData, schema_version: 1, vertical: 'credit_card' },
      })
      expect({ status: response.status, body: response.body }).toMatchObject({ status: 201 })
      expect(response.body.post).toMatchObject({
        post_type: 'experience',
        experience_template_key: 'credit_card',
        structured_data: structuredData,
      })
    },
  )
})

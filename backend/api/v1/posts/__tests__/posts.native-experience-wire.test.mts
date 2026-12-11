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
      structured_data: { result: 'approved' },
    })
    expect(response.headers['cache-control']).toBe('private, no-store')
  })
})

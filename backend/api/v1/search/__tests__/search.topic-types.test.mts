import { describe, expect, it } from 'vitest'
import { createRandomString, createTestUser, insertTestTopic } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

describe('GET /api/v1/search topic types', () => {
  // The dialog labels each topic by the type returned here.
  it.each(['card', 'referral_program', 'rewards_program'] as const)(
    'finds a %s among the topics, with its type',
    async topicType => {
      const viewer = await createTestUser()
      const word = `tpc${createRandomString(9).toLowerCase()}`
      const id = await insertTestTopic({
        name: `${word} example`,
        slug: word,
        createdById: viewer.id,
        topicType,
      })
      const request = createRequest()
      await request.authenticateAs(viewer)

      const { body } = await request.get('/api/v1/search').query({ q: word }).expect(200)

      expect(body.topics).toEqual([
        { id, name: `${word} example`, slug: word, topic_type: topicType },
      ])
    },
  )
})

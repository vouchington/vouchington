import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestTopic,
  makeRandomEmbedding,
  seedSearchEmbeddingCache,
} from '@voucha/test-helpers'

describe('GET /api/v1/topics signed-out semantic search', () => {
  it('searches the same words as text', async () => {
    const user = await createTestUser()
    const word = `semantic${crypto.randomUUID().slice(0, 8)}`
    // The topic has no embedding, so only a text search can find it.
    await seedSearchEmbeddingCache(word, makeRandomEmbedding())
    const topicId = await insertTestTopic({
      name: `Signed out ${word}`,
      slug: `signed-out-${word}`,
      createdById: user.id,
    })

    const response = await createRequest()
      .get('/api/v1/topics')
      .query({ semantic_search_query: word })
      .expect(200)
    expect(response.body.results.map((result: { id: string }) => result.id)).toEqual([topicId])
  })
})

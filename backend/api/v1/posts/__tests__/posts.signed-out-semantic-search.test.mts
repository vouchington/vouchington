import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestPost,
  makeRandomEmbedding,
  seedSearchEmbeddingCache,
} from '@voucha/test-helpers'

describe('GET /api/v1/posts signed-out semantic search', () => {
  it('searches the same words as text', async () => {
    const user = await createTestUser()
    const word = `semantic${crypto.randomUUID().slice(0, 8)}`
    // The post has no embedding, so only a text search can find it.
    await seedSearchEmbeddingCache(word, makeRandomEmbedding())
    const postId = await insertTestPost({
      title: `Signed out ${word}`,
      slug: `signed-out-${word}`,
      createdById: user.id,
      markdown: 'Body',
    })

    const response = await createRequest()
      .get('/api/v1/posts')
      .query({ semantic_search_query: word })
      .expect(200)
    expect(response.body.results.map((result: { id: string }) => result.id)).toEqual([postId])
  })
})

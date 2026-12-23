import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
// Register this package routes on the shared app singleton for route tests.
import '../index.mts'
import {
  createTestUser,
  insertTestPost,
  insertTestTopic,
  makeRandomEmbedding,
  seedSearchEmbeddingCache,
  setMarkdownPostVotesForTest,
} from '@voucha/test-helpers'

describe('markdown listings with a semantic query', () => {
  it('search the same words as text', async () => {
    const user = await createTestUser()
    const word = `semantic${crypto.randomUUID().slice(0, 8)}`
    // Neither entity has an embedding, so only a text search can find them.
    await seedSearchEmbeddingCache(word, makeRandomEmbedding())
    await insertTestTopic({
      name: `Topic ${word}`,
      slug: `topic-${word}`,
      createdById: user.id,
    })
    const postId = await insertTestPost({
      title: `Post ${word}`,
      slug: `post-${word}`,
      createdById: user.id,
      markdown: 'Body',
    })
    await setMarkdownPostVotesForTest({ postId, countUp: 1 })

    const request = createRequest()
    const topics = await request.get(`/md/topics?semantic_search_query=${word}`).expect(200)
    expect(topics.text).toContain(`Topic ${word}`)
    const posts = await request.get(`/md/posts?semantic_search_query=${word}`).expect(200)
    expect(posts.text).toContain(`Post ${word}`)
  })
})

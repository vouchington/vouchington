import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processGeminiEmbedding2SingleJob } from './gemini-embedding-2-single.mts'

// The write of the row enqueued the job, so a lagging replica would drop it as missing.
describe('single embedding jobs read their row from the primary', () => {
  it.each([
    ['gemini-embeddings.post', 'getPostByAny'],
    ['gemini-embeddings.topic', 'getTopicByAny'],
    ['gemini-embeddings.rss_feed_item', 'getRssFeedItemSourceState'],
  ])('%s', async (name, marker) => {
    const id = randomUUID()
    const job = { name, data: { id, rss_feed_item_id: id } } as Job<{
      id: string
      rss_feed_item_id: string
    }>
    const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, () =>
      processGeminiEmbedding2SingleJob(job),
    )
    expect(pools).toEqual(['write'])
  })
})

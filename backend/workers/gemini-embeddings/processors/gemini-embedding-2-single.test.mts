import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { describe, expect, it } from 'vitest'
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processGeminiEmbedding2SingleJob } from './gemini-embedding-2-single.mts'

describe('single embedding jobs read the replica and fail when the row is missing', () => {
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
      expect(processGeminiEmbedding2SingleJob(job)).rejects.toBeInstanceOf(ReplicaRowMissingError),
    )
    expect(pools).toEqual(['read'])
  })
})

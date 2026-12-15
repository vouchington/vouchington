import { describe, expect, it, vi } from 'vitest'
import type { EmbeddingScanCursor } from '@queues/gemini-embeddings-batch/types'
import { processBatchCreation, type BatchCreationDependencies } from '../utils.mts'

describe('processBatchCreation', () => {
  it('resumes after the last accepted chunk when the next chunk exceeds the byte limit', async () => {
    const sweepStartedAt = new Date().toISOString()
    const reEnqueue = vi.fn<(cursor?: EmbeddingScanCursor) => void>()
    await processBatchCreation(
      {
        jobType: 'crawl_chunks',
        isLeaseHeld: () => true,
        reEnqueue,
        streamPending: async function* (options) {
          try {
            yield {
              id: 'chunk-1',
              crawl_id: 'crawl',
              order_index: 0,
              content: 'a',
              content_sha256: Buffer.alloc(32, 1),
            }
            yield {
              id: 'chunk-2',
              crawl_id: 'crawl',
              order_index: 1,
              content: 'b'.repeat(1024),
              content_sha256: Buffer.alloc(32, 2),
            }
          } finally {
            options?.onComplete?.({
              hasMore: true,
              cursor: { sweepStartedAt, afterId: 'crawl', afterOrderIndex: 1 },
            })
          }
        },
      },
      {
        getBatchCreationLimits: async () => ({
          allowed: true as const,
          maxRecords: 10,
          maxSizeMB: 1 / 1024,
          minRecords: 1,
        }),
        createBatch: vi.fn<BatchCreationDependencies['createBatch']>(),
      },
    )
    expect(reEnqueue).toHaveBeenCalledExactlyOnceWith({
      sweepStartedAt,
      afterId: 'crawl',
      afterOrderIndex: 0,
    })
  })
})

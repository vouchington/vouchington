import { embeddingCopyFile } from '@voucha/test-helpers/embedding-copy-file'
import { lookupExistingEmbeddings } from '@services/embeddings/lookup'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { mintUuidv7 } from '@modules/utils/ids'
import { createTestTopic, makeRandomEmbedding } from '@voucha/test-helpers'
import {
  cleanupTestEmbeddingsBatches,
  getTestBatchEntities,
  getTestBatchSummary,
  insertTestEmbeddingsBatch,
} from '@voucha/test-helpers/entities/gemini-embeddings-batches'
import { getTopicEmbeddingData } from '@voucha/test-helpers/entities/topics/embeddings'
import { insertBatchTopicMembership } from '@voucha/test-helpers/gemini-batch-ingestion'
import { applyTopicBatchUpdates } from '../entities/topics.mts'
import {
  createWorkerResultEntity,
  insertWorkerResultMembership,
} from '@voucha/test-helpers/gemini-worker-results'
import { streamPendingImages } from '../entities/images.mts'
import { completeBatchIngestion, processBatch } from './poll.mts'
import { ingestBatchResults } from './ingestion.mts'

async function batch() {
  const id = mintUuidv7()
  const topic = await createTestTopic({ name: `Ingestion ${randomUUID()}` })
  onTestFinished(() => cleanupTestEmbeddingsBatches([id]))
  await insertTestEmbeddingsBatch({
    id,
    vertexState: 'JOB_STATE_SUCCEEDED',
    completedAt: null,
  })
  await insertBatchTopicMembership(id, topic.id)
  return { id, topicId: topic.id }
}

describe('durable batch ingestion', () => {
  it('retries committed chunks idempotently before completing and removing membership', async () => {
    const { id, topicId } = await batch()
    const content = (await getTopicEmbeddingData(topicId)) as {
      gemini_embedding_2_content_sha256: Buffer
    }
    const update = {
      entity_id: topicId,
      content_sha256: content.gemini_embedding_2_content_sha256,
      embedding: makeRandomEmbedding(),
      input_token_count: 17,
    }
    await expect(
      ingestBatchResults(
        id,
        async () => {
          await applyTopicBatchUpdates(await embeddingCopyFile('topics', [update]))
          throw new Error('synthetic interrupted later chunk')
        },
        false,
      ),
    ).rejects.toThrow('result ingestion failed')
    expect(await getTestBatchEntities(id)).toHaveLength(1)
    await ingestBatchResults(
      id,
      async () => {
        await applyTopicBatchUpdates(
          await embeddingCopyFile('topics', [
            { ...update, embedding: update.embedding.map(value => -value), input_token_count: 91 },
          ]),
        )
        await completeBatchIngestion(id)
      },
      true,
    )
    const cached = (await lookupExistingEmbeddings([update.content_sha256])).get(
      update.content_sha256.toString('hex'),
    )!
    expect(await getTopicEmbeddingData(topicId)).toMatchObject({
      gemini_embedding_2_input_sha256: update.content_sha256,
      gemini_embedding_2_input_token_count: 17,
      gemini_embedding_2_embedding: cached.embedding,
    })
    expect(await getTestBatchSummary(id)).toMatchObject({ status: 'completed' })
    expect(await getTestBatchEntities(id)).toEqual([])
  })

  it('retains membership after the final queue attempt and duplicate polling', async () => {
    const { id } = await batch()
    const fail = async () => {
      throw new Error('synthetic malformed result')
    }
    await expect(ingestBatchResults(id, fail, false)).rejects.toThrow('result ingestion failed')
    expect(await getTestBatchSummary(id)).toMatchObject({ status: 'in_progress' })
    expect(await getTestBatchEntities(id)).toHaveLength(1)
    await expect(ingestBatchResults(id, fail, true)).rejects.toThrow('result ingestion failed')
    expect(await getTestBatchSummary(id)).toMatchObject({ status: 'failed' })
    await processBatch(id)
    expect(await getTestBatchEntities(id)).toHaveLength(1)
  })

  it('skips recently failed images on replay and readmits expired failures', async () => {
    const recent = await createWorkerResultEntity('images')
    const expired = await createWorkerResultEntity('images')
    const id = mintUuidv7()
    const oldId = mintUuidv7()
    onTestFinished(() => cleanupTestEmbeddingsBatches([id, oldId]))
    const yesterday = new Date(Date.now() - 25 * 3600000)
    await insertTestEmbeddingsBatch({
      id,
      jobType: 'images',
      vertexState: 'JOB_STATE_SUCCEEDED',
      completedAt: null,
    })
    await insertTestEmbeddingsBatch({
      id: oldId,
      jobType: 'images',
      vertexState: 'JOB_STATE_FAILED',
      submittedAt: yesterday,
      failedAt: yesterday,
    })
    await insertWorkerResultMembership(id, recent)
    await insertWorkerResultMembership(oldId, expired)
    await expect(
      ingestBatchResults(
        id,
        async () => {
          throw new Error('missing output')
        },
        true,
      ),
    ).rejects.toThrow('result ingestion failed')
    const imageIds = [recent.id, expired.id]
    const pending: string[] = []
    for await (const row of streamPendingImages({
      imageIds,
      cursor: {
        sweepStartedAt: new Date(Date.now() + 60000).toISOString(),
        pendingImageIds: [recent.id],
      },
    }))
      pending.push(row.id)
    expect(pending).toEqual([expired.id])
  })

  it('does not overwrite completion when another final attempt fails', async () => {
    const { id } = await batch()
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const failing = ingestBatchResults(
      id,
      async () => {
        started.resolve()
        await resume.promise
        throw new Error('synthetic delayed failure')
      },
      true,
    )
    const rejected = failing.catch((err: unknown) => err)
    await started.promise
    try {
      await completeBatchIngestion(id)
    } finally {
      resume.resolve()
    }
    expect(await rejected).toMatchObject({ message: 'Vertex batch result ingestion failed' })
    expect(await getTestBatchSummary(id)).toMatchObject({ status: 'completed' })
    expect(await getTestBatchEntities(id)).toEqual([])
  })
})

import { randomUUID } from 'node:crypto'
import { Queue, Worker, type Job } from 'glide-mq'
import { describe, expect, it, onTestFinished } from 'vitest'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { createTestTopic } from '@voucha/test-helpers'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { insertBatchTopicMembership } from '@voucha/test-helpers/gemini-batch-ingestion'
import {
  cleanupTestEmbeddingsBatches,
  getTestBatchEntities,
  getTestBatchSummary,
  insertTestEmbeddingsBatch,
} from '@voucha/test-helpers/entities/gemini-embeddings-batches'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { BACKGROUND_CPU_HANDLERS } from '../processors/handlers.mts'

const connection = { connection: workerQueueConnection, prefix: workerQueuePrefix }

describe('Gemini terminal ingestion queue attempt budget', () => {
  it.each([403, 429, 503])(
    'consumes bounded attempts for result HTTP %s and retains membership for backoff on final failure',
    async status => {
      const topic = await createTestTopic({ name: `Queue retry ${randomUUID()}` })
      const id = topic.id
      const jobName = `projects/123456/locations/us/batchPredictionJobs/${id}`
      await insertTestEmbeddingsBatch({
        id,
        jobName,
        records: 1,
        batchData: {
          manifestGcsUri: `gs://synthetic-embeddings/${id}/manifest.csv`,
          outputGcsUri: `gs://synthetic-embeddings/${id}/output/`,
        },
      })
      await insertBatchTopicMembership(id, topic.id)
      const handler = BACKGROUND_CPU_HANDLERS.find(
        entry => entry.job.name === 'gemini-embeddings.poll_batch',
      )!
      const attempts = handler.job.options.attempts!
      const fixture = createVertexHttpFixture()
      fixture.agent
        .get('https://aiplatform.us.rep.googleapis.com')
        .intercept({ method: 'GET', path: `/v1/${jobName}` })
        .reply(200, { name: jobName, state: 'JOB_STATE_SUCCEEDED' })
        .times(attempts)
      const storage = fixture.agent.get('https://storage.googleapis.com')
      storage
        .intercept({ method: 'GET', path: /manifest.csv.*alt=media/ })
        .reply(status, {})
        .times(attempts)
      storage
        .intercept({ method: 'GET', path: /\/o\?/ })
        .reply(200, {
          items: [{ name: `${id}/output/predictions.jsonl`, generation: '1', size: '1' }],
        })
        .times(attempts)
      const name = `gemini_ingestion_${randomUUID()}`
      const queue = new Queue(name, connection)
      const resources = new AsyncDisposableStack()
      resources.defer(() => cleanupTestEmbeddingsBatches([id]))
      resources.defer(() => queue.close())
      resources.defer(() => queue.obliterate({ force: true }))
      // On error or timeout, drain the active handler and scheduler before restoring HTTP.
      let closing: Promise<void> | undefined
      const close = () => (closing ??= resources.disposeAsync())
      onTestFinished(close)
      try {
        resources.defer(fixture.activate())
        const pending: Promise<unknown>[] = []
        resources.defer(async () => {
          await Promise.allSettled(pending)
        })
        // Admit the ranked job before the worker's initial promotion tick. Promote only
        // persisted retries so we can keep the normal scheduler cadence and production backoff.
        const admission = queue.add(handler.job.name, { batch_id: id }, handler.job.options)
        pending.push(admission)
        const job = await admission
        if (!job) throw new Error('Expected admitted ingestion job')
        if (resources.disposed) throw new Error('Ingestion test ended during enqueue')
        const terminal = Promise.withResolvers<string>()
        const worker = new Worker(name, async (attempt: Job<unknown>) => handler.handle(attempt), {
          ...connection,
          blockTimeout: 100,
        })
        resources.defer(() => worker.close())
        worker.on('error', terminal.reject)
        const handleFailure = async (attempt: Job<unknown>) => {
          const state = await attempt.getState()
          if (state === 'failed') terminal.resolve(attempt.id)
          if (state === 'delayed' && !resources.disposed) await attempt.promote()
        }
        worker.on('failed', (attempt: Job<unknown> | undefined) => {
          if (attempt) pending.push(handleFailure(attempt).catch(terminal.reject))
        })
        expect(
          await waitForRealGlideEvent(terminal.promise, 'Gemini final ingestion attempt'),
        ).toBe(job.id)
        const stored = await queue.getJob(job.id)
        expect(await stored?.getState()).toBe('failed')
        expect(stored?.attemptsMade).toBe(attempts)
        expect(await getTestBatchSummary(id)).toMatchObject({ status: 'failed' })
        expect(await getTestBatchEntities(id)).toEqual([
          { entity_type: 'topics', entity_id: topic.id },
        ])
      } finally {
        await close()
      }
    },
  )
})

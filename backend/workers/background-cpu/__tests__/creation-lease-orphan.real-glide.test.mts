import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { beforeEach, describe, expect, it } from 'vitest'
import { embeddingCreationLeaseValkeyClient } from '@data-stores/valkey/clients'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { BACKGROUND_CPU_QUEUE_NAME } from '@queues/background-cpu/config'
import { requireBackgroundCpuJob } from '@queues/background-cpu/enqueues/registry'
import { creationJobOptions } from '@queues/gemini-embeddings-batch/enqueues'
import {
  GEMINI_BATCH_MAX_VALUES,
  geminiEmbeddingsBatchConfig,
} from '@services/embeddings/batch/config'
import { acquireEmbeddingCreationCooldown } from '@voucha/test-helpers/embedding-creation-cooldown'
import { acquireEmbeddingQuotaFixture } from '@voucha/test-helpers/embedding-creation-quota'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createOwnedEmbeddingQueue } from '@voucha/test-helpers/embedding-creation-events'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { createBackgroundCpuWorker } from '../workers/create-worker.mts'
import { BACKGROUND_CPU_HANDLERS } from '../processors/handlers.mts'

const LEASE_KEY = 'gemini-embeddings:creation:lease'
const emptyImageCursor = { sweepStartedAt: '1970-01-01T00:00:00.000Z' }
const imageDefinition = requireBackgroundCpuJob('gemini-embeddings.create_images')

describe('crashed embedding creation lease holder', () => {
  let fixture: Awaited<ReturnType<typeof acquireEmbeddingQuotaFixture>>
  let cooldown: Awaited<ReturnType<typeof acquireEmbeddingCreationCooldown>>
  // no-mistakes-timeout-reason: advisory lock serializes shared embedding creation quota fixture across forks
  beforeEach(async () => {
    fixture = await acquireEmbeddingQuotaFixture()
  }, 25_000)
  // no-mistakes-timeout-reason: advisory lock serializes shared embedding creation cooldown fixture across forks
  beforeEach(async ({ signal }) => {
    cooldown = await acquireEmbeddingCreationCooldown(signal)
    cooldown.beforeRelease(() => fixture.close())
  }, 25_000)
  it('retries the same creation job after a crashed lease holder expires', async () => {
    const connection = {
      connection: workerQueueConnection,
      prefix: `${workerQueuePrefix}-creation-orphan-${randomUUID()}`,
    }
    const owned = createOwnedEmbeddingQueue(
      fixture,
      'orphan',
      connection,
      BACKGROUND_CPU_QUEUE_NAME,
    )
    const restore = overrideDynamicConfigFieldsForTest(geminiEmbeddingsBatchConfig, {
      min_records_per_job: 1,
      max_requests_per_hour: GEMINI_BATCH_MAX_VALUES.max_requests_per_hour,
      max_inflight_jobs: GEMINI_BATCH_MAX_VALUES.max_inflight_jobs,
      max_job_size_gb: GEMINI_BATCH_MAX_VALUES.max_job_size_gb,
    })
    fixture.beforeRelease(async () => restore())
    let orphanHeld = false
    fixture.beforeRelease(async () => {
      // The child exited without release. Only its unexpired, unreplaced key can remain after
      // the owned worker has drained; never touch a lease after the explicit expiry below.
      if (orphanHeld && (await embeddingCreationLeaseValkeyClient.pttl(LEASE_KEY)) > 0)
        await embeddingCreationLeaseValkeyClient.pexpire(LEASE_KEY, 0)
    })
    try {
      const child = spawn(
        process.execPath,
        [
          new URL('../../../test-helpers/embedding-creation-orphan-child.mts', import.meta.url)
            .pathname,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      )
      let output = ''
      let errors = ''
      child.stdout?.on('data', (chunk: Buffer) => {
        output += chunk.toString()
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        errors += chunk.toString()
      })
      const [code] = await once(child, 'close')
      if (code !== 0) throw new Error(`Orphan lease child exited with ${code}: ${errors}`)
      expect(output).toContain('acquired')
      orphanHeld = true
      expect(await embeddingCreationLeaseValkeyClient.pttl(LEASE_KEY)).toBeGreaterThan(0)
      const worker = await owned.createWorker(() =>
        createBackgroundCpuWorker({
          handlers: BACKGROUND_CPU_HANDLERS,
          domains: ['gemini-embeddings'],
          prefix: connection.prefix,
          concurrency: 1,
          // A blocked read is only woken by its timeout here, so each queue transition waited ~1s.
          blockTimeout: 100,
          promotionInterval: 50,
        }),
      )
      await Promise.all([owned.ready(), worker.waitUntilReady()])

      const job = await owned.add(
        imageDefinition.name,
        { cursor: emptyImageCursor },
        {
          ...imageDefinition.options,
          ...creationJobOptions(randomUUID()),
        },
      )
      if (!job) throw new Error('Expected image creation job')
      await waitForRealGlideEvent(
        owned.waitFor(job.id, 'delay-changed'),
        'orphan lease contention deferral',
      )
      const delayed = await owned.queue.getJob(job.id)
      expect(delayed?.data).toEqual({ cursor: emptyImageCursor })
      expect(delayed?.opts.deduplication).toEqual(job.opts.deduplication)
      expect(await delayed?.getState()).toBe('delayed')
      const expired = await embeddingCreationLeaseValkeyClient.pexpire(LEASE_KEY, 0)
      orphanHeld = false
      expect(expired).toBe(true)
      const completed = waitForRealGlideEvent(
        owned.waitFor(job.id, 'completed'),
        'orphan lease retry completion',
      )
      await owned.promote(job)
      await completed
      expect((await owned.queue.getJob(job.id))?.data).toEqual({ cursor: emptyImageCursor })
    } finally {
      await cooldown.close()
    }
  })
})

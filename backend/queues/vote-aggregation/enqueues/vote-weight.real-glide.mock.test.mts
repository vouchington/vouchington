import { randomUUID } from 'node:crypto'
import { Worker } from 'glide-mq'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import {
  workerQueueConnection,
  workerQueuePrefix,
} from '../../../data-stores/valkey-core/glide-mq-client.mts'
import { onGracefulShutdown } from '../../../data-stores/valkey-core/shutdown.mts'
import { BACKGROUND_QUEUE_NAME } from '../../background/config.mts'
import { background } from '../../background/queues.mts'
import {
  enqueueRecalculateUserVoteWeight,
  enqueueRecalculateVoteWeightEvents,
  enqueueVoteWeightDirtyMarkers,
} from './vote-weight.mts'

// This project isolates each file in a fork. Set the private prefix before the
// production queue and its reactivation code read their shared configuration.
const isolatedPrefix = vi.hoisted(() => {
  const url = new URL(process.env.VALKEY_WORKER_QUEUE_URL ?? process.env.VALKEY_URL!)
  url.pathname = `/${BigInt(`0x${crypto.randomUUID().replaceAll('-', '')}`)}`
  vi.stubEnv('VALKEY_WORKER_QUEUE_URL', url.toString())
  return `voucha_qdb_${url.pathname.slice(1)}`
})
vi.mock<typeof import('glide-mq')>(import('glide-mq'), importOriginal => importOriginal())

let worker: Worker

function singleJob(input: unknown): { id: string } {
  const job = Array.isArray(input) ? (input.length === 1 ? input[0] : null) : input
  if (!job || typeof job !== 'object' || typeof job.id !== 'string')
    throw new Error('Expected exactly one native vote-weight job')
  return job
}

async function runIsolatedReplay(enqueue: () => Promise<unknown>) {
  const first = await enqueueAndComplete(enqueue)
  const firstState = await (await background.getJob(first.id))?.getState()
  const replay = await enqueueAndComplete(enqueue)
  const persisted = await background.getJob(replay.id)
  return {
    firstId: first.id,
    replayId: replay.id,
    firstState,
    replayState: await persisted?.getState(),
    replayData: persisted?.data,
  }
}

async function enqueueAndComplete(enqueue: () => Promise<unknown>) {
  const completed = Promise.withResolvers<void>()
  const seen = new Set<string>()
  let expectedId: string | undefined
  const onCompleted = (job: { id: string }) => {
    seen.add(job.id)
    if (job.id === expectedId) completed.resolve()
  }
  const onFailed = (_job: unknown, error: Error) => completed.reject(error)
  worker.on('completed', onCompleted)
  worker.on('failed', onFailed)
  worker.on('error', completed.reject)
  try {
    const job = singleJob(await enqueue())
    expectedId = job.id
    if (seen.has(job.id)) completed.resolve()
    await waitForRealGlideEvent(completed.promise, `Vote-weight job ${job.id} completion`)
    return job
  } finally {
    worker.off('completed', onCompleted)
    worker.off('failed', onFailed)
    worker.off('error', completed.reject)
  }
}

describe('vote-weight event replay through isolated real GlideMQ', () => {
  beforeAll(async () => {
    if (workerQueuePrefix !== isolatedPrefix)
      throw new Error('Vote-weight replay requires an isolated queue prefix')
    worker = new Worker(BACKGROUND_QUEUE_NAME, async () => undefined, {
      connection: workerQueueConnection,
      prefix: workerQueuePrefix,
      blockTimeout: 100,
      // Poll fixture priority work promptly; production scheduling defaults remain unchanged.
      promotionInterval: 100,
    })

    const cleanup = async () => {
      try {
        await worker.close()
      } finally {
        try {
          await background.obliterate({ force: true })
        } finally {
          await onGracefulShutdown()
        }
      }
    }

    try {
      await worker.waitUntilReady()
      return cleanup
    } catch (err) {
      await cleanup()
      throw err
    }
  })

  it('reactivates a retained completed event when an overlap reads it again', async () => {
    const userId = (await createTestUser()).id
    const jobId = `voteWeight__${userId}__membershipExpired__${randomUUID()}`
    const result = await runIsolatedReplay(() =>
      enqueueRecalculateVoteWeightEvents([{ userId, jobId }]),
    )
    expect(result.firstId).toBe(jobId)
    expect(result.replayId).toBe(result.firstId)
    expect([result.firstState, result.replayState]).toEqual(['completed', 'completed'])
  })

  it('reactivates the stable force id for a later administrator recalculation', async () => {
    const userId = (await createTestUser()).id
    const result = await runIsolatedReplay(() => enqueueRecalculateUserVoteWeight(userId, true))
    expect(result.firstId).toBe(`voteWeight__${userId}__force`)
    expect(result.replayId).toBe(result.firstId)
    expect([result.firstState, result.replayState]).toEqual(['completed', 'completed'])
    expect(result.replayData).toMatchObject({ userId, forceRecalculate: true })
  })

  it('reactivates a finished dispatcher continuation with the same stable id', async () => {
    const afterId = `ffffffff-ffff-4fff-8fff-${randomUUID().slice(24)}`
    const result = await runIsolatedReplay(() => enqueueVoteWeightDirtyMarkers({ afterId }))
    expect(result.firstId).toMatch(/^voteWeightDispatch__dirty__/)
    expect(result.replayId).toBe(result.firstId)
    expect([result.firstState, result.replayState]).toEqual(['completed', 'completed'])
  })
})

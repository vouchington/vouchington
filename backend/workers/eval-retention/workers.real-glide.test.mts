import {
  closeAndUnregisterGlideMQInstance,
  workerQueueCommandClient,
  workerQueuePrefix,
} from '@data-stores/valkey-glide-mq'
import { QUEUE_NAME } from '@queues/eval-retention/config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { waitForRealGlideEvent } from '../../test-helpers/real-glide-terminal-deadline.mts'
import { createEvalRetentionWorker } from './workers.mts'

describe('eval retention queue', () => {
  it('sets the shared queue limit before activating a worker', async () => {
    const worker = await createEvalRetentionWorker()
    onTestFinished(async () => {
      // Interrupt the blocking read. The registry helper's second close is a no-op.
      await worker.close(true)
      await closeAndUnregisterGlideMQInstance(worker)
    })
    await waitForRealGlideEvent(worker.waitUntilReady(), 'eval retention worker startup')
    const key = `${workerQueuePrefix ?? 'glide'}:{${QUEUE_NAME}}:meta`
    expect(await workerQueueCommandClient.hget(key, 'globalConcurrency')).toBe('1')
  })
})

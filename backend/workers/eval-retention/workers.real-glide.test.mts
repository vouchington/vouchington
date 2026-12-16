import { Worker, type Job } from 'glide-mq'
import { realGlideConnection } from '../../test-helpers/real-glide-connection.mts'
import { randomUUID } from 'node:crypto'
import { getMinUuidv7ForDate } from '@modules/utils'
import { evalConfig } from '@services/evals/config'
import { createClassifierFixtureData } from '../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import { insertEvalSetAtId, removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { overrideDynamicConfigFieldsForTest } from '../../test-helpers/dynamic-config.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { createExactRetentionWindow } from '../../test-helpers/retention-window.mts'
import {
  closeAndUnregisterGlideMQInstance,
  createQueue,
  workerQueueCommandClient,
  workerQueuePrefix,
} from '@data-stores/valkey-glide-mq'
import {
  QUEUE_NAME,
  RETIRE_EVAL_RUNS_JOB,
  type EvalRetentionData,
} from '@queues/eval-retention/config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { waitForRealGlideEvent } from '../../test-helpers/real-glide-terminal-deadline.mts'
import { createEvalRetentionWorker, processEvalRetentionSweep } from './workers.mts'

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

  it('serializes competing sweeps and resumes the yielded job on another worker', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { retirement_set_page_size: 1 }))
    const actor = await createTestUser()
    const { classifierId } = await createClassifierFixtureData()
    const { aged, now } = createExactRetentionWindow(0, 2)
    const after = getMinUuidv7ForDate(aged)
    const before = getMinUuidv7ForDate(now)
    const setId = getMinUuidv7ForDate(new Date(aged.getTime() + 1))
    await insertEvalSetAtId(setId, classifierId, actor.id)
    onTestFinished(async () => {
      await removeEvalSet(setId)
    })

    const name = `${QUEUE_NAME}-${randomUUID()}`
    const queue = createQueue<EvalRetentionData>(name, { priorityKind: 'none' })
    onTestFinished(async () => {
      try {
        await queue.obliterate({ force: true })
      } finally {
        await closeAndUnregisterGlideMQInstance(queue)
      }
    })
    await queue.setGlobalConcurrency(1)
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const finished = Promise.withResolvers<void>()
    const deliveries: { worker: number; id: string; data: EvalRetentionData }[] = []
    const completed = new Set<string>()
    let active = 0
    let peak = 0
    class ObservedWorker extends Worker<EvalRetentionData> {
      readonly firstPoll = Promise.withResolvers<void>()

      protected override async pollOnce() {
        await super.pollOnce()
        this.firstPoll.resolve()
      }
    }
    function start(worker: number) {
      const instance = new ObservedWorker(
        name,
        async (job: Job<EvalRetentionData>) => {
          peak = Math.max(peak, ++active)
          deliveries.push({ worker, id: job.id, data: { ...job.data } })
          try {
            if (worker === 1) {
              started.resolve()
              await waitForRealGlideEvent(release.promise, 'first sweep release')
            }
            return await processEvalRetentionSweep(job)
          } finally {
            active--
          }
        },
        { ...realGlideConnection, concurrency: 1, blockTimeout: 100, promotionInterval: 50 },
      )
      instance.on('failed', (_, error) => finished.reject(error))
      onTestFinished(async () => {
        await instance.close(true)
      })
      instance.on('completed', job => {
        completed.add(job.id)
        if (completed.size === 2) finished.resolve()
      })
      return instance
    }
    const first = start(1)
    const sweep = await queue.add(RETIRE_EVAL_RUNS_JOB, { after, before })
    try {
      await waitForRealGlideEvent(started.promise, 'first sweep activation')
      await first.pause(true)
      // The competing job has an empty range. Only the initial sweep needs to yield.
      const other = await queue.add(RETIRE_EVAL_RUNS_JOB, { after: setId, before })
      const second = start(2)
      await waitForRealGlideEvent(second.waitUntilReady(), 'second worker startup')
      // Startup alone does not guarantee the second worker has checked the global limit.
      await waitForRealGlideEvent(second.firstPoll.promise, 'competing retirement poll')
      expect(peak).toBe(1)
      expect(await other!.getState()).toBe('waiting')
    } finally {
      release.resolve()
    }
    await waitForRealGlideEvent(finished.promise, 'both retirement jobs')
    expect(peak).toBe(1)
    expect(deliveries.filter(entry => entry.id === sweep!.id)).toEqual([
      { worker: 1, id: sweep!.id, data: { after, before } },
      { worker: 2, id: sweep!.id, data: { after: setId, before } },
    ])
  })
})

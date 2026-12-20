import { Worker, type Job } from 'glide-mq'
import { realGlideConnection } from '../../../test-helpers/real-glide-connection.mts'
import { randomUUID } from 'node:crypto'
import { getMinUuidv7ForDate } from '@modules/utils'
import { evalConfig } from '@services/evals/config'
import { createClassifierFixtureData } from '../../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import {
  insertEvalSetAtId,
  removeEvalSet,
} from '../../../test-helpers/data-stores/psql/eval-runs.mts'
import { overrideDynamicConfigFieldsForTest } from '../../../test-helpers/dynamic-config.mts'
import { createTestUser } from '../../../test-helpers/entities/users.mts'
import { createExactRetentionWindow } from '../../../test-helpers/retention-window.mts'
import { closeAndUnregisterGlideMQInstance, createQueue } from '@data-stores/valkey-glide-mq'
import { getBackgroundOrderingConcurrency } from '@queues/background/config'
import {
  EVAL_EXPIRY_JOB,
  EVAL_RETENTION_JOB,
  type EvalRetentionData,
} from '@queues/background/enqueues/evals-jobs'
import { describe, expect, it, onTestFinished } from 'vitest'
import { waitForRealGlideEvent } from '../../../test-helpers/real-glide-terminal-deadline.mts'
import { processEvalRetentionSweep } from '../processors/eval-retention.mts'

describe('eval retention lane', () => {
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

    const name = `retention-${randomUUID()}`
    const queue = createQueue<EvalRetentionData>(name, {
      priorityKind: 'ranked',
      orderingConcurrency: getBackgroundOrderingConcurrency,
    })
    onTestFinished(async () => {
      try {
        await queue.obliterate({ force: true })
      } finally {
        await closeAndUnregisterGlideMQInstance(queue)
      }
    })
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const finished = Promise.withResolvers<void>()
    let deliveries: { worker: number; id: string; data: EvalRetentionData }[] = []
    const completed = new Set<string>()
    let active = 0
    let peak = 0
    const expiry = Promise.withResolvers<void>()
    function start(worker: number) {
      const instance = new Worker<EvalRetentionData>(
        name,
        async (job: Job<EvalRetentionData>) => {
          if (job.name === EVAL_EXPIRY_JOB.name) return
          peak = Math.max(peak, ++active)
          deliveries = [...deliveries, { worker, id: job.id, data: { ...job.data } }]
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
        if (job.name === EVAL_EXPIRY_JOB.name) return expiry.resolve()
        completed.add(job.id)
        if (completed.size === 2) finished.resolve()
      })
      return instance
    }
    const first = start(1)
    const sweep = await queue.add(
      EVAL_RETENTION_JOB.name,
      { after, before },
      EVAL_RETENTION_JOB.options,
    )
    try {
      await waitForRealGlideEvent(started.promise, 'first sweep activation')
      await first.pause(true)
      // The competing job has an empty range. Only the initial sweep needs to yield.
      const other = await queue.add(
        EVAL_RETENTION_JOB.name,
        { after: setId, before },
        EVAL_RETENTION_JOB.options,
      )
      const second = start(2)
      await waitForRealGlideEvent(second.waitUntilReady(), 'second worker startup')
      // A different lane must finish while the second sweep is still blocked.
      await queue.add(EVAL_EXPIRY_JOB.name, {}, EVAL_EXPIRY_JOB.options)
      await waitForRealGlideEvent(expiry.promise, 'independent eval expiry delivery')
      expect(peak).toBe(1)
      expect(deliveries.some(entry => entry.id === other!.id)).toBe(false)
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

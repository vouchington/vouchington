import { describe, expect, it } from 'vitest'
import { allWorkerQueueNames } from './worker-queue-policy.mts'
import workerQueueReasons from './worker-queue-reasons.json' with { type: 'json' }

describe('worker queue reasons', () => {
  it('records why every policy queue exists', () => {
    expect(Object.keys(workerQueueReasons).toSorted()).toEqual(allWorkerQueueNames().toSorted())
    expect(Object.values(workerQueueReasons).filter(reason => reason.trim() === '')).toEqual([])
  })
})

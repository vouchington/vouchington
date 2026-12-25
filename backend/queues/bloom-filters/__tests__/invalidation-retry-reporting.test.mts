import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  invalidateThenRebuildBloom,
  retryPendingBloomInvalidationsNow,
} from '@data-stores/valkey/bloom-invalidation-retry'
import { sentryCaptureExceptionMock as captureException } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import { enqueueCoveringBookmarkBloomBackfill } from '../enqueues.mts'
import { bloomFilters } from '../queues.mts'

function ownTask() {
  const userId = randomUUID()
  return {
    readyKey: `bloom-filter:test-${userId}:ready`,
    makeUnready: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
    enqueueCoveringRebuild: () => enqueueCoveringBookmarkBloomBackfill({ userId }),
    // Stands in for onError, so each captured exception is one report.
    onError: (err: Error) => captureException(err),
  }
}

function reportsOf(error: Error): number {
  return captureException.mock.calls.filter(([reported]) => {
    return reported === error || (reported as Error).cause === error
  }).length
}

describe('Bloom invalidation retry reporting', () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    await retryPendingBloomInvalidationsNow()
  })

  it('reports a queue outage once per pending key, and again after a recovery', async () => {
    const task = ownTask()
    const outage = new Error(`queue down ${randomUUID()}`)
    const add = vi.spyOn(bloomFilters, 'add').mockRejectedValue(outage)

    await invalidateThenRebuildBloom(task)
    await retryPendingBloomInvalidationsNow()
    await retryPendingBloomInvalidationsNow()
    // Another failed add while the key is pending.
    await invalidateThenRebuildBloom(task)

    expect(add.mock.calls.length).toBeGreaterThanOrEqual(4)
    expect(reportsOf(outage)).toBe(1)

    add.mockRestore()
    await retryPendingBloomInvalidationsNow()
    vi.spyOn(bloomFilters, 'add').mockRejectedValue(outage)
    await invalidateThenRebuildBloom(task)

    expect(reportsOf(outage)).toBe(2)
  })

  it('reports the queue outage of a key whose invalidation failed first', async () => {
    const task = ownTask()
    const unreachable = new Error(`Valkey unreachable ${randomUUID()}`)
    const outage = new Error(`queue down ${randomUUID()}`)
    task.makeUnready.mockRejectedValueOnce(unreachable)
    vi.spyOn(bloomFilters, 'add').mockRejectedValue(outage)

    await invalidateThenRebuildBloom(task)
    await retryPendingBloomInvalidationsNow()
    await retryPendingBloomInvalidationsNow()

    expect(reportsOf(unreachable)).toBe(1)
    expect(reportsOf(outage)).toBe(1)
  })
})

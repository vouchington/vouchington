import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  invalidateThenRebuildBloom,
  retryPendingBloomInvalidationsNow,
} from './bloom-invalidation-retry.mts'

const MAX_DELAY_MS = 30_000

function ownTask() {
  const makeUnready = vi.fn<() => Promise<boolean>>().mockResolvedValue(true)
  const enqueue = vi.fn<() => Promise<unknown>>().mockResolvedValue(undefined)
  const onError = vi.fn<(err: Error) => void>()
  const task = {
    readyKey: `bloom-filter:test-${randomUUID()}:ready`,
    makeUnready,
    enqueueCoveringRebuild: enqueue,
    onError,
  }
  return { task, makeUnready, enqueue, onError }
}

describe('Bloom invalidation retry', () => {
  beforeEach(async () => {
    await retryPendingBloomInvalidationsNow()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(async () => {
    await retryPendingBloomInvalidationsNow()
    vi.useRealTimers()
  })

  it('keeps one retry for repeated failures on a key and reports the first', async () => {
    const { task, makeUnready, enqueue, onError } = ownTask()
    makeUnready.mockRejectedValue(new Error('unreachable'))
    for (let failure = 0; failure < 3; failure++) await invalidateThenRebuildBloom(task)
    expect(vi.getTimerCount()).toBe(1)
    expect(onError).toHaveBeenCalledOnce()

    makeUnready.mockClear().mockResolvedValue(true)
    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)

    expect(makeUnready).toHaveBeenCalledOnce()
    expect(enqueue).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('tries one key at a time while Valkey is down, however many are pending', async () => {
    const owned = [ownTask(), ownTask(), ownTask()]
    for (const { task, makeUnready } of owned) {
      makeUnready.mockRejectedValue(new Error('unreachable'))
      await invalidateThenRebuildBloom(task)
      makeUnready.mockClear()
    }
    const attempts = () =>
      owned.reduce((sum, { makeUnready }) => sum + makeUnready.mock.calls.length, 0)

    for (let pass = 1; pass <= 8; pass++) {
      await vi.advanceTimersToNextTimerAsync()
      expect(attempts()).toBe(pass)
    }
    // The delay has stopped growing: one more pass is due within the cap.
    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)
    expect(attempts()).toBeGreaterThan(8)

    for (const { makeUnready } of owned) makeUnready.mockResolvedValue(true)
    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)
    for (const { enqueue } of owned) expect(enqueue).toHaveBeenCalledOnce()
  })

  it('retries a failed enqueue without invalidating again', async () => {
    const { task, makeUnready, enqueue, onError } = ownTask()
    enqueue.mockRejectedValueOnce(new Error('queue down'))
    await invalidateThenRebuildBloom(task)

    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)

    expect(makeUnready).toHaveBeenCalledOnce()
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('invalidates again for a failure that arrives while the rebuild is being queued', async () => {
    const { task, makeUnready, enqueue } = ownTask()
    makeUnready.mockRejectedValueOnce(new Error('unreachable'))
    await invalidateThenRebuildBloom(task)
    enqueue.mockImplementationOnce(async () => {
      makeUnready.mockRejectedValueOnce(new Error('unreachable again'))
      await invalidateThenRebuildBloom(task)
    })

    await retryPendingBloomInvalidationsNow()
    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)

    // Two failed adds, and one successful retry for each.
    expect(makeUnready).toHaveBeenCalledTimes(4)
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts the next outage at the shortest delay', async () => {
    for (let pass = 0; pass < 6; pass++) await retryPendingBloomInvalidationsNow()
    const { task, makeUnready } = ownTask()
    makeUnready.mockRejectedValueOnce(new Error('unreachable'))
    await invalidateThenRebuildBloom(task)

    await vi.advanceTimersByTimeAsync(1_000)

    expect(makeUnready).toHaveBeenCalledTimes(2)
  })

  it('queues nothing when the first invalidation finds no filter to rebuild', async () => {
    const { task, makeUnready, enqueue } = ownTask()
    makeUnready.mockResolvedValue(false)
    await invalidateThenRebuildBloom(task)

    expect(enqueue).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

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
  function recover() {
    makeUnready.mockReset().mockResolvedValue(true)
    enqueue.mockReset().mockResolvedValue(undefined)
  }
  return { recover, task, makeUnready, enqueue, onError }
}

describe('Bloom invalidation retry', () => {
  let owned: ReturnType<typeof ownTask>[]
  function singleTask() {
    const entry = ownTask()
    owned = [entry]
    return entry
  }

  // Advancing the shared fake clock can leave unrelated timers pending. Every
  // Bloom retry is due within the cap, so watch the owned callbacks for a full
  // extra window after checking the original deadline.
  async function expectNoMoreRetries() {
    const calls = () =>
      owned.map(({ makeUnready, enqueue, onError }) => [
        makeUnready.mock.calls.length,
        enqueue.mock.calls.length,
        onError.mock.calls.length,
      ])
    const before = calls()
    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)
    expect(calls()).toEqual(before)
  }

  beforeEach(async () => {
    owned = []
    await retryPendingBloomInvalidationsNow()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(async () => {
    // A failed assertion can interrupt an outage before the test restores its tasks.
    for (const { recover } of owned) recover()
    try {
      await retryPendingBloomInvalidationsNow()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps one retry for repeated failures on a key and reports the first', async () => {
    const { task, makeUnready, enqueue, onError } = singleTask()
    makeUnready.mockRejectedValue(new Error('unreachable'))
    const initialTimers = vi.getTimerCount()
    for (let failure = 0; failure < 3; failure++) await invalidateThenRebuildBloom(task)
    expect(vi.getTimerCount()).toBe(initialTimers + 1)
    expect(onError).toHaveBeenCalledOnce()

    makeUnready.mockClear().mockResolvedValue(true)
    // Another timeout can be armed while this retry recovers.
    const unrelated = setTimeout(() => {}, MAX_DELAY_MS * 3)
    try {
      await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)
      expect(makeUnready).toHaveBeenCalledOnce()
      expect(enqueue).toHaveBeenCalledOnce()
      await expectNoMoreRetries()
    } finally {
      clearTimeout(unrelated)
    }
  })

  it('tries one key at a time while Valkey is down, however many are pending', async () => {
    // Fix jitter at the lower bound so unrelated timers cannot consume a retry step.
    using jitter = vi.spyOn(Math, 'random').mockReturnValue(0)
    owned = [ownTask(), ownTask(), ownTask()]
    for (const { task, makeUnready } of owned) {
      makeUnready.mockRejectedValue(new Error('unreachable'))
      await invalidateThenRebuildBloom(task)
      makeUnready.mockClear()
    }
    const attempts = () =>
      owned.reduce((sum, { makeUnready }) => sum + makeUnready.mock.calls.length, 0)

    for (let pass = 1; pass <= 8; pass++) {
      if (pass === 8) jitter.mockReturnValue(1 - Number.EPSILON)
      const delay = Math.min(1_000 * 2 ** (pass - 1), MAX_DELAY_MS) / 2
      await vi.advanceTimersByTimeAsync(delay)
      expect(attempts()).toBe(pass)
    }
    // Even at maximum jitter, the next pass is due within the cap.
    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)
    expect(attempts()).toBeGreaterThan(8)

    for (const { makeUnready } of owned) makeUnready.mockResolvedValue(true)
    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)
    for (const { enqueue } of owned) expect(enqueue).toHaveBeenCalledOnce()
  })

  it('retries a failed enqueue without invalidating again', async () => {
    const { task, makeUnready, enqueue, onError } = singleTask()
    enqueue.mockRejectedValueOnce(new Error('queue down'))
    await invalidateThenRebuildBloom(task)

    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS)

    expect(makeUnready).toHaveBeenCalledOnce()
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenCalledOnce()
    await expectNoMoreRetries()
  })

  it('invalidates again for a failure that arrives while the rebuild is being queued', async () => {
    const { task, makeUnready, enqueue } = singleTask()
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
    await expectNoMoreRetries()
  })

  it('starts the next outage at the shortest delay', async () => {
    for (let pass = 0; pass < 6; pass++) await retryPendingBloomInvalidationsNow()
    const { task, makeUnready } = singleTask()
    makeUnready.mockRejectedValueOnce(new Error('unreachable'))
    await invalidateThenRebuildBloom(task)

    await vi.advanceTimersByTimeAsync(1_000)

    expect(makeUnready).toHaveBeenCalledTimes(2)
  })

  it('queues nothing when the first invalidation finds no filter to rebuild', async () => {
    const { task, makeUnready, enqueue } = singleTask()
    makeUnready.mockResolvedValue(false)
    await invalidateThenRebuildBloom(task)

    expect(enqueue).not.toHaveBeenCalled()
    await expectNoMoreRetries()
  })
})

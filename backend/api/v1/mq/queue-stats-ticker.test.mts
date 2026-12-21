import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createQueueStatsTicker } from './queue-stats-ticker-helpers.mts'

describe('queue stats ticker', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads once per tick across subscribers and stops when the last one leaves', async () => {
    vi.useFakeTimers()
    const load = vi.fn<() => Promise<string>>(async () => 'stats')
    const subscribe = createQueueStatsTicker(load, vi.fn<(err: Error) => void>())
    const first = new PassThrough()
    const second = new PassThrough()
    const leaveFirst = subscribe(first)
    const leaveSecond = subscribe(second)

    await vi.advanceTimersByTimeAsync(2000)
    expect(load).toHaveBeenCalledTimes(1)
    expect(first.read().toString()).toBe('stats')
    expect(second.read().toString()).toBe('stats')

    leaveFirst()
    await vi.advanceTimersByTimeAsync(2000)
    expect(first.read()).toBeNull()
    expect(second.read().toString()).toBe('stats')
    leaveSecond()
    await vi.advanceTimersByTimeAsync(4000)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('reports a failed read and delivers the next snapshot to the same subscriber', async () => {
    vi.useFakeTimers()
    const error = new Error('Queue unavailable')
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(error)
      .mockResolvedValue('recovered')
    const report = vi.fn<(err: Error) => void>()
    const stream = new PassThrough()
    const unsubscribe = createQueueStatsTicker(load, report)(stream)
    await vi.advanceTimersByTimeAsync(2000)
    expect(report).toHaveBeenCalledWith(error)
    expect(stream.read()).toBeNull()
    await vi.advanceTimersByTimeAsync(2000)
    expect(stream.read().toString()).toBe('recovered')
    unsubscribe()
  })

  it('skips overlapping reads and drops a pending result for a disconnected stream', async () => {
    vi.useFakeTimers()
    const pending = Promise.withResolvers<string>()
    const load = vi.fn<() => Promise<string>>(() => pending.promise)
    const subscribe = createQueueStatsTicker(load, vi.fn<(err: Error) => void>())
    const stream = new PassThrough()
    const leave = subscribe(stream)
    await vi.advanceTimersByTimeAsync(6000)
    expect(load).toHaveBeenCalledTimes(1)
    leave()
    pending.resolve('stats')
    await pending.promise
    expect(stream.read()).toBeNull()
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSharedReads, createSharedRead, SHARED_READ_TTL_MS } from './shared-read'

describe('createSharedRead', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('gives concurrent and later callers one read until the entry expires', async () => {
    const load = vi.fn<() => Promise<number>>().mockResolvedValueOnce(1).mockResolvedValueOnce(2)
    const read = createSharedRead(load)

    await expect(Promise.all([read(), read()])).resolves.toEqual([1, 1])
    vi.advanceTimersByTime(SHARED_READ_TTL_MS - 1)
    await expect(read()).resolves.toBe(1)
    expect(load).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(1)
    await expect(Promise.all([read(), read()])).resolves.toEqual([2, 2])
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('does not cache a failed read', async () => {
    const failure = new Error('backend unreachable')
    const load = vi.fn<() => Promise<number>>().mockRejectedValueOnce(failure).mockResolvedValue(2)
    const read = createSharedRead(load)

    const [first, second] = [read(), read()]
    await expect(first).rejects.toBe(failure)
    await expect(second).rejects.toBe(failure)
    await expect(read()).resolves.toBe(2)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('stops joining a hung read after the TTL and ignores its late failure', async () => {
    const hung = Promise.withResolvers<number>()
    const load = vi
      .fn<() => Promise<number>>()
      .mockReturnValueOnce(hung.promise)
      .mockResolvedValue(2)
    const read = createSharedRead(load)

    const failure = new Error('timed out')
    const first = read().catch((err: unknown) => err)
    vi.advanceTimersByTime(SHARED_READ_TTL_MS)
    await expect(read()).resolves.toBe(2)

    hung.reject(failure)
    await expect(first).resolves.toBe(failure)
    await expect(read()).resolves.toBe(2)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('reads again after clearSharedReads', async () => {
    const load = vi.fn<() => Promise<number>>().mockResolvedValueOnce(1).mockResolvedValueOnce(2)
    const read = createSharedRead(load)

    await expect(read()).resolves.toBe(1)
    clearSharedReads()
    await expect(read()).resolves.toBe(2)
  })
})

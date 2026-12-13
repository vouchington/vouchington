import { describe, expect, it, vi } from 'vitest'
import { warmUpBlocklistBloomFilter } from './warmup-orchestration.mts'

describe('warmUpBlocklistBloomFilter', () => {
  it('does not inspect or create a filter when the database has no blocklist data', async () => {
    const isReady = vi.fn<() => Promise<boolean>>().mockResolvedValue(false)
    const enqueueRebuild = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    await warmUpBlocklistBloomFilter({ hasData: async () => false, isReady, enqueueRebuild })
    expect(isReady).not.toHaveBeenCalled()
    expect(enqueueRebuild).not.toHaveBeenCalled()
  })

  it('does not enqueue a rebuild when the completed filter is ready', async () => {
    const enqueueRebuild = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    await warmUpBlocklistBloomFilter({
      hasData: async () => true,
      isReady: async () => true,
      enqueueRebuild,
    })
    expect(enqueueRebuild).not.toHaveBeenCalled()
  })

  it('only enqueues a rebuild when data exists and the filter is not ready', async () => {
    const hasData = vi.fn<() => Promise<boolean>>().mockResolvedValue(true)
    const isReady = vi.fn<() => Promise<boolean>>().mockResolvedValue(false)
    const enqueueRebuild = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    await warmUpBlocklistBloomFilter({ hasData, isReady, enqueueRebuild })
    expect(hasData).toHaveBeenCalledTimes(1)
    expect(isReady).toHaveBeenCalledTimes(1)
    expect(enqueueRebuild).toHaveBeenCalledTimes(1)
    expect(hasData).toHaveBeenCalledBefore(isReady)
    expect(isReady).toHaveBeenCalledBefore(enqueueRebuild)
  })
})

import { randomUUID } from 'node:crypto'
import { ValkeyBloomFilter, bloomValkeyClient } from '@data-stores/valkey'
import { valkeyEvents } from 'valkyries'
import { describe, expect, it, vi } from 'vitest'
import { checkBloomFilters } from '../bloom-filter.mts'
import { getHostnamePolicy } from '../domains.mts'
import { checkBloomFiltersRead } from '../read-repair.mts'

describe('isUrlBlocked bloom reads', () => {
  it('checks every hostname suffix in one ready bloom read', async () => {
    const token = randomUUID()
    const hostname = `www.${token}.invalid`
    const existsHit = vi.fn<(item: string) => void>()
    const mexistsHit = vi.fn<(items: string[]) => void>()
    const onExists = (event: { name: string; item: string }): void => {
      if (event.name === 'url-blocklist' && event.item.includes(token)) existsHit(event.item)
    }
    const onMexists = (event: { name: string; items: string[] }): void => {
      if (event.name === 'url-blocklist' && event.items.some(item => item.includes(token))) {
        mexistsHit(event.items)
      }
    }

    valkeyEvents.on('bloom-filter:exists', onExists)
    valkeyEvents.on('bloom-filter:mexists', onMexists)
    try {
      await getHostnamePolicy(hostname)
    } finally {
      valkeyEvents.off('bloom-filter:exists', onExists)
      valkeyEvents.off('bloom-filter:mexists', onMexists)
    }

    expect(existsHit).not.toHaveBeenCalled()
    expect(mexistsHit).toHaveBeenCalledExactlyOnceWith([hostname, `${token}.invalid`, 'invalid'])
  })
})

describe('checkBloomFiltersRead', () => {
  it('does not read Valkey when there are no suffixes', async () => {
    const mexistsIfReady = vi.fn<() => Promise<boolean[]>>().mockResolvedValue([])
    const results = await checkBloomFilters([])
    const directResults = await checkBloomFiltersRead({
      readyKey: 'unused-ready',
      liveKey: 'unused-live',
      values: [],
      mexistsIfReady,
      repairUnavailableRead: async () => {
        throw new Error('empty bloom read must not repair')
      },
    })

    expect(results).toEqual([])
    expect(directResults).toEqual([])
    expect(mexistsIfReady).not.toHaveBeenCalled()
  })

  it('repairs once when the ready filter is absent', async () => {
    const repairUnavailableRead = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const results = await withBatchFilter(async (filter, readyKey) =>
      checkBloomFiltersRead({
        readyKey,
        liveKey: filter.getKey(),
        values: ['absent-a.example', 'absent-b.example'],
        mexistsIfReady: (key, values) => filter.mexistsIfReady(key, values),
        repairUnavailableRead,
      }),
    )

    expect(results).toEqual([null, null])
    expect(repairUnavailableRead).toHaveBeenCalledTimes(1)
  })

  it('returns definite misses from one ready filter without repair', async () => {
    const repairUnavailableRead = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const results = await withBatchFilter(async (filter, readyKey) => {
      await filter.ensureExists()
      await bloomValkeyClient.set(readyKey, 'ready')
      return checkBloomFiltersRead({
        readyKey,
        liveKey: filter.getKey(),
        values: ['missing-a.example', 'missing-b.example'],
        mexistsIfReady: (key, values) => filter.mexistsIfReady(key, values),
        repairUnavailableRead,
      })
    })

    expect(results).toEqual([false, false])
    expect(repairUnavailableRead).not.toHaveBeenCalled()
  })

  it('keeps per-suffix membership from one ready filter', async () => {
    const results = await withBatchFilter(async (filter, readyKey) => {
      await filter.ensureExists()
      await filter.addOrThrow(['present.example'])
      await bloomValkeyClient.set(readyKey, 'ready')
      return checkBloomFiltersRead({
        readyKey,
        liveKey: filter.getKey(),
        values: ['present.example', 'absent.example'],
        mexistsIfReady: (key, values) => filter.mexistsIfReady(key, values),
        repairUnavailableRead: async () => {
          throw new Error('aligned bloom membership must not repair')
        },
      })
    })

    expect(results).toEqual([true, false])
  })

  it('repairs when a negative read sees an unusable live key', async () => {
    const liveKey = `bloom-filter:batch-corrupt-${randomUUID()}`
    await bloomValkeyClient.set(liveKey, 'corrupted')
    const repairUnavailableRead = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    try {
      const results = await checkBloomFiltersRead({
        readyKey: `bloom-filter:batch-corrupt-ready-${randomUUID()}`,
        liveKey,
        values: ['maybe.example', 'absent.example'],
        mexistsIfReady: async () => [false, true],
        repairUnavailableRead,
      })
      expect(results).toEqual([null, null])
      expect(repairUnavailableRead).toHaveBeenCalledTimes(1)
    } finally {
      await bloomValkeyClient.unlink([liveKey])
    }
  })

  it('repairs when the bloom read returns the wrong number of results', async () => {
    const repairUnavailableRead = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const results = await checkBloomFiltersRead({
      readyKey: 'unused-ready',
      liveKey: 'unused-live',
      values: ['a.example', 'b.example'],
      mexistsIfReady: async () => [false],
      repairUnavailableRead,
    })

    expect(results).toEqual([null, null])
    expect(repairUnavailableRead).toHaveBeenCalledTimes(1)
  })

  it('repairs when the bloom read throws', async () => {
    const repairUnavailableRead = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const results = await checkBloomFiltersRead({
      readyKey: 'unused-ready',
      liveKey: 'unused-live',
      values: ['a.example'],
      mexistsIfReady: async () => {
        throw new Error('bloom read failed')
      },
      repairUnavailableRead,
    })

    expect(results).toEqual([null])
    expect(repairUnavailableRead).toHaveBeenCalledTimes(1)
  })
})

async function withBatchFilter<T>(
  run: (filter: ValkeyBloomFilter, readyKey: string) => Promise<T>,
): Promise<T> {
  const filter = new ValkeyBloomFilter({
    name: `url-blocklist-batch-${randomUUID()}`,
    capacity: 100,
    errorRate: 0.01,
    client: bloomValkeyClient,
  })
  const readyKey = `${filter.getKey()}:ready`
  try {
    return await run(filter, readyKey)
  } finally {
    await filter.deleteWithAdditionalKeys([readyKey])
  }
}

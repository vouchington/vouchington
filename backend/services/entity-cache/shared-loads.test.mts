import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { EntityBloomCache } from './entity-bloom-cache.mts'

const bloomTarget = {
  filter: {
    mexistsIfReady: async (_readyKey: string, keys: string[]) => keys.map(() => true),
    addOrThrow: async () => {},
  },
  readyKey: 'shared-loads-test:ready',
  enqueueRebuild: async () => {},
  enqueueCoveringRebuild: async () => {},
}

const createBloomCache = (prefix: string) =>
  new EntityBloomCache(
    'users',
    { adminClearExclusion: 'Test probe only', prefix, ttlSeconds: 60 },
    { enabled: () => true, target: bloomTarget },
  )

describe.each([
  [
    'the app cache',
    (prefix: string) =>
      new ValkeyCache({ adminClearExclusion: 'Test probe only', prefix, ttlSeconds: 60 }),
  ],
  ['an entity cache with a Bloom filter', createBloomCache],
])('concurrent misses on %s', (_name, createCache) => {
  it('share one load', async () => {
    const cache = createCache(`shared-loads-test:${randomUUID()}`)
    const value = Promise.withResolvers<{ version: number }>()
    const load = vi.fn<() => Promise<{ version: number }>>(() => value.promise)
    const get = cache.cacheGetByAny(load)
    try {
      const lookups = vi.spyOn(
        cache as unknown as { getValueWithTtl: (key: string) => Promise<unknown> },
        'getValueWithTtl',
      )
      const reads = Promise.all([get('key'), get('key'), get('key')])
      // Hold the load until every reader has missed, so that none arrives after it settles.
      expect(lookups).toHaveBeenCalledTimes(3)
      await Promise.all(lookups.mock.results.map(lookup => lookup.value))
      value.resolve({ version: 1 })

      expect(await reads).toEqual([{ version: 1 }, { version: 1 }, { version: 1 }])
      expect(load).toHaveBeenCalledOnce()
    } finally {
      await cache.delete('key')
    }
  })

  it('do not join a load that started before another process deleted the key', async () => {
    const prefix = `shared-loads-test:${randomUUID()}`
    const cache = createCache(prefix)
    // A second instance holds none of the first one's running loads, as in another process.
    const otherProcess = createCache(prefix)
    const started = Promise.withResolvers<void>()
    const stale = Promise.withResolvers<{ version: number }>()
    const load = vi
      .fn<() => Promise<{ version: number }>>()
      .mockImplementationOnce(() => {
        started.resolve()
        return stale.promise
      })
      .mockResolvedValue({ version: 2 })
    const get = cache.cacheGetByAny(load)
    try {
      const before = get('key')
      await started.promise
      await otherProcess.delete('key')

      expect(await get('key')).toEqual({ version: 2 })
      stale.resolve({ version: 1 })
      expect(await before).toEqual({ version: 1 })
    } finally {
      stale.resolve({ version: 1 })
      await cache.delete('key')
    }
  })
})

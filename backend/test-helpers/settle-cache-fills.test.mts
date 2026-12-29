import { randomUUID } from 'node:crypto'
import { cacheValkeyClient } from '@data-stores/valkey/clients'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { describe, expect, it } from 'vitest'
import { isCacheFillCommand } from './cache-fill-command.mts'
import { settleCacheFills } from './settle-cache-fills.mts'

/** A cache whose write leaves only after the read that started it has returned. */
function createLateFillCache(key: string) {
  const options = {
    adminClearExclusion: 'Test probe only',
    prefix: `settle-fills-${randomUUID()}`,
    ttlSeconds: 60,
  }
  const physicalKey = new ValkeyCache(options).getKey(key)
  const client = Object.create(cacheValkeyClient, {
    invokeScript: {
      value: async (...args: Parameters<typeof cacheValkeyClient.invokeScript>) => {
        // The round trip outlasts the read, so an unawaited write reaches Valkey after the next read.
        if (isCacheFillCommand(args[1], physicalKey)) await cacheValkeyClient.ping()
        return cacheValkeyClient.invokeScript(...args)
      },
    },
  }) as typeof cacheValkeyClient
  return new ValkeyCache({ ...options, client })
}

const load = () => Promise.resolve('stored')

describe('settleCacheFills', () => {
  it('returns after a single read has stored its value', async () => {
    const key = randomUUID()
    const cache = createLateFillCache(key)
    expect(await settleCacheFills(() => cache.cacheGetByAny(load)(key))).toBe('stored')
    expect(await cache.get(key)).toBe('stored')
  })

  it('returns after a batch read has stored its values', async () => {
    const key = randomUUID()
    const cache = createLateFillCache(key)
    const readBatch = cache.cacheGetByAnyBatch(async () => [await load()])
    expect(await settleCacheFills(() => readBatch([key]))).toEqual(['stored'])
    expect(await cache.get(key)).toBe('stored')
  })

  it('still waits for a write after an overlapping call has finished', async () => {
    const [quick, slow] = [randomUUID(), randomUUID()]
    const cache = createLateFillCache(slow)
    const read = cache.cacheGetByAny(load)
    const first = settleCacheFills(() => read(quick))
    await settleCacheFills(async () => {
      await first
      return read(slow)
    })
    expect(await cache.getBatch([quick, slow])).toEqual(['stored', 'stored'])
  })
})

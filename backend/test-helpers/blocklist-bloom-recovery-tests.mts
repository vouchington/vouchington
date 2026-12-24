import { expect, it, onTestFinished, vi } from 'vitest'
import { bloomValkeyClient } from '@data-stores/valkey'
import * as bloomFilterEnqueues from '../queues/bloom-filters/enqueues.mts'
import type {
  BlocklistBloomAddTarget,
  BlocklistBloomFilterReadTarget,
} from '../services/urls-domains-blacklist/blocklist-bloom-add.mts'
import { withOwnedBlocklistBloomFilter } from './owned-blocklist-bloom-filter.mts'

type BlocklistFilterName = 'url-blocklist' | 'email-blocklist'

/** Shared URL and email blocklist recovery cases. Call from a literal `describe`. */
export function registerOwnedBlocklistBloomRecoveryTests(options: {
  filter: BlocklistFilterName
  check: (domain: string, target: BlocklistBloomFilterReadTarget) => Promise<boolean | null>
  add: (domains: string[], target: BlocklistBloomAddTarget) => Promise<void>
  wasRebuildEnqueued: () => boolean
  settleRebuildEnqueues: () => Promise<void>
}): void {
  it('check returns null when the ready marker is not readable', async () => {
    await withOwnedBlocklistBloomFilter(options.filter, async ({ readyKey, readTarget }) => {
      await bloomValkeyClient.customCommand(['LPUSH', readyKey, 'not-a-string-marker'])

      const result = await options.check('wrong-ready-type.com', readTarget)

      expect(result).toBeNull()
      expect(options.wasRebuildEnqueued()).toBe(true)
      await options.settleRebuildEnqueues()
    })
  })

  it('check clears the stale ready marker when missing-filter repair runs', async () => {
    await withOwnedBlocklistBloomFilter(options.filter, async ({ readyKey, readTarget }) => {
      await bloomValkeyClient.set(readyKey, '1')

      const result = await options.check('missing-filter.com', readTarget)

      expect(options.wasRebuildEnqueued()).toBe(true)
      await options.settleRebuildEnqueues()
      expect(result).toBeNull()
      const readyMarker = await bloomValkeyClient.get(readyKey)
      expect(readyMarker).toBeNull()
    })
  })

  it('check clears the stale ready marker when corrupted-filter repair runs', async () => {
    await withOwnedBlocklistBloomFilter(
      options.filter,
      async ({ bloomFilter, readyKey, readTarget }) => {
        await bloomValkeyClient.set(readyKey, '1')
        await bloomValkeyClient.set(bloomFilter.getKey(), 'corrupted')

        const result = await options.check('corrupted-filter.com', readTarget)

        expect(options.wasRebuildEnqueued()).toBe(true)
        await options.settleRebuildEnqueues()
        expect(result).toBeNull()
        const readyMarker = await bloomValkeyClient.get(readyKey)
        expect(readyMarker).toBeNull()
      },
    )
  })

  it('add removes an unreadable ready marker and asks for a rebuild', async () => {
    const enqueue = vi.spyOn(bloomFilterEnqueues, 'enqueueRebuildBloomFilter')
    onTestFinished(() => enqueue.mockRestore())
    await withOwnedBlocklistBloomFilter(
      options.filter,
      async ({ bloomFilter, readyKey, addTarget }) => {
        await bloomValkeyClient.customCommand(['LPUSH', readyKey, 'not-a-string-marker'])
        await bloomValkeyClient.set(bloomFilter.getKey(), 'corrupted')

        await expect(options.add(['blocked.com'], addTarget)).resolves.toBeUndefined()
        expect(enqueue).toHaveBeenCalledWith({ filter: options.filter })
        expect(await bloomValkeyClient.customCommand(['TYPE', readyKey])).toBe('none')
      },
    )
  })
}

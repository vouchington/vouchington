import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bloomFilterRebuildJobId } from '@queues/bloom-filters/config'
import * as bloomFilterEnqueues from '@queues/bloom-filters/enqueues'
import { bloomFilters } from '@queues/bloom-filters/queues'
import { bloomValkeyClient } from '@data-stores/valkey'
import { sentryCaptureExceptionMock as captureException } from '../../test-helpers/vitest.setup.sentry-mock.mts'
import { waitForEmitterEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { withOwnedBlocklistBloomFilter } from '@voucha/test-helpers/owned-blocklist-bloom-filter'
import {
  addDomainsToBlocklistBloomFilter,
  blocklistBloomAddTarget,
  repairStaleBlocklistReadyMarker,
} from './blocklist-bloom-add.mts'

const rebuildJobId = bloomFilterRebuildJobId('url-blocklist')

async function removeQueuedRebuildJob(): Promise<void> {
  await (await bloomFilters.getJob(rebuildJobId))?.remove()
}

describe('blocklist bloom add recovery', () => {
  beforeEach(removeQueuedRebuildJob)

  afterEach(async () => {
    vi.restoreAllMocks()
    await removeQueuedRebuildJob()
  })

  it('adds only domains that normalize', async () => {
    const addOrThrow = vi.fn<(domains: string[]) => Promise<void>>().mockResolvedValue(undefined)
    const target = blocklistBloomAddTarget({
      filter: 'url-blocklist',
      readyKey: 'ready-key',
      liveKey: 'live-key',
      addOrThrow,
    })

    await addDomainsToBlocklistBloomFilter(['  ', '# comment', 'OK.Example'], target)

    expect(addOrThrow).toHaveBeenCalledExactlyOnceWith(['ok.example'])
  })

  it('leaves the ready marker in place when the live filter exists', async () => {
    await withOwnedBlocklistBloomFilter(
      'url-blocklist',
      async ({ bloomFilter, readyKey, addTarget }) => {
        await bloomFilter.ensureExists()
        await bloomValkeyClient.set(readyKey, 'stale-ready')

        await addTarget.repairStaleReadyMarker()

        expect(await bloomFilters.getJob(rebuildJobId)).toBeNull()
        expect(await bloomValkeyClient.get(readyKey)).toBe('stale-ready')
      },
    )
  })

  it('repairs a readable ready marker when the ready read fails after an add error', async () => {
    await withOwnedBlocklistBloomFilter(
      'url-blocklist',
      async ({ bloomFilter, readyKey, addTarget }) => {
        await bloomValkeyClient.set(readyKey, 'stale-ready')
        await bloomValkeyClient.set(bloomFilter.getKey(), 'corrupted')
        const originalGet = bloomValkeyClient.get
        let rejectedReadyRead = false
        vi.spyOn(bloomValkeyClient, 'get').mockImplementation(key => {
          if (!rejectedReadyRead && key === readyKey) {
            rejectedReadyRead = true
            return Promise.reject(new Error('ready marker unreadable'))
          }
          return originalGet.call(bloomValkeyClient, key)
        })

        const queued = waitForEmitterEvent(bloomFilters, 'added')
        await expect(
          addDomainsToBlocklistBloomFilter(['blocked.com'], addTarget),
        ).resolves.toBeUndefined()

        expect(rejectedReadyRead).toBe(true)
        await queued
        expect(await bloomValkeyClient.get(readyKey)).toBeNull()
        expect(await bloomFilters.getJob(rebuildJobId)).toMatchObject({
          name: 'processRebuildBloomFilter',
          data: { filter: 'url-blocklist' },
        })
      },
    )
  })

  it('reports a ready-marker read that throws while repairing a stale marker', async () => {
    await withOwnedBlocklistBloomFilter('url-blocklist', async ({ bloomFilter, readyKey }) => {
      await bloomValkeyClient.customCommand(['LPUSH', readyKey, 'not-a-string-marker'])

      await expect(
        repairStaleBlocklistReadyMarker({
          filter: 'url-blocklist',
          readyKey,
          liveKey: bloomFilter.getKey(),
        }),
      ).resolves.toBeUndefined()

      expect(captureException).toHaveBeenCalled()
      expect(await bloomValkeyClient.customCommand(['TYPE', readyKey])).toBe('list')
    })
  })

  it('reports a rebuild enqueue failure after unlinking the ready marker', async () => {
    const enqueueError = new Error('rebuild enqueue failed')
    vi.spyOn(bloomFilterEnqueues, 'enqueueRebuildBloomFilter').mockImplementation(() => {
      throw enqueueError
    })

    await withOwnedBlocklistBloomFilter(
      'url-blocklist',
      async ({ bloomFilter, readyKey, addTarget }) => {
        await bloomValkeyClient.set(readyKey, 'stale-ready')
        await bloomValkeyClient.set(bloomFilter.getKey(), 'corrupted')

        await expect(
          addDomainsToBlocklistBloomFilter(['blocked.com'], addTarget),
        ).resolves.toBeUndefined()

        expect(captureException).toHaveBeenCalledWith(enqueueError, expect.anything())
        expect(await bloomValkeyClient.get(readyKey)).toBeNull()
      },
    )
  })
})

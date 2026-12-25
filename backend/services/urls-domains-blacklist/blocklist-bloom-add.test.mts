import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bloomFilterRebuildJobId } from '@queues/bloom-filters/config'
import * as bloomFilterEnqueues from '@queues/bloom-filters/enqueues'
import { bloomFilters } from '@queues/bloom-filters/queues'
import { bloomValkeyClient } from '@data-stores/valkey'
import { retryPendingBloomInvalidationsNow } from '@data-stores/valkey/bloom-invalidation-retry'
import { sentryCaptureExceptionMock as captureException } from '../../test-helpers/vitest.setup.sentry-mock.mts'
import { waitForEmitterEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { withOwnedBlocklistBloomFilter } from '@voucha/test-helpers/owned-blocklist-bloom-filter'
import {
  addDomainsToBlocklistBloomFilter,
  repairStaleBlocklistReadyMarker,
} from './blocklist-bloom-add.mts'
import { rebuildCurrentBlocklistBloomFilter } from './bloom-rebuild.mts'

const rebuildJobId = bloomFilterRebuildJobId('url-blocklist')

async function removeQueuedRebuildJob(): Promise<void> {
  await (await bloomFilters.getJob(rebuildJobId))?.remove()
}

describe('blocklist bloom add recovery', () => {
  beforeEach(removeQueuedRebuildJob)

  afterEach(async () => {
    vi.restoreAllMocks()
    await retryPendingBloomInvalidationsNow()
    await removeQueuedRebuildJob()
  })

  it('adds only domains that normalize', async () => {
    const addOrThrow = vi.fn<(domains: string[]) => Promise<void>>().mockResolvedValue(undefined)
    await addDomainsToBlocklistBloomFilter(['  ', '# comment', 'OK.Example'], {
      filter: 'url-blocklist',
      readyKey: 'ready-key',
      addOrThrow,
    })

    expect(addOrThrow).toHaveBeenCalledExactlyOnceWith(['ok.example'])
  })

  it('leaves the ready marker in place when the live filter exists', async () => {
    await withOwnedBlocklistBloomFilter('url-blocklist', async ({ bloomFilter, readyKey }) => {
      await bloomFilter.ensureExists()
      await bloomValkeyClient.set(readyKey, 'stale-ready')

      await repairStaleBlocklistReadyMarker({
        filter: 'url-blocklist',
        readyKey,
        liveKey: bloomFilter.getKey(),
      })

      expect(await bloomFilters.getJob(rebuildJobId)).toBeNull()
      expect(await bloomValkeyClient.get(readyKey)).toBe('stale-ready')
    })
  })

  it('removes the ready marker at once and queues the rebuild after a failed generation bump', async () => {
    await withOwnedBlocklistBloomFilter('url-blocklist', async ({ readyKey, addTarget }) => {
      await bloomValkeyClient.set(readyKey, 'stale-ready')
      vi.spyOn(bloomValkeyClient, 'invokeScript')
        // The add, then the first bump.
        .mockRejectedValueOnce(new Error('script refused'))
        .mockRejectedValueOnce(new Error('script refused'))

      await expect(
        addDomainsToBlocklistBloomFilter(['blocked.com'], addTarget),
      ).resolves.toBeUndefined()
      expect(await bloomValkeyClient.get(readyKey)).toBeNull()
      expect(await bloomFilters.getJob(rebuildJobId)).toBeNull()

      const queued = waitForEmitterEvent(bloomFilters, 'added')
      await retryPendingBloomInvalidationsNow()
      await queued
      expect(await bloomValkeyClient.get(readyKey)).toBeNull()
      expect(await bloomFilters.getJob(rebuildJobId)).toMatchObject({
        name: 'processRebuildBloomFilter',
        data: { filter: 'url-blocklist' },
      })
    })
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

  it('retries the unlink of a failed add and queues the rebuild after it', async () => {
    await withOwnedBlocklistBloomFilter('url-blocklist', async ({ readyKey, addTarget }) => {
      await bloomValkeyClient.set(readyKey, 'stale-ready')
      const unlink = vi
        .spyOn(bloomValkeyClient, 'unlink')
        .mockRejectedValueOnce(new Error('Valkey unreachable'))

      await addDomainsToBlocklistBloomFilter(['blocked.example'], {
        ...addTarget,
        addOrThrow: () => Promise.reject(new Error('failed Bloom add')),
      })
      expect(await bloomValkeyClient.get(readyKey)).toBe('stale-ready')
      expect(await bloomFilters.getJob(rebuildJobId)).toBeNull()

      const queued = waitForEmitterEvent(bloomFilters, 'added')
      await retryPendingBloomInvalidationsNow()
      await queued

      expect(unlink).toHaveBeenCalledTimes(2)
      expect(await bloomValkeyClient.get(readyKey)).toBeNull()
      expect(await bloomFilters.getJob(rebuildJobId)).not.toBeNull()
    })
  })

  it('does not let a rebuild that read before the domain was committed publish', async () => {
    await withOwnedBlocklistBloomFilter(
      'email-blocklist',
      async ({ bloomFilter, readyKey, addTarget }) => {
        await rebuildCurrentBlocklistBloomFilter({
          filter: 'email-blocklist',
          readyKey,
          // The snapshot lacks the domain. Its add fails while no ready marker exists.
          stream: async () => {
            await bloomFilter.rebuildFromStream(
              (async function* () {
                yield ['other.example']
              })(),
            )
            await addDomainsToBlocklistBloomFilter(['blocked.example'], {
              ...addTarget,
              addOrThrow: () => Promise.reject(new Error('failed Bloom add')),
            })
          },
        })

        // A ready filter would answer `false`, a trusted "not blocked".
        expect(await bloomFilter.existsIfReady(readyKey, 'blocked.example')).toBeNull()
      },
    )
  })
})

import { randomBytes } from 'node:crypto'
import type { Job, Worker } from 'glide-mq'
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createBatchWorker } from '@data-stores/valkey-glide-mq'
import { retryPendingBloomInvalidationsNow } from '@data-stores/valkey/bloom-invalidation-retry'
import {
  BLOOM_FILTER_LOCK_DURATION_MS,
  bloomFilterRebuildJobId,
  QUEUE_NAME,
} from '@queues/bloom-filters/config'
import { bloomFilters as bloomQueue } from '@queues/bloom-filters/queues'
import { addKeyHashToBloomFilter } from '@services/api-keys/bloom-filter'
import {
  apiKeyFailedAdd,
  failedAddFilters,
  type BloomFailedAddFilter,
} from '@voucha/test-helpers/bloom-failed-add-filters'
import { useOwnBloomKeys } from '@voucha/test-helpers/own-bloom-keys'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { suppressedError } from '@voucha/test-helpers/suppressed-error'
import { processBatchSettled } from '../processors/process-batch-settled.mts'
import * as processors from '../processors.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

// This file obliterates the bloom queue and consumes its jobs, so it takes a private prefix that
// the other files of this queue cannot see.
vi.hoisted(() => {
  const url = new URL(
    process.env.VALKEY_WORKER_QUEUE_URL || process.env.VALKEY_URL || 'redis://localhost:6379',
  )
  url.pathname = `/${BigInt(`0x${crypto.randomUUID().replaceAll('-', '')}`)}`
  vi.stubEnv('VALKEY_WORKER_QUEUE_URL', url.toString())
})

const runByName: Record<string, (data: never) => Promise<void>> = {
  processRebuildBloomFilter: processors.processRebuildBloomFilter,
  processBackfillBloomFilter: processors.processBackfillBloomFilter,
  processBackfillUserBookmarkBloomFilter: processors.processBackfillUserBookmarkBloomFilter,
}

describe('a Bloom filter add that fails during a rebuild', () => {
  let worker: Worker

  beforeAll(async () => {
    await bloomQueue.obliterate({ force: true })
    worker = createBatchWorker(
      QUEUE_NAME,
      (jobs: Job[]) => processBatchSettled(jobs, job => runByName[job.name]!(job.data as never)),
      {
        concurrency: 5,
        lockDuration: BLOOM_FILTER_LOCK_DURATION_MS,
        batch: { size: 1, timeout: 10 },
        blockTimeout: 100,
        // Ranked jobs stay on the scheduled set until a promotion tick. The default tick is 5s.
        promotionInterval: 1,
      },
    )
    await worker.waitUntilReady()
  })

  // A retry left pending would queue its rebuild into a later test.
  afterEach(retryPendingBloomInvalidationsNow)

  afterAll(async () => {
    await worker.close(true)
    await bloomQueue.close()
  })

  /** Call before the step that lets a rebuild finish, so its completion cannot be missed. */
  function nextCompleted(): Promise<unknown> {
    const completed = Promise.withResolvers<unknown>()
    worker.once('completed', completed.resolve)
    return waitForRealGlideEvent(completed.promise, 'Bloom rebuild job', 3_000)
  }

  function reached(promise: Promise<void>, what: string): Promise<void> {
    return waitForRealGlideEvent(promise, what, 3_000)
  }

  async function holdRebuild(filter: BloomFailedAddFilter) {
    const keys = useOwnBloomKeys()
    const row = await filter.seed()
    await row.rebuild()
    const first = keys.holdNextSwap()
    const covering = keys.holdNextSwap()
    await row.enqueue()
    await reached(first.reached, 'the rebuild to reach its swap')
    return { keys, row, first, covering }
  }

  async function finishBoth(
    held: Awaited<ReturnType<typeof holdRebuild>>,
  ): Promise<boolean | null> {
    const primaryDone = nextCompleted()
    held.first.release()
    await primaryDone
    // Not ready: the rebuild read its source without the key whose add failed.
    expect(await held.row.lookup()).toBeNull()
    await reached(held.covering.reached, 'a covering rebuild to reach its swap')
    const coveringDone = nextCompleted()
    held.covering.release()
    await coveringDone
    return held.row.lookup()
  }

  it.each(failedAddFilters)(
    'leaves the $name filter unready until a covering rebuild has the key',
    async filter => {
      const held = await holdRebuild(filter)
      held.keys.failNextAdd()
      await held.row.add()

      expect(await finishBoth(held)).toBe(true)
    },
  )

  it.each(failedAddFilters)('marks the $name filter ready once when no add fails', async filter => {
    const held = await holdRebuild(filter)
    await held.row.add()
    const done = nextCompleted()
    held.first.release()
    await done

    expect(await held.row.lookup()).toBe(true)
    const counts = await bloomQueue.getJobCounts()
    expect(counts.waiting + counts.active + counts.delayed).toBe(0)
  })

  it('queues one covering rebuild for several failed adds', async () => {
    const held = await holdRebuild(apiKeyFailedAdd)
    for (let index = 0; index < 3; index++) {
      held.keys.failNextAdd()
      await addKeyHashToBloomFilter(randomBytes(32))
    }
    held.keys.failNextAdd()
    await held.row.add()
    const primary = bloomFilterRebuildJobId('api-keys')
    expect(await bloomQueue.getJob(`${primary}__next`)).not.toBeNull()

    expect(await finishBoth(held)).toBe(true)
    const counts = await bloomQueue.getJobCounts()
    expect(counts.waiting + counts.active + counts.delayed).toBe(0)
  })

  it('queues the covering rebuild itself when the failed add could not', async () => {
    const held = await holdRebuild(apiKeyFailedAdd)
    const add = vi.spyOn(bloomQueue, 'add').mockRejectedValueOnce(suppressedError('queue down'))
    onTestFinished(() => add.mockRestore())
    held.keys.failNextAdd()
    await held.row.add()
    expect(add).toHaveBeenCalledOnce()
    const covering = `${bloomFilterRebuildJobId('api-keys')}__next`
    expect(await bloomQueue.getJob(covering)).toBeNull()
    await retryPendingBloomInvalidationsNow()
    expect(await bloomQueue.getJob(covering)).not.toBeNull()

    expect(await finishBoth(held)).toBe(true)
  })

  /** Fail the add while nothing can be unlinked either, then let Valkey recover and retry. */
  async function addDuringOutage(keys: ReturnType<typeof useOwnBloomKeys>, add: () => unknown) {
    keys.setUnlinkDown(true)
    keys.failNextAdd()
    await add()
  }

  it.each(failedAddFilters)(
    'unreadies a $name filter that a rebuild published during the outage',
    async filter => {
      const keys = useOwnBloomKeys()
      const row = await filter.seed()
      const first = keys.holdNextSwap()
      const covering = keys.holdNextSwap()
      await row.enqueue()
      await reached(first.reached, 'the rebuild to reach its swap')
      await addDuringOutage(keys, row.add)
      const firstDone = nextCompleted()
      first.release()
      await firstDone
      // The accepted window: the rebuild still held its token, so it published without the key.
      expect(await row.lookup()).toBe(false)

      keys.setUnlinkDown(false)
      await retryPendingBloomInvalidationsNow()
      expect(await row.lookup()).toBeNull()
      await reached(covering.reached, 'a covering rebuild to reach its swap')
      const coveringDone = nextCompleted()
      covering.release()
      await coveringDone
      expect(await row.lookup()).toBe(true)
    },
  )

  it.each(failedAddFilters)(
    'unreadies a $name filter that was already ready during the outage',
    async filter => {
      const keys = useOwnBloomKeys()
      const row = await filter.seed()
      await row.rebuild()
      await addDuringOutage(keys, row.add)
      // The accepted window: the marker cannot be removed yet.
      expect(await row.lookup()).toBe(false)

      keys.setUnlinkDown(false)
      const covering = keys.holdNextSwap()
      await retryPendingBloomInvalidationsNow()
      expect(await row.lookup()).toBeNull()
      await reached(covering.reached, 'a covering rebuild to reach its swap')
      const coveringDone = nextCompleted()
      covering.release()
      await coveringDone
      expect(await row.lookup()).toBe(true)
    },
  )
})

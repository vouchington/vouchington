import { randomBytes, randomUUID } from 'node:crypto'
import type { Job, Worker } from 'glide-mq'
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createBatchWorker } from '@data-stores/valkey-glide-mq'
import {
  BLOOM_FILTER_LOCK_DURATION_MS,
  bloomFilterRebuildJobId,
  QUEUE_NAME,
} from '@queues/bloom-filters/config'
import {
  enqueueBackfillBloomFilter,
  enqueueBackfillUserBookmarkBloomFilter,
  enqueueRebuildBloomFilter,
} from '@queues/bloom-filters/enqueues'
import { bloomFilters as bloomQueue } from '@queues/bloom-filters/queues'
import {
  addKeyHashToBloomFilter,
  checkApiKeyBloomFilter,
  rebuildApiKeyBloomFilter,
} from '@services/api-keys/bloom-filter'
import { hashApiKey } from '@services/api-keys/generate'
import {
  backfillUserBookmarkBloomFilter,
  checkBookmarkBloomCandidatesByRelations,
} from '@services/bookmarks/bloom-filter'
import '@services/bookmarks/register-bookmark-bloom-handler'
import {
  addEmbeddingHashesToBloomFilter,
  EMBEDDING_BLOOM_READY_KEY,
  embeddingBloomFilter,
} from '@services/embeddings/bloom-filter/bloom-filter'
import { rebuildEmbeddingBloomFilter } from '@services/embeddings/bloom-filter/population'
import { backfillBloomFilter } from '@services/entity-cache/backfill-bloom-filter'
import { entityCacheBloomFilters } from '@services/entity-cache/bloom-filter-instances'
import {
  addEntityBloomKeys,
  entityBloomReadyKey,
  type EntityBloomFilterType,
} from '@services/entity-cache/bloom-filter-repair'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import { upsertUserMuteRelations } from '@services/entity-relations/upsert-user-mutes'
import {
  createTestRssFeedItemWithUrl,
  createTestUser,
  insertTestCommunity,
  insertTestPost,
  insertTestRssFeedDirect,
  insertTestTopic,
} from '@voucha/test-helpers'
import { createTestApiKey } from '@voucha/test-helpers/api-keys'
import { insertTestEmbeddings } from '@voucha/test-helpers/entities/embeddings'
import { useOwnBloomKeys } from '@voucha/test-helpers/own-bloom-keys'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { suppressedError } from '@voucha/test-helpers/suppressed-error'
import { processBatchSettled } from '../processors/process-batch-settled.mts'
import * as processors from '../processors.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

type Filter = {
  name: string
  /** Seeds a row, and returns the write that adds its key and the lookup of that key. */
  seed: () => Promise<{ add: () => Promise<unknown>; lookup: () => Promise<boolean | null> }>
  rebuild: () => Promise<unknown>
  enqueue: () => Promise<unknown>
}

const process: Record<string, (data: never) => Promise<void>> = {
  processRebuildBloomFilter: processors.processRebuildBloomFilter,
  processBackfillBloomFilter: processors.processBackfillBloomFilter,
  processBackfillUserBookmarkBloomFilter: processors.processBackfillUserBookmarkBloomFilter,
}

const apiKeys: Filter = {
  name: 'API key',
  async seed() {
    const user = await createTestUser()
    let hash: Buffer | undefined
    return {
      // Creating the key commits its row and then adds its hash.
      add: async () => {
        const { rawKey } = await createTestApiKey(user.id, 'rss', 'failed add', ['rss:read'])
        hash = hashApiKey(rawKey)
      },
      lookup: () => checkApiKeyBloomFilter(hash!),
    }
  },
  rebuild: rebuildApiKeyBloomFilter,
  enqueue: async () => enqueueRebuildBloomFilter({ filter: 'api-keys' }),
}

const embeddings: Filter = {
  name: 'embedding',
  async seed() {
    const hash = randomBytes(32)
    const hex = hash.toString('hex')
    return {
      add: async () => {
        await insertTestEmbeddings([{ content_sha256: hash }])
        await addEmbeddingHashesToBloomFilter([hex])
      },
      lookup: () => embeddingBloomFilter.existsIfReady(EMBEDDING_BLOOM_READY_KEY, hex),
    }
  },
  rebuild: rebuildEmbeddingBloomFilter,
  enqueue: async () => enqueueRebuildBloomFilter({ filter: 'embedding' }),
}

const entityRows: Record<EntityBloomFilterType, (userId: string) => Promise<string>> = {
  posts: userId => {
    const slug = `failed-add-${randomUUID()}`
    return insertTestPost({ title: slug, slug, createdById: userId, markdown: slug })
  },
  topics: userId => {
    const slug = `failed-add-${randomUUID()}`
    return insertTestTopic({ name: slug, slug, createdById: userId })
  },
  users: async () => (await createTestUser()).id,
  communities: async userId => (await insertTestCommunity({ createdById: userId })).id,
  rss_feed_items: async () =>
    (await createTestRssFeedItemWithUrl((await insertTestRssFeedDirect({})).id)).id,
}

function entities(type: EntityBloomFilterType): Filter {
  return {
    name: type,
    async seed() {
      const { id: userId } = await createTestUser()
      let id: string | undefined
      return {
        add: async () => {
          id = await entityRows[type](userId)
          await addEntityBloomKeys(type, [id])
        },
        lookup: async () => {
          const filter = entityCacheBloomFilters[type]
          return (await filter.mexistsIfReady(entityBloomReadyKey(type), [id!]))[0]!
        },
      }
    },
    rebuild: () => backfillBloomFilter(type),
    enqueue: async () => enqueueBackfillBloomFilter({ entityType: type }),
  }
}

const bookmarks: Filter = {
  name: 'bookmark',
  async seed() {
    const user = await createTestUser()
    const muted = await createTestUser()
    const relation = entityRelationMetadatum.find(
      item => item.subject_type === 'user' && item.object_type === 'user' && item.predicate === 'mute',
    )!
    current = user.id
    return {
      add: () => upsertUserMuteRelations(user.id, [muted.id]),
      lookup: async () => {
        const table = relation.table_name
        const candidates = await checkBookmarkBloomCandidatesByRelations(user.id, [table], [muted.id])
        return candidates[table]!.results[0]!
      },
    }
  },
  rebuild: () => backfillUserBookmarkBloomFilter(current),
  enqueue: async () => enqueueBackfillUserBookmarkBloomFilter({ userId: current }),
}
let current = ''

const filters: Filter[] = [
  apiKeys,
  embeddings,
  ...(Object.keys(entityRows) as EntityBloomFilterType[]).map(entities),
  bookmarks,
]

describe('a Bloom filter add that fails during a rebuild', () => {
  let worker: Worker
  const completed: Job[] = []
  const waiting: ((job: Job) => void)[] = []

  beforeAll(async () => {
    await bloomQueue.obliterate({ force: true })
    worker = createBatchWorker(
      QUEUE_NAME,
      (jobs: Job[]) =>
        processBatchSettled(jobs, job => process[job.name]!(job.data as never)),
      {
        concurrency: 5,
        lockDuration: BLOOM_FILTER_LOCK_DURATION_MS,
        batch: { size: 1, timeout: 10 },
        blockTimeout: 100,
        // Ranked jobs stay on the scheduled set until a promotion tick. The default tick is 5s.
        promotionInterval: 1,
      },
    )
    worker.on('completed', job => {
      const next = waiting.shift()
      if (next) next(job)
      else completed.push(job)
    })
    await worker.waitUntilReady()
  })

  beforeEach(() => {
    completed.length = 0
    waiting.length = 0
  })

  afterAll(async () => {
    await worker.close(true)
    await bloomQueue.close()
  })

  function nextCompleted(): Promise<Job> {
    const job = completed.shift()
    if (job) return Promise.resolve(job)
    const pending = Promise.withResolvers<Job>()
    waiting.push(pending.resolve)
    return waitForRealGlideEvent(pending.promise, 'Bloom rebuild job', 3_000)
  }

  function reached(promise: Promise<void>, what: string): Promise<void> {
    return waitForRealGlideEvent(promise, what, 3_000)
  }

  async function holdRebuild(filter: Filter) {
    const keys = useOwnBloomKeys()
    const row = await filter.seed()
    await filter.rebuild()
    const first = keys.holdNextSwap()
    const covering = keys.holdNextSwap()
    await filter.enqueue()
    await reached(first.reached, 'the rebuild to reach its swap')
    return { keys, row, first, covering }
  }

  async function finishBoth(held: Awaited<ReturnType<typeof holdRebuild>>): Promise<void> {
    held.first.release()
    await nextCompleted()
    await reached(held.covering.reached, 'a covering rebuild to reach its swap')
    expect(await held.row.lookup()).toBeNull()
    held.covering.release()
    await nextCompleted()
    expect(await held.row.lookup()).toBe(true)
  }

  it.each(filters)(
    'leaves the $name filter unready until a covering rebuild has the key',
    async filter => {
      const held = await holdRebuild(filter)
      held.keys.failNextAdd()
      await held.row.add()

      held.first.release()
      await nextCompleted()
      // Not ready: the rebuild read its source without the key whose add failed.
      expect(await held.row.lookup()).toBeNull()
      await reached(held.covering.reached, 'a covering rebuild to reach its swap')
      held.covering.release()
      await nextCompleted()
      expect(await held.row.lookup()).toBe(true)
    },
  )

  it.each(filters)('marks the $name filter ready once when no add fails', async filter => {
    const held = await holdRebuild(filter)
    await held.row.add()
    held.first.release()
    await nextCompleted()

    expect(await held.row.lookup()).toBe(true)
    const counts = await bloomQueue.getJobCounts()
    expect(counts.waiting + counts.active + counts.delayed).toBe(0)
  })

  it('queues one covering rebuild for several failed adds', async () => {
    const held = await holdRebuild(apiKeys)
    for (let index = 0; index < 3; index++) {
      held.keys.failNextAdd()
      await addKeyHashToBloomFilter(randomBytes(32))
    }
    held.keys.failNextAdd()
    await held.row.add()
    const primary = bloomFilterRebuildJobId('api-keys')
    expect(await bloomQueue.getJob(`${primary}__next`)).not.toBeNull()

    await finishBoth(held)
    const counts = await bloomQueue.getJobCounts()
    expect(counts.waiting + counts.active + counts.delayed).toBe(0)
  })

  it('queues the covering rebuild itself when the failed add could not', async () => {
    const held = await holdRebuild(apiKeys)
    const add = vi.spyOn(bloomQueue, 'add').mockRejectedValueOnce(suppressedError('queue down'))
    onTestFinished(() => add.mockRestore())
    held.keys.failNextAdd()
    await held.row.add()
    expect(add).toHaveBeenCalledOnce()

    await finishBoth(held)
  })
})

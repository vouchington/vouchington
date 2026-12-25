import { randomBytes, randomUUID } from 'node:crypto'
import { bloomValkeyClient, ValkeyBloomFilter } from '@data-stores/valkey'
import {
  enqueueBackfillBloomFilter,
  enqueueBackfillUserBookmarkBloomFilter,
  enqueueRebuildBloomFilter,
} from '../queues/bloom-filters/enqueues.mts'
import { rebuildApiKeyBloomFilter } from '../services/api-keys/bloom-filter.mts'
import { hashApiKey } from '../services/api-keys/generate.mts'
import {
  backfillUserBookmarkBloomFilter,
  checkBookmarkBloomCandidatesByRelations,
} from '../services/bookmarks/bloom-filter.mts'
import '../services/bookmarks/register-bookmark-bloom-handler.mts'
import {
  addEmbeddingHashesToBloomFilter,
  EMBEDDING_BLOOM_READY_KEY,
  embeddingBloomFilter,
} from '../services/embeddings/bloom-filter/bloom-filter.mts'
import { rebuildEmbeddingBloomFilter } from '../services/embeddings/bloom-filter/population.mts'
import { backfillBloomFilter } from '../services/entity-cache/backfill-bloom-filter.mts'
import { entityCacheBloomFilters } from '../services/entity-cache/bloom-filter-instances.mts'
import {
  addEntityBloomKeys,
  entityBloomReadyKey,
  type EntityBloomFilterType,
} from '../services/entity-cache/bloom-filter-repair.mts'
import { entityRelationMetadatum } from '../services/entity-relations/metadata.mts'
import { upsertUserMuteRelations } from '../services/entity-relations/upsert-user-mutes.mts'
import { createTestApiKey } from './api-keys.mts'
import { insertTestEmbeddings } from './entities/embeddings.mts'
import {
  createTestRssFeedItemWithUrl,
  createTestUser,
  insertTestCommunity,
  insertTestPost,
  insertTestRssFeedDirect,
  insertTestTopic,
} from './index.mts'

export type BloomFailedAddFilter = {
  name: string
  /** Makes one case: the write that adds a new key, the key's lookup, and the filter's rebuild. */
  seed: () => Promise<{
    add: () => Promise<unknown>
    lookup: () => Promise<boolean | null>
    rebuild: () => Promise<unknown>
    enqueue: () => Promise<unknown>
  }>
}

const API_KEY_READY_KEY = 'bloom-filter:api-keys:ready'
const apiKeyFilter = () =>
  new ValkeyBloomFilter({
    name: 'api-keys',
    capacity: 100_000,
    errorRate: 0.001,
    client: bloomValkeyClient,
  })

export const apiKeyFailedAdd: BloomFailedAddFilter = {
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
      // Not `checkApiKeyBloomFilter`, which asks for a rebuild when the filter is unready.
      lookup: () => apiKeyFilter().existsIfReady(API_KEY_READY_KEY, hash!.toString('hex')),
      rebuild: rebuildApiKeyBloomFilter,
      enqueue: async () => enqueueRebuildBloomFilter({ filter: 'api-keys' }),
    }
  },
}

const embeddings: BloomFailedAddFilter = {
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
      rebuild: rebuildEmbeddingBloomFilter,
      enqueue: async () => enqueueRebuildBloomFilter({ filter: 'embedding' }),
    }
  },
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

function entities(type: EntityBloomFilterType): BloomFailedAddFilter {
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
        rebuild: () => backfillBloomFilter(type),
        enqueue: async () => enqueueBackfillBloomFilter({ entityType: type }),
      }
    },
  }
}

const bookmarks: BloomFailedAddFilter = {
  name: 'bookmark',
  async seed() {
    const user = await createTestUser()
    const muted = await createTestUser()
    const relation = entityRelationMetadatum.find(
      item =>
        item.subject_type === 'user' && item.object_type === 'user' && item.predicate === 'mute',
    )!
    return {
      add: () => upsertUserMuteRelations(user.id, [muted.id]),
      lookup: async () => {
        const table = relation.table_name
        const candidates = await checkBookmarkBloomCandidatesByRelations(
          user.id,
          [table],
          [muted.id],
        )
        return candidates[table]!.results[0]!
      },
      rebuild: () => backfillUserBookmarkBloomFilter(user.id),
      enqueue: async () => enqueueBackfillUserBookmarkBloomFilter({ userId: user.id }),
    }
  },
}

export const failedAddFilters: BloomFailedAddFilter[] = [
  apiKeyFailedAdd,
  embeddings,
  ...(Object.keys(entityRows) as EntityBloomFilterType[]).map(entities),
  bookmarks,
]

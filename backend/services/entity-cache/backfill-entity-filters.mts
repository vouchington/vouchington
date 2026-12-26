import { getEntityCacheWorkLimit } from './work-limits.mts'
import { read } from '@data-stores/psql'
import { normalizeKey } from '@ts-shared/utils/strings'
import { bloomValkeyClient } from '@data-stores/valkey/clients'
import { bloomRebuildTokenKey, publishBloomReadyAfterRebuild } from 'valkyries/bloom-filter'
import { enqueueCoveringBloomBackfill } from '@queues/bloom-filters/enqueues'
import { entityBloomReadyKey, type EntityBloomFilterType } from './bloom-filter-repair.mts'
import { entityCacheBloomFilters } from './bloom-filter-instances.mts'
import { estimatePartitionedRowCount } from './estimate-partitioned-row-count.mts'
import {
  readAllBloomKeyPages,
  readAllMergedTopicBloomKeyPages,
  readCommunityBloomKeyPage,
  readPostBloomKeyPage,
  readPostSlugBloomKeyPage,
  readRssFeedItemBloomKeyPage,
  readTopicAliasBloomKeyPage,
  readTopicBloomKeyPage,
  readUserBloomKeyPage,
} from './backfill-key-pages.mts'

export async function backfillPostsBloomFilter(): Promise<void> {
  const { posts } = entityCacheBloomFilters
  const [postCount, { rows: r2 }] = await Promise.all([
    estimatePartitionedRowCount('posts'),
    read<{ count: number }>(
      '/* backfillPostsBloomFilter */ SELECT COUNT(*)::int AS count FROM post_slugs',
      [],
    ),
  ])
  const count = postCount + (r2[0]?.count ?? 0)
  const capacity = Math.max(posts.getConfig().capacity, 2 * count)
  await publishEntityBloomReady('posts', () =>
    posts.rebuildFromStream(inBatches(postKeysFromDb()), capacity),
  )
}

async function* postKeysFromDb(): AsyncGenerator<string> {
  const BATCH_SIZE = getEntityCacheWorkLimit('bloom_backfill_batch_size')
  for await (const page of readAllBloomKeyPages(BATCH_SIZE, readPostBloomKeyPage))
    for (const { id } of page) yield normalizeKey(id)
  for await (const page of readAllBloomKeyPages(BATCH_SIZE, readPostSlugBloomKeyPage))
    for (const { slug } of page) yield normalizeKey(slug)
}

export async function backfillTopicsBloomFilter(): Promise<void> {
  const { topics } = entityCacheBloomFilters
  const [{ rows: r1 }, { rows: r2 }, { rows: r3 }] = await Promise.all([
    read<{ count: number }>(
      '/* backfillTopicsBloomFilter */ SELECT COUNT(*)::int AS count FROM topics WHERE deleted_at IS NULL AND merged_into_topic_id IS NULL',
      [],
    ),
    read<{ count: number }>(
      '/* backfillTopicsBloomFilter */ SELECT COUNT(*)::int AS count FROM topic_aliases',
      [],
    ),
    read<{ count: number }>(
      `/* backfillTopicsBloomFilter */
      SELECT COUNT(*)::int AS count
      -- no-mistakes-disable-next-line postgres-required-predicates: Read merged sources to resolve merged-topic redirects to active destinations.
      FROM topics source_topic
      JOIN topics destination_topic ON destination_topic.id = source_topic.merged_into_topic_id
      WHERE source_topic.deleted_at IS NULL
        AND source_topic.merged_into_topic_id IS NOT NULL
        AND destination_topic.deleted_at IS NULL
        AND destination_topic.merged_into_topic_id IS NULL`,
      [],
    ),
  ])
  const count = (r1[0]?.count ?? 0) * 3 + (r2[0]?.count ?? 0) + (r3[0]?.count ?? 0) * 2
  const capacity = Math.max(topics.getConfig().capacity, 2 * count)
  await publishEntityBloomReady('topics', () =>
    topics.rebuildFromStream(inBatches(topicsKeysFromDb()), capacity),
  )
}

async function* topicsKeysFromDb(): AsyncGenerator<string> {
  const BATCH_SIZE = getEntityCacheWorkLimit('bloom_backfill_batch_size')
  // Sources are walked in this order: a topic merged during the first walk is then found by the
  // second, and the aliases keep the slugs that a rename or merge takes out of the first.
  for await (const page of readAllBloomKeyPages(BATCH_SIZE, readTopicBloomKeyPage))
    for (const { id, slug, name } of page) {
      yield normalizeKey(id)
      yield normalizeKey(slug)
      yield normalizeKey(name)
    }
  for await (const page of readAllMergedTopicBloomKeyPages(BATCH_SIZE))
    for (const { id, name } of page) {
      yield normalizeKey(id)
      yield normalizeKey(name)
    }
  for await (const page of readAllBloomKeyPages(BATCH_SIZE, readTopicAliasBloomKeyPage))
    for (const { alias } of page) yield normalizeKey(alias)
}

export async function backfillUsersBloomFilter(): Promise<void> {
  const { users } = entityCacheBloomFilters
  const { rows } = await read<{ count: number }>(
    '/* backfillUsersBloomFilter */ SELECT COUNT(*)::int AS count FROM users WHERE deleted_at IS NULL',
    [],
  )
  const count = (rows[0]?.count ?? 0) * 2 // id + username per user
  const capacity = Math.max(users.getConfig().capacity, 2 * count)
  await publishEntityBloomReady('users', () =>
    users.rebuildFromStream(inBatches(usersKeysFromDb()), capacity),
  )
}

async function* usersKeysFromDb(): AsyncGenerator<string> {
  const BATCH_SIZE = getEntityCacheWorkLimit('bloom_backfill_batch_size')
  for await (const page of readAllBloomKeyPages(BATCH_SIZE, readUserBloomKeyPage))
    for (const { id, username } of page) {
      yield normalizeKey(id)
      if (username) yield normalizeKey(username)
    }
}

export async function backfillCommunitiesBloomFilter(): Promise<void> {
  const { communities } = entityCacheBloomFilters
  const { rows } = await read<{ count: number }>(
    '/* backfillCommunitiesBloomFilter */ SELECT COUNT(*)::int AS count FROM communities WHERE deleted_at IS NULL',
    [],
  )
  const count = (rows[0]?.count ?? 0) * 2 // id + slug per community
  const capacity = Math.max(communities.getConfig().capacity, 2 * count)
  await publishEntityBloomReady('communities', () =>
    communities.rebuildFromStream(inBatches(communitiesKeysFromDb()), capacity),
  )
}

async function* communitiesKeysFromDb(): AsyncGenerator<string> {
  const BATCH_SIZE = getEntityCacheWorkLimit('bloom_backfill_batch_size')
  for await (const page of readAllBloomKeyPages(BATCH_SIZE, readCommunityBloomKeyPage))
    for (const { id, slug } of page) {
      yield normalizeKey(id)
      yield normalizeKey(slug)
    }
}

export async function backfillRssFeedItemsBloomFilter(): Promise<void> {
  const { rss_feed_items } = entityCacheBloomFilters
  const count = await estimatePartitionedRowCount('rss_feed_items')
  const capacity = Math.max(rss_feed_items.getConfig().capacity, 2 * count)
  await publishEntityBloomReady('rss_feed_items', () =>
    rss_feed_items.rebuildFromStream(inBatches(rssFeedItemsKeysFromDb()), capacity),
  )
}

async function* rssFeedItemsKeysFromDb(): AsyncGenerator<string> {
  const BATCH_SIZE = getEntityCacheWorkLimit('bloom_backfill_batch_size')
  for await (const page of readAllBloomKeyPages(BATCH_SIZE, readRssFeedItemBloomKeyPage))
    for (const { id } of page) yield normalizeKey(id)
}

function publishEntityBloomReady(
  entityType: EntityBloomFilterType,
  rebuild: () => Promise<unknown>,
): Promise<void> {
  const readyKey = entityBloomReadyKey(entityType)
  return publishBloomReadyAfterRebuild({
    client: bloomValkeyClient,
    tokenKey: bloomRebuildTokenKey(readyKey),
    readyKeys: [readyKey],
    value: '1',
    rebuild,
    requestRebuild: () => enqueueCoveringBloomBackfill({ entityType }),
  })
}

// Groups individual keys into fixed-size batches for bloom filter population via rebuildFromStream.
async function* inBatches(keys: AsyncIterable<string>): AsyncGenerator<string[]> {
  const BATCH_SIZE = getEntityCacheWorkLimit('bloom_backfill_batch_size')
  const batch: string[] = []
  for await (const key of keys) {
    batch.push(key)
    if (batch.length >= BATCH_SIZE) yield batch.splice(0, BATCH_SIZE)
  }
  if (batch.length > 0) yield batch
}

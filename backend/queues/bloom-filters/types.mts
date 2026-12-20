export type BloomFilterJobPayloads = {
  processRebuildBloomFilter: RebuildBloomFilterData
  processBackfillBloomFilter: BackfillBloomFilterData
  processBackfillUserBookmarkBloomFilter: BackfillUserBookmarkBloomFilterData
  processDeleteUserBookmarkBloomFilter: DeleteUserBookmarkBloomFilterData
  processRebuildEmbeddingBloomFilter: RebuildEmbeddingBloomFilterData
}

export type BloomFilterRebuildInput =
  | 'url-blocklist'
  | 'email-blocklist'
  | 'embedding'
  | 'entity-cache'
  | 'api-keys'

export type RebuildBloomFilterData = {
  filter: Exclude<BloomFilterRebuildInput, 'entity-cache'>
}

export const BLOOM_FILTER_BACKFILLS = [
  { entityType: 'posts', label: 'post' },
  { entityType: 'topics', label: 'topic' },
  { entityType: 'users', label: 'user' },
  { entityType: 'communities', label: 'community' },
  { entityType: 'rss_feed_items', label: 'RSS feed item' },
] as const

export type BloomFilterEntityType = (typeof BLOOM_FILTER_BACKFILLS)[number]['entityType']

export type BackfillBloomFilterData = {
  entityType: BloomFilterEntityType
}

export type BackfillUserBookmarkBloomFilterData = {
  userId: string
}

export type DeleteUserBookmarkBloomFilterData = {
  userId: string
}

export type RebuildEmbeddingBloomFilterData = Record<string, never>

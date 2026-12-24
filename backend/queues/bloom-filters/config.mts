import type { JobOptions } from 'glide-mq'
import type {
  BackfillBloomFilterData,
  BackfillUserBookmarkBloomFilterData,
  DeleteUserBookmarkBloomFilterData,
  RebuildBloomFilterData,
} from './types.mts'

export const QUEUE_NAME = 'bloom-filters'
export const PRIORITY_DEFAULT = 10
export const BLOOM_FILTER_LOCK_DURATION_MS = 600_000
export const BLOOM_FILTER_STALLED_INTERVAL_MS = 30_000

export const BLOOM_FILTER_ORDERING = {
  rebuild_embedding: { key: 'openai-text-embedding-3-small', concurrency: 1 },
  rebuild_url_blocklist: { key: 'url-blocklist', concurrency: 1 },
  rebuild_email_blocklist: { key: 'email-blocklist', concurrency: 1 },
  rebuild_api_keys: { key: 'api-keys', concurrency: 1 },
  backfill_posts: { key: 'entity-cache:posts', concurrency: 1 },
  backfill_topics: { key: 'entity-cache:topics', concurrency: 1 },
  backfill_users: { key: 'entity-cache:users', concurrency: 1 },
  backfill_communities: { key: 'entity-cache:communities', concurrency: 1 },
  backfill_rss_feed_items: { key: 'entity-cache:rss_feed_items', concurrency: 1 },
} as const

const replicaLagSafetyMarginMs = 1_000

export const BLOOM_FILTER_DEFAULTS = {
  replicaLagSafetyMarginMs,
}

const BLOOM_FILTER_JOB_DEFAULTS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 1000, jitter: 0.5 },
  removeOnComplete: 100,
  removeOnFail: 100,
} satisfies Partial<JobOptions>

export function backfillBloomFilterJobOptions(
  data: BackfillBloomFilterData,
  priority?: number,
): Partial<JobOptions> {
  return {
    ...BLOOM_FILTER_JOB_DEFAULTS,
    priority: priority ?? PRIORITY_DEFAULT,
    ordering: BLOOM_FILTER_ORDERING[`backfill_${data.entityType}`],
    jobId: `bloomFilterRebuild__${data.entityType}`,
    removeOnComplete: true,
    removeOnFail: true,
  } satisfies Partial<JobOptions>
}

export function backfillUserBookmarkBloomFilterJobOptions(
  data: BackfillUserBookmarkBloomFilterData,
  priority?: number,
): Partial<JobOptions> {
  return {
    ...BLOOM_FILTER_JOB_DEFAULTS,
    priority: priority ?? PRIORITY_DEFAULT,
    ordering: { key: `bookmark:${data.userId}`, concurrency: 1 },
    deduplication: {
      id: `processBackfillUserBookmarkBloomFilter__${data.userId}`,
      mode: 'simple' as const,
    },
  } satisfies Partial<JobOptions>
}

/**
 * A backfill after a failed add. It has job ids rather than the backfill's deduplication id, which
 * would drop it while a backfill is running.
 */
export function coveringUserBookmarkBloomBackfillJobOptions(
  data: BackfillUserBookmarkBloomFilterData,
): Partial<JobOptions> {
  return {
    ...BLOOM_FILTER_JOB_DEFAULTS,
    priority: PRIORITY_DEFAULT,
    ordering: { key: `bookmark:${data.userId}`, concurrency: 1 },
    jobId: `bookmarkBloomRebuild__${data.userId}`,
    removeOnComplete: true,
    removeOnFail: true,
  } satisfies Partial<JobOptions>
}

export function deleteUserBookmarkBloomFilterJobOptions(
  data: DeleteUserBookmarkBloomFilterData,
  priority?: number,
): Partial<JobOptions> {
  return {
    ...BLOOM_FILTER_JOB_DEFAULTS,
    priority: priority ?? PRIORITY_DEFAULT,
    // Same ordering key as the backfill job: both mutate the same user's filter, so they must
    // never run concurrently against each other.
    ordering: { key: `bookmark:${data.userId}`, concurrency: 1 },
    deduplication: {
      id: `processDeleteUserBookmarkBloomFilter__${data.userId}`,
      mode: 'simple' as const,
    },
  } satisfies Partial<JobOptions>
}

export function rebuildBloomFilterJobOptions(
  data: RebuildBloomFilterData,
  priority?: number,
): Partial<JobOptions> {
  const delay = blocklistReplicaLagDelay(data.filter)
  return {
    ...BLOOM_FILTER_JOB_DEFAULTS,
    priority: priority ?? PRIORITY_DEFAULT,
    ordering: rebuildBloomFilterOrdering(data),
    jobId: bloomFilterRebuildJobId(data.filter),
    removeOnComplete: true,
    removeOnFail: true,
    ...(delay === undefined ? {} : { delay }),
  } satisfies Partial<JobOptions>
}

export function bloomFilterRebuildJobId(filter: RebuildBloomFilterData['filter']): string {
  return `bloomFilterRebuild__${filter}`
}

/** The second id a rebuild is admitted under while the first one is running. */
export function bloomFilterRebuildFollowUpJobId(jobId: string): string {
  return `${jobId}__next`
}

function blocklistReplicaLagDelay(filter: RebuildBloomFilterData['filter']): number | undefined {
  if (filter === 'url-blocklist' || filter === 'email-blocklist')
    return BLOOM_FILTER_DEFAULTS.replicaLagSafetyMarginMs
  return undefined
}

const rebuildBloomFilterOrderings: Record<
  RebuildBloomFilterData['filter'],
  JobOptions['ordering']
> = {
  'url-blocklist': BLOOM_FILTER_ORDERING.rebuild_url_blocklist,
  'email-blocklist': BLOOM_FILTER_ORDERING.rebuild_email_blocklist,
  embedding: BLOOM_FILTER_ORDERING.rebuild_embedding,
  'api-keys': BLOOM_FILTER_ORDERING.rebuild_api_keys,
}

function rebuildBloomFilterOrdering(data: RebuildBloomFilterData): JobOptions['ordering'] {
  return rebuildBloomFilterOrderings[data.filter]
}

export function rebuildEmbeddingBloomFilterJobOptions(priority?: number): Partial<JobOptions> {
  return {
    ...BLOOM_FILTER_JOB_DEFAULTS,
    priority: priority ?? PRIORITY_DEFAULT,
    ordering: BLOOM_FILTER_ORDERING.rebuild_embedding,
    jobId: bloomFilterRebuildJobId('embedding'),
    removeOnComplete: true,
    removeOnFail: true,
  } satisfies Partial<JobOptions>
}

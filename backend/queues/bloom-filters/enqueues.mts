import { silenceForBloomRetry } from '@data-stores/valkey/bloom-invalidation-enqueue-context'
import { createBulkEnqueueFunction, createEnqueueFunction } from '@data-stores/valkey-glide-mq'
import { guardedProcessors } from '@data-stores/valkey-glide-mq/guarded-worker-processors'
import type { EnqueueReturnType } from '@voucha/types'
import {
  backfillBloomFilterJobOptions,
  backfillUserBookmarkBloomFilterJobOptions,
  BLOOM_FILTER_DEFAULTS,
  bloomFilterRebuildFollowUpJobId,
  bloomFilterRebuildJobId,
  coveringUserBookmarkBloomBackfillJobOptions,
  deleteUserBookmarkBloomFilterJobOptions,
  QUEUE_NAME,
  rebuildBloomFilterJobOptions,
  rebuildEmbeddingBloomFilterJobOptions,
} from './config.mts'
import { bloomFilters } from './queues.mts'
import type {
  BackfillBloomFilterData,
  BackfillUserBookmarkBloomFilterData,
  BloomFilterJobPayloads,
  DeleteUserBookmarkBloomFilterData,
  RebuildBloomFilterData,
} from './types.mts'

function createBloomEnqueueFunction<TName extends keyof BloomFilterJobPayloads>(jobName: TName) {
  return createEnqueueFunction<BloomFilterJobPayloads[TName], TName>({
    queue: bloomFilters,
    queueName: QUEUE_NAME,
    jobName,
    // The Bloom invalidation retry reports its own enqueues, once per pending key.
    decorateError: silenceForBloomRetry,
  })
}

const enqueueBackfillBloomFilterJob = createBloomEnqueueFunction('processBackfillBloomFilter')
const enqueueBackfillUserBookmarkBloomFilterJob = createBloomEnqueueFunction(
  'processBackfillUserBookmarkBloomFilter',
)

const enqueueDeleteUserBookmarkBloomFilterJob = createBloomEnqueueFunction(
  'processDeleteUserBookmarkBloomFilter',
)

const enqueueRebuildBloomFilterJob = createBloomEnqueueFunction('processRebuildBloomFilter')

const enqueueRebuildEmbeddingBloomFilterJob = createBloomEnqueueFunction(
  'processRebuildEmbeddingBloomFilter',
)

export function enqueueBackfillBloomFilter(
  data: BackfillBloomFilterData,
  priority?: number,
): EnqueueReturnType {
  return enqueueBackfillBloomFilterJob(data, backfillBloomFilterJobOptions(data, priority))
}

const enqueueBackfillBloomFilterBatch = createBulkEnqueueFunction({
  queue: bloomFilters,
  queueName: QUEUE_NAME,
  jobName: 'processBackfillBloomFilter',
  buildJob: (data: BackfillBloomFilterData) => ({
    data,
    opts: backfillBloomFilterJobOptions(data),
  }),
})

/** Adds one backfill job per entity type in a single call; an empty list adds nothing. */
export function enqueueBulkBackfillBloomFilters(
  items: readonly BackfillBloomFilterData[],
  priority?: number,
): ReturnType<typeof enqueueBackfillBloomFilterBatch> {
  return enqueueBackfillBloomFilterBatch([...items], priority === undefined ? {} : { priority })
}

export function enqueueBackfillUserBookmarkBloomFilter(
  data: BackfillUserBookmarkBloomFilterData,
  priority?: number,
): EnqueueReturnType {
  return enqueueBackfillUserBookmarkBloomFilterJob(
    data,
    backfillUserBookmarkBloomFilterJobOptions(data, priority),
  )
}

export function enqueueDeleteUserBookmarkBloomFilter(
  data: DeleteUserBookmarkBloomFilterData,
  priority?: number,
): EnqueueReturnType {
  return enqueueDeleteUserBookmarkBloomFilterJob(
    data,
    deleteUserBookmarkBloomFilterJobOptions(data, priority),
  )
}

export const enqueueRebuildBloomFilter = (
  data: RebuildBloomFilterData,
  priority?: number,
): EnqueueReturnType => {
  if (!isBlocklistRebuild(data)) {
    return enqueueRebuildBloomFilterJob(data, rebuildBloomFilterJobOptions(data, priority))
  }
  return enqueueBlocklistRebuildCoveringLatestCommit(data, priority)
}

type BlocklistRebuildData = RebuildBloomFilterData & {
  filter: 'url-blocklist' | 'email-blocklist'
}

function isBlocklistRebuild(data: RebuildBloomFilterData): data is BlocklistRebuildData {
  return data.filter === 'url-blocklist' || data.filter === 'email-blocklist'
}

function enqueueBlocklistRebuildCoveringLatestCommit(
  data: BlocklistRebuildData,
  priority?: number,
): Promise<null> {
  const delay = BLOOM_FILTER_DEFAULTS.replicaLagSafetyMarginMs
  return enqueueCovering(
    `Blocklist bloom rebuild for ${data.filter}`,
    bloomFilterRebuildJobId(data.filter),
    jobId =>
      enqueueRebuildBloomFilterJob(data, {
        ...rebuildBloomFilterJobOptions(data, priority),
        jobId,
        delay,
      }),
  )
}

/** A rebuild that will run after anything a running one has already missed. */
export function enqueueCoveringBloomRebuild(data: RebuildBloomFilterData): Promise<unknown> {
  if (isBlocklistRebuild(data)) return enqueueBlocklistRebuildCoveringLatestCommit(data)
  return enqueueCovering(
    `Bloom rebuild for ${data.filter}`,
    bloomFilterRebuildJobId(data.filter),
    jobId => enqueueRebuildBloomFilterJob(data, { ...rebuildBloomFilterJobOptions(data), jobId }),
  )
}

export function enqueueCoveringBloomBackfill(data: BackfillBloomFilterData): Promise<null> {
  const options = backfillBloomFilterJobOptions(data)
  return enqueueCovering(`Bloom backfill for ${data.entityType}`, options.jobId!, jobId =>
    enqueueBackfillBloomFilterJob(data, { ...options, jobId }),
  )
}

export function enqueueCoveringBookmarkBloomBackfill(
  data: BackfillUserBookmarkBloomFilterData,
): Promise<null> {
  const options = coveringUserBookmarkBloomBackfillJobOptions(data)
  return enqueueCovering('Bookmark bloom backfill', options.jobId!, jobId =>
    enqueueBackfillUserBookmarkBloomFilterJob(data, { ...options, jobId }),
  )
}

/**
 * A queued rebuild has not read its source yet, so it still covers this change. Leave it alone.
 * Only a rebuild that is already active needs the other id.
 */
async function enqueueCovering(
  label: string,
  primaryId: string,
  add: (jobId: string) => EnqueueReturnType,
): Promise<null> {
  const followUpId = bloomFilterRebuildFollowUpJobId(primaryId)
  if (await admitRebuild(primaryId, add)) return null
  if (await admitRebuild(followUpId, add)) return null
  if (await admitRebuild(primaryId, add)) return null
  throw new Error(`${label} was not admitted`)
}

async function admitRebuild(
  jobId: string,
  add: (jobId: string) => EnqueueReturnType,
): Promise<boolean> {
  // A running rebuild cannot re-add its own id. The other id carries this change.
  if (guardedProcessors.isActiveProcessorJob(QUEUE_NAME, jobId)) return false
  const added = await add(jobId)
  if (added != null) return true
  const job = await bloomFilters.getJob(jobId)
  if (!job) return false
  // `active` may already have read past the change. Every other state, including a
  // follow-up held by the ordering key, still runs against it.
  return (await job.getState()) !== 'active'
}

export const enqueueRebuildEmbeddingBloomFilter = (priority?: number): EnqueueReturnType =>
  enqueueRebuildEmbeddingBloomFilterJob({}, rebuildEmbeddingBloomFilterJobOptions(priority))

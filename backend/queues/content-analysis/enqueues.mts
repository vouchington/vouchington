import { createBulkEnqueueFunction } from '@data-stores/valkey-glide-mq'
import { replicaReadJobOptions } from '@data-stores/valkey-glide-mq/replica-read-jobs'
import type { Job, JobOptions } from 'glide-mq'
import { PRIORITY_DEFAULT } from './config.mts'
import { BACKGROUND_CPU_QUEUE_NAME } from '@queues/background-cpu/config'
import { requireBackgroundCpuJob } from '@queues/background-cpu/enqueues/registry'
import { backgroundCpu } from '@queues/background-cpu/queues'
import { createBackgroundCpuEnqueueFunction } from '@queues/background-cpu/enqueues/typed-job'
import type { BackgroundCpuJobPayloads } from '@queues/background-cpu/types'
import type { LanguageDetectionBackfillJobName, LanguageDetectionEntityType } from './types.mts'

const ONE_HOUR_MS = 3_600_000

function makeJobOpts(
  entityType: LanguageDetectionEntityType,
  id: string,
  priority: number,
): Partial<JobOptions> {
  return {
    ...replicaReadJobOptions(),
    priority,
    deduplication: {
      id: `content-analysis:language:${entityType}:${id}`,
      mode: 'debounce' as const,
    },
  }
}

function createLanguageDetectionEnqueue(jobName: LanguageDetectionEntityType) {
  return createBackgroundCpuEnqueueFunction(`content-analysis.${jobName}`)
}

type LanguageDetectionEnqueueResult = Promise<Job<{ id: string }> | null>

const enqueueLanguageDetectionJobs = {
  post: createLanguageDetectionEnqueue('post'),
  crawl: createLanguageDetectionEnqueue('crawl'),
  community: createLanguageDetectionEnqueue('community'),
  user: createLanguageDetectionEnqueue('user'),
  topic: createLanguageDetectionEnqueue('topic'),
} satisfies Record<LanguageDetectionEntityType, ReturnType<typeof createLanguageDetectionEnqueue>>

export function enqueueLanguageDetection(
  entityType: LanguageDetectionEntityType,
  id: string,
  priority?: number,
): LanguageDetectionEnqueueResult {
  return enqueueLanguageDetectionJobs[entityType](
    { id },
    makeJobOpts(entityType, id, priority ?? PRIORITY_DEFAULT),
  )
}

const rssFeedItemsJob = requireBackgroundCpuJob('content-analysis.rss_feed_items')

/**
 * Queues one job per batch of ids. An import saves many items at once, and a job per item would
 * hold a pooled connection for its own read and write. The jobs have no deduplication id: an item
 * can be in two batches, and detection skips an item whose text and language are unchanged.
 */
export const enqueueRssFeedItemsLanguageDetection = createBulkEnqueueFunction({
  queue: backgroundCpu,
  queueName: BACKGROUND_CPU_QUEUE_NAME,
  jobName: rssFeedItemsJob.name,
  defaults: rssFeedItemsJob.options,
  buildJob: (ids: string[]) => ({
    data: { ids } satisfies BackgroundCpuJobPayloads['content-analysis.rss_feed_items'],
    opts: { ...replicaReadJobOptions(), priority: PRIORITY_DEFAULT },
  }),
})

// Backfill dispatcher enqueue functions (throttle, 1h TTL, priority 100)
function makeBackfillEnqueue(jobName: LanguageDetectionBackfillJobName) {
  const enqueue = createBackgroundCpuEnqueueFunction(`content-analysis.${jobName}`)
  return () =>
    enqueue(
      {},
      {
        priority: 100,
        deduplication: {
          id: `content-analysis:language:${jobName}`,
          mode: 'throttle',
          ttl: ONE_HOUR_MS,
        },
      },
    )
}

export const enqueueBackfillLanguageDetectionPosts = makeBackfillEnqueue('backfill_posts')
export const enqueueBackfillLanguageDetectionRssFeedItems =
  makeBackfillEnqueue('backfill_rss_feed_items')
export const enqueueBackfillLanguageDetectionCrawls = makeBackfillEnqueue('backfill_crawls')
export const enqueueBackfillLanguageDetectionCommunities =
  makeBackfillEnqueue('backfill_communities')
export const enqueueBackfillLanguageDetectionUsers = makeBackfillEnqueue('backfill_users')
export const enqueueBackfillLanguageDetectionTopics = makeBackfillEnqueue('backfill_topics')

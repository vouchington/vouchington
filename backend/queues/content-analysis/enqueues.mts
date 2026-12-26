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
  rss_feed_item: createLanguageDetectionEnqueue('rss_feed_item'),
  crawl: createLanguageDetectionEnqueue('crawl'),
  community: createLanguageDetectionEnqueue('community'),
  user: createLanguageDetectionEnqueue('user'),
  topic: createLanguageDetectionEnqueue('topic'),
} satisfies Record<LanguageDetectionEntityType, ReturnType<typeof createLanguageDetectionEnqueue>>

function createBulkLanguageDetectionEnqueue(jobName: LanguageDetectionEntityType) {
  const job = requireBackgroundCpuJob(`content-analysis.${jobName}`)
  return createBulkEnqueueFunction({
    queue: backgroundCpu,
    queueName: BACKGROUND_CPU_QUEUE_NAME,
    jobName: job.name,
    defaults: job.options,
    buildJob: (id: string) => ({
      data: { id } satisfies BackgroundCpuJobPayloads[`content-analysis.${typeof jobName}`],
      opts: makeJobOpts(jobName, id, PRIORITY_DEFAULT),
    }),
  })
}

const enqueueBulkLanguageDetectionJobs = {
  post: createBulkLanguageDetectionEnqueue('post'),
  rss_feed_item: createBulkLanguageDetectionEnqueue('rss_feed_item'),
  crawl: createBulkLanguageDetectionEnqueue('crawl'),
  community: createBulkLanguageDetectionEnqueue('community'),
  user: createBulkLanguageDetectionEnqueue('user'),
  topic: createBulkLanguageDetectionEnqueue('topic'),
} satisfies Record<
  LanguageDetectionEntityType,
  ReturnType<typeof createBulkLanguageDetectionEnqueue>
>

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

export function enqueueBulkLanguageDetection(
  entityType: LanguageDetectionEntityType,
  ids: string[],
  priority?: number,
) {
  return enqueueBulkLanguageDetectionJobs[entityType](ids, {
    priority: priority ?? PRIORITY_DEFAULT,
  })
}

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

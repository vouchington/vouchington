import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import type {
  LanguageDetectionBackfillCursor,
  LanguageDetectionBackfillJobName,
  LanguageDetectionEntityType,
} from '@queues/content-analysis/types'
import {
  detectCommunityLanguageBatch,
  detectTopicLanguageBatch,
  detectUserLanguageBatch,
} from '@services/language-detection/batch-detect-entities'
import {
  detectCrawlLanguageBatch,
  detectPostLanguageBatch,
  detectRssFeedItemLanguageBatch,
} from '@services/language-detection/batch-detect'
import { detectCommunityLanguage } from '@services/language-detection/entities/communities'
import { detectCrawlLanguage } from '@services/language-detection/entities/crawls'
import { detectPostLanguage } from '@services/language-detection/entities/posts'
import { detectTopicLanguage } from '@services/language-detection/entities/topics'
import { detectUserLanguage } from '@services/language-detection/entities/users'
import {
  streamCommunitiesNeedingLanguageDetection,
  streamCrawlsNeedingLanguageDetection,
  streamPostsNeedingLanguageDetection,
  streamRssFeedItemsNeedingLanguageDetection,
  streamTopicsNeedingLanguageDetection,
  streamUsersNeedingLanguageDetection,
} from '@services/language-detection/backfill'
import { getLanguageDetectionWorkLimit } from '@services/language-detection/work-limits'

export function processLanguageDetection(
  entityType: LanguageDetectionEntityType,
  id: string,
): Promise<void> {
  switch (entityType) {
    case 'post':
      return detectPostLanguage(id)
    case 'crawl':
      return detectCrawlLanguage(id)
    case 'community':
      return detectCommunityLanguage(id)
    case 'user':
      return detectUserLanguage(id)
    case 'topic':
      return detectTopicLanguage(id)
    default: {
      const _exhaustive: never = entityType
      throw new Error(`Unknown language detection entity type: ${String(_exhaustive)}`)
    }
  }
}

/** Saves every item the replica has, then fails the job when some are missing so the queue retries. */
export async function processRssFeedItemsLanguageDetection(ids: string[]): Promise<void> {
  const { missingIds } = await detectRssFeedItemLanguageBatch(ids)
  if (missingIds.length > 0) throw new ReplicaRowMissingError('rss_feed_item', missingIds[0]!)
}

/**
 * Each retained pass reads at most the configured number of IDs. Save the keyset cursor after
 * every successful batch so a worker restart can resume without replaying the entire table.
 */
export async function processLanguageDetectionBackfill(
  jobName: LanguageDetectionBackfillJobName,
  entityIds?: readonly string[],
  savedCursor?: LanguageDetectionBackfillCursor,
  saveProgress: (cursor: LanguageDetectionBackfillCursor) => Promise<void> = async () => undefined,
): Promise<{ updated: number; hasMore: boolean }> {
  assertKnownLanguageDetectionBackfillJob(jobName)
  if (entityIds?.length === 0) return { updated: 0, hasMore: false }
  const cursor: LanguageDetectionBackfillCursor = savedCursor ?? {
    sweepStartedAt: new Date().toISOString(),
  }
  if (!savedCursor) await saveProgress(cursor)
  const maxRows = getLanguageDetectionWorkLimit('backfill_max_rows_per_run')
  let read = 0
  let updated = 0
  const batches = streamBackfillIds(jobName, entityIds, cursor, maxRows)
  for await (const ids of batches) {
    // no-mistakes-disable-next-line query-reached-per-item: Each iteration reads and updates a page of up to backfill_batch_size IDs before checkpointing. The stream caps the run at backfill_max_rows_per_run.
    const result = await detectLanguageBatch(jobName, ids)
    updated += result.updated
    read += ids.length
    await saveProgress({ sweepStartedAt: cursor.sweepStartedAt, afterId: ids.at(-1)! })
  }
  // An exactly full page may have no successor; one empty retained pass closes the sweep.
  return { updated, hasMore: read === maxRows }
}

function assertKnownLanguageDetectionBackfillJob(jobName: LanguageDetectionBackfillJobName): void {
  switch (jobName) {
    case 'backfill_posts':
    case 'backfill_rss_feed_items':
    case 'backfill_crawls':
    case 'backfill_communities':
    case 'backfill_users':
    case 'backfill_topics':
      return
    default: {
      const _exhaustive: never = jobName
      throw new Error(`Unknown backfill job: ${String(_exhaustive)}`)
    }
  }
}

function streamBackfillIds(
  jobName: LanguageDetectionBackfillJobName,
  entityIds: readonly string[] | undefined,
  { afterId, sweepStartedAt }: LanguageDetectionBackfillCursor,
  maxRows: number,
): AsyncGenerator<string[], void, unknown> {
  switch (jobName) {
    case 'backfill_posts':
      return streamPostsNeedingLanguageDetection(entityIds, afterId, maxRows, sweepStartedAt)
    case 'backfill_rss_feed_items':
      return streamRssFeedItemsNeedingLanguageDetection(entityIds, afterId, maxRows, sweepStartedAt)
    case 'backfill_crawls':
      return streamCrawlsNeedingLanguageDetection(entityIds, afterId, maxRows, sweepStartedAt)
    case 'backfill_communities':
      return streamCommunitiesNeedingLanguageDetection(entityIds, afterId, maxRows, sweepStartedAt)
    case 'backfill_users':
      return streamUsersNeedingLanguageDetection(entityIds, afterId, maxRows, sweepStartedAt)
    case 'backfill_topics':
      return streamTopicsNeedingLanguageDetection(entityIds, afterId, maxRows, sweepStartedAt)
  }
}

function detectLanguageBatch(
  jobName: LanguageDetectionBackfillJobName,
  ids: string[],
): Promise<{ updated: number }> {
  switch (jobName) {
    case 'backfill_posts':
      return detectPostLanguageBatch(ids)
    case 'backfill_rss_feed_items':
      return detectRssFeedItemLanguageBatch(ids)
    case 'backfill_crawls':
      return detectCrawlLanguageBatch(ids)
    case 'backfill_communities':
      return detectCommunityLanguageBatch(ids)
    case 'backfill_users':
      return detectUserLanguageBatch(ids)
    case 'backfill_topics':
      return detectTopicLanguageBatch(ids)
  }
}

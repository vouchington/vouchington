import { createHash } from 'node:crypto'
import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'
import { getCopyrightCasePurgeConcurrency, psqlQueueConfig } from './enqueues/ordering-config.mts'
import type {
  CopyrightHistoryCursor,
  CopyrightHistoryFamily,
  OperationalTombstoneFamily,
} from './types.mts'
import type { JobOptions } from 'glide-mq'

export const QUEUE_NAME = 'psql'
export const PRIORITY_DEFAULT = 10

// Job names
export const CREATE_PARTITIONS_JOB_NAME = 'createPartitions'
export const CLEANUP_PARTITIONS_JOB_NAME = 'cleanupPartitions'
export const DATA_RETENTION_JOB_NAME = 'dataRetentionCleanup'
export const COPYRIGHT_CASE_PURGE_JOB_NAME = 'copyright.case-purge'
export const copyrightCasePurgeJobId = (noticeId: string): string =>
  `copyright__case_purge__${noticeId}`
export const COPYRIGHT_HISTORY_RETENTION_JOB_NAME = 'copyright.history-retention'
export const VOTE_RETENTION_CONTINUATION_JOB_NAME = 'continueVoteRetentionCleanup'
export const DATA_RETENTION_RETRY_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 1000, jitter: 0.5 },
}
export const DATA_RETENTION_ORDERING = { key: 'data_retention:cleanup', concurrency: 1 }
export const REFRESH_MATERIALIZED_VIEW_JOB_NAME = 'refreshMaterializedView'
export const RECONCILE_VOTE_DRIFT_JOB_NAME = 'reconcileVoteDrift'

// Materialized view names refreshable via the refreshMaterializedView job
export const RSS_FEED_CRAWL_TIERS_VIEW = 'mv_rss_feed_crawl_tiers'
export const TOP_HASHTAGS_VIEW = 'mv_top_hashtags'
export const PLATFORM_STATS_VIEW = 'mv_platform_stats'
export const TRENDING_RSS_FEEDS_VIEW = 'mv_trending_rss_feeds'
export const TRENDING_COMMUNITIES_VIEW = 'mv_trending_communities'
export const COMMUNITY_SEARCH_COUNTS_VIEW = 'mv_community_search_counts'
export const TRENDING_TOPICS_VIEW = 'mv_trending_topics'
export const REFERRAL_PROGRAM_LINK_COUNTS_VIEW = 'mv_referral_program_link_counts'

// Scheduler IDs
export const CREATE_PARTITIONS_SCHEDULER_ID = 'create-partitions-monthly'
export const CLEANUP_PARTITIONS_SCHEDULER_ID = 'cleanup-partitions-daily'
export const DATA_RETENTION_SCHEDULER_ID = 'data-retention-cleanup-daily'
export const MONTHLY_DATA_RETENTION_SCHEDULER_ID = 'data-retention-cleanup-monthly'
export const REFRESH_RSS_FEED_CRAWL_TIERS_SCHEDULER_ID = 'refresh-rss-feed-crawl-tiers'
export const REFRESH_TOP_HASHTAGS_SCHEDULER_ID = 'refresh-top-hashtags'
export const REFRESH_PLATFORM_STATS_SCHEDULER_ID = 'refresh-platform-stats'
export const REFRESH_TRENDING_RSS_FEEDS_SCHEDULER_ID = 'refresh-trending-rss-feeds'
export const REFRESH_TRENDING_COMMUNITIES_SCHEDULER_ID = 'refresh-trending-communities'
export const REFRESH_COMMUNITY_SEARCH_COUNTS_SCHEDULER_ID = 'refresh-community-search-counts'
export const REFRESH_TRENDING_TOPICS_SCHEDULER_ID = 'refresh-trending-topics'
export const REFRESH_REFERRAL_PROGRAM_LINK_COUNTS_SCHEDULER_ID =
  'refresh-referral-program-link-counts'
export const RECONCILE_VOTE_DRIFT_SCHEDULER_ID = 'reconcile-vote-drift'

// Cron schedules
// Monthly on the 1st at 00:00 UTC
export const CREATE_PARTITIONS_CRON = '0 0 1 * *'
// Daily at 2:00 AM UTC
export const CLEANUP_PARTITIONS_CRON = '0 2 * * *'
// Daily at 4:00 AM UTC
export const DATA_RETENTION_CRON = '0 4 * * *'
// Monthly on the 1st at 04:30 UTC
export const MONTHLY_DATA_RETENTION_CRON = '30 4 1 * *'
// Daily at 1:00 AM UTC
export const REFRESH_RSS_FEED_CRAWL_TIERS_CRON = '0 1 * * *'
// Hourly safety-net refresh. Content changes enqueue the same view with a debounce.
export const REFRESH_TOP_HASHTAGS_CRON = '0 * * * *'
// Five-minute materialized-view refreshes run through the shared serialized mv_refresh lane.
export const REFRESH_PLATFORM_STATS_CRON = '0,5,10,15,20,25,30,35,40,45,50,55 * * * *'
export const REFRESH_TRENDING_RSS_FEEDS_CRON = '1,6,11,16,21,26,31,36,41,46,51,56 * * * *'
export const REFRESH_TRENDING_COMMUNITIES_CRON = '4,9,14,19,24,29,34,39,44,49,54,59 * * * *'
export const REFRESH_COMMUNITY_SEARCH_COUNTS_CRON = '1,6,11,16,21,26,31,36,41,46,51,56 * * * *'
// Shares minutes with platform stats: every refresh runs through the serialized mv_refresh lane.
export const REFRESH_TRENDING_TOPICS_CRON = '0,5,10,15,20,25,30,35,40,45,50,55 * * * *'
export const REFRESH_REFERRAL_PROGRAM_LINK_COUNTS_CRON = '0,5,10,15,20,25,30,35,40,45,50,55 * * * *'
// Daily at 6:00 AM UTC
export const RECONCILE_VOTE_DRIFT_CRON = '0 6 * * *'

export const TERMINAL_ACTIVITY_RETENTION_JOB_NAME = 'cleanupTerminalActivityIdentities'
export const OPERATIONAL_TOMBSTONE_RETENTION_JOB_NAME = 'cleanupOperationalTombstones'
export const operationalTombstoneRetentionJobId = (family: OperationalTombstoneFamily): string =>
  `psql__operational_tombstone_retention__${family}`
export const OPERATIONAL_TOMBSTONE_RETENTION_ORDERING_MAX = 1

export function getOperationalTombstoneRetentionConcurrency(): number {
  return getBoundedPositiveIntegerField(
    psqlQueueConfig,
    'operational_tombstone_retention_concurrency',
    { defaultValue: 1, maxValue: OPERATIONAL_TOMBSTONE_RETENTION_ORDERING_MAX },
  )
}

/** Existing PSQL transient-failure policy, shared by schedules and retained continuations. */
export const PSQL_RETRY_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 1000, jitter: 0.5 },
} satisfies JobOptions

export function getCopyrightCasePurgeJobOptions(noticeId: string): JobOptions {
  const jobId = copyrightCasePurgeJobId(noticeId)
  return {
    ...PSQL_RETRY_OPTIONS,
    jobId,
    priority: PRIORITY_DEFAULT,
    deduplication: { id: jobId, mode: 'simple' },
    ordering: {
      key: `copyright:case-purge:${noticeId}`,
      concurrency: getCopyrightCasePurgeConcurrency(),
    },
  }
}

export const MODERATION_RETENTION_JOB_NAME = 'moderationRetentionCleanup'
export const MODERATION_RETENTION_SCHEDULER_ID = 'moderation-retention-cleanup-daily'

export const moderationRetentionQueueConfig = new DynamicConfig({
  key: 'psql-moderation-retention-config',
  fieldTypes: { concurrency: 'number' },
  defaultFields: { concurrency: 1 },
})

export function getModerationRetentionJobOptions(): JobOptions {
  return {
    priority: PRIORITY_DEFAULT,
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000, jitter: 0.5 },
    removeOnComplete: 100,
    removeOnFail: 100,
    ordering: {
      key: 'psql:moderation-retention',
      concurrency: getBoundedPositiveIntegerField(moderationRetentionQueueConfig, 'concurrency', {
        defaultValue: 1,
        maxValue: 1,
      }),
    },
  }
}

export function copyrightHistoryRetentionContinuationJobId(data: {
  family: CopyrightHistoryFamily
  cutoff: string
  cursor: CopyrightHistoryCursor
}): string {
  const hash = createHash('sha256')
    .update(JSON.stringify([data.family, data.cutoff, data.cursor.outcomeAt ?? '', data.cursor.id]))
    .digest('hex')
    .slice(0, 32)
  return `copyright__history_retention__${data.family}__${hash}`
}

export function getOperationalTombstoneRetentionJobOptions(
  family: OperationalTombstoneFamily,
): JobOptions {
  return {
    ...PSQL_RETRY_OPTIONS,
    jobId: operationalTombstoneRetentionJobId(family),
    priority: PRIORITY_DEFAULT,
    ordering: {
      key: `psql:operational-tombstone-retention:${family}`,
      concurrency: getOperationalTombstoneRetentionConcurrency(),
    },
  }
}

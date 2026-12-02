import type { QueryExecutor } from '../types.mts'
import { lockCopyrightMonthlyParent } from './lock-copyright-partition-parent.mts'

async function lockCrawlMonthlyParent(
  transaction: QueryExecutor,
  table: string,
  useNowait: boolean,
): Promise<boolean> {
  switch (table) {
    case 'crawl_chunks':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE crawl_chunks IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE crawl_chunks IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'crawls':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE crawls IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE crawls IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'rss_feed_crawls':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE rss_feed_crawls IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE rss_feed_crawls IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'post_revisions':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE post_revisions IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE post_revisions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    default:
      return false
  }
}

async function lockModerationMonthlyParent(
  transaction: QueryExecutor,
  table: string,
  useNowait: boolean,
): Promise<boolean> {
  switch (table) {
    case 'topic_revisions':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE topic_revisions IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE topic_revisions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'post_clearance_changes':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE post_clearance_changes IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE post_clearance_changes IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'community_post_review_changes':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE community_post_review_changes IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE community_post_review_changes IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'review_dispute_lifecycle_changes':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE review_dispute_lifecycle_changes IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE review_dispute_lifecycle_changes IN ACCESS EXCLUSIVE MODE',
      )
      return true
    default:
      return false
  }
}

async function lockOperationalMonthlyParent(
  transaction: QueryExecutor,
  table: string,
  useNowait: boolean,
): Promise<boolean> {
  switch (table) {
    case 'mcp_call_audit_events':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE mcp_call_audit_events IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE mcp_call_audit_events IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'ai_usage_records':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE ai_usage_records IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE ai_usage_records IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'reporting_source_day_events':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE reporting_source_day_events IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE reporting_source_day_events IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'session_referral_attributions':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE session_referral_attributions IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE session_referral_attributions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    default:
      return false
  }
}

export async function lockMonthlyPartitionParent(
  transaction: QueryExecutor,
  table: string,
  useNowait: boolean,
): Promise<void> {
  if (await lockCrawlMonthlyParent(transaction, table, useNowait)) return
  if (await lockModerationMonthlyParent(transaction, table, useNowait)) return
  if (await lockOperationalMonthlyParent(transaction, table, useNowait)) return
  if (await lockCopyrightMonthlyParent(transaction, table, useNowait)) return
  throw new Error(`Unsupported monthly partition parent table: ${table}`)
}

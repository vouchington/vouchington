import { assertSafeSqlIdentifier } from '@vouchington/postgres/partitions'
import type { QueryExecutor } from '../types.mts'
import { lockCopyrightMonthlyParent } from './lock-copyright-partition-parent.mts'

export type UnsupportedMonthlyPartitionLockCode =
  | 'unsupported_monthly_partition_parent'
  | 'unsupported_retirement_reference_tables'

export class UnsupportedMonthlyPartitionLockError extends Error {
  readonly code: UnsupportedMonthlyPartitionLockCode
  readonly target: string

  constructor(code: UnsupportedMonthlyPartitionLockCode, target: string) {
    super(
      code === 'unsupported_monthly_partition_parent'
        ? `Unsupported monthly partition parent table: ${target}`
        : `Unsupported retirement reference table set: ${target}`,
    )
    this.name = 'UnsupportedMonthlyPartitionLockError'
    this.code = code
    this.target = target
  }
}

export async function lockRetirementReferenceTables(
  transaction: QueryExecutor,
  referenceTables: readonly string[],
): Promise<void> {
  const key = referenceTables.map(assertSafeSqlIdentifier).join(', ')
  switch (key) {
    case 'moderation_training_feedbacks, posts, retained_user_identities':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE moderation_training_feedbacks, posts, retained_user_identities IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'communities, community_post_reviews, retained_user_identities':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE communities, community_post_reviews, retained_user_identities IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'ai_usage_provider_response_keys, communities, posts, classifier_run_identities, ai_service_tiers, currencies':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE ai_usage_provider_response_keys, communities, posts, classifier_run_identities, ai_service_tiers, currencies IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'topics, users':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE topics, users IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'posts, users':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE posts, users IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    case 'review_disputes, retained_user_identities':
      await transaction(
        '/* cleanupPartitions:lockReference */ LOCK TABLE review_disputes, retained_user_identities IN ACCESS EXCLUSIVE MODE NOWAIT',
      )
      return
    default:
      throw new UnsupportedMonthlyPartitionLockError('unsupported_retirement_reference_tables', key)
  }
}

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
    case 'membership_changes':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE membership_changes IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE membership_changes IN ACCESS EXCLUSIVE MODE',
      )
      return true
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
  throw new UnsupportedMonthlyPartitionLockError('unsupported_monthly_partition_parent', table)
}

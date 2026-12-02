import type { QueryExecutor } from '../types.mts'

async function lockCoreMonthlyParent(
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
    case 'review_dispute_lifecycle_changes':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE review_dispute_lifecycle_changes IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE review_dispute_lifecycle_changes IN ACCESS EXCLUSIVE MODE',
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
    case 'copyright_notice_lifecycle_changes':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_lifecycle_changes IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_lifecycle_changes IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_territorial_decisions':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_territorial_decisions IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_territorial_decisions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_territorial_redress_decisions':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_territorial_redress_decisions IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_territorial_redress_decisions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    default:
      return false
  }
}

async function lockCopyrightMonthlyParent(
  transaction: QueryExecutor,
  table: string,
  useNowait: boolean,
): Promise<boolean> {
  switch (table) {
    case 'copyright_notice_submission_assessments':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_submission_assessments IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_submission_assessments IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_notice_email_intake_recommendations':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_intake_recommendations IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_intake_recommendations IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_notice_email_intake_reviews':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_intake_reviews IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_intake_reviews IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_notice_email_correspondence_reviews':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_correspondence_reviews IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_notice_email_correspondence_reviews IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_restriction_administrator_lifts':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_restriction_administrator_lifts IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_restriction_administrator_lifts IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_repeat_infringer_dispositions':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_repeat_infringer_dispositions IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_repeat_infringer_dispositions IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'copyright_repeat_infringer_reviews':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_repeat_infringer_reviews IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE copyright_repeat_infringer_reviews IN ACCESS EXCLUSIVE MODE',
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
  if (await lockCoreMonthlyParent(transaction, table, useNowait)) return
  if (await lockOperationalMonthlyParent(transaction, table, useNowait)) return
  if (await lockCopyrightMonthlyParent(transaction, table, useNowait)) return
  throw new Error(`Unsupported monthly partition parent table: ${table}`)
}
